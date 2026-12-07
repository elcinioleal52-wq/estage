import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { after, test } from "node:test";
import bcrypt from "bcrypt";
import { createApp } from "../src/app.js";
import { createDatabasePool } from "../src/database/pool.js";
import { MySqlSessionStore } from "../src/database/mysql-session-store.js";
import { createAuthService } from "../src/services/auth.service.js";

const databaseConfigured = [
  process.env.TEST_DB_HOST,
  process.env.TEST_DB_NAME,
  process.env.TEST_DB_USER,
].every((value) => value !== undefined && value !== "");
const sharesApplicationDatabase =
  process.env.TEST_DB_NAME !== undefined &&
  process.env.TEST_DB_NAME.toLowerCase() === process.env.DB_NAME?.toLowerCase();
const skipReason = sharesApplicationDatabase
  ? "TEST_DB_NAME must identify a database separate from DB_NAME."
  : !databaseConfigured
    ? "Configure TEST_DB_* for login lock integration tests."
    : process.env.TEST_DB_EPHEMERAL !== "true"
      ? "Set TEST_DB_EPHEMERAL=true only for a disposable database."
      : false;

const pool = databaseConfigured && !sharesApplicationDatabase
  ? createDatabasePool({
      host: process.env.TEST_DB_HOST,
      port: Number.parseInt(process.env.TEST_DB_PORT ?? "3306", 10),
      name: process.env.TEST_DB_NAME,
      user: process.env.TEST_DB_USER,
      password: process.env.TEST_DB_PASSWORD,
      connectionLimit: 8,
    })
  : undefined;

after(async () => pool?.end());

function cookieFrom(response) {
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.length > 0, "expected a session cookie");
  return cookies.at(-1).split(";")[0];
}

test("persistent login lock enforces exact limits, privacy, origin scope, concurrency, restart, and expiry", {
  skip: skipReason,
}, async () => {
  const suffix = randomUUID();
  const sessionSecret = "login-lock-integration-secret-with-at-least-32-bytes";
  const password = `login-lock-password-${suffix}`;
  const identityEmail = `login-lock-${suffix}@example.invalid`;
  const concurrentEmail = `login-lock-concurrent-${suffix}@example.invalid`;
  const inactiveEmail = `login-lock-inactive-${suffix}@example.invalid`;
  const limit = 3;
  const lockoutMs = 6_000;
  let currentTime = Date.now();
  let server;
  let baseUrl;

  const createTestUser = async (email, isActive = true) => {
    const [trainer] = await pool.execute(
      "INSERT INTO trainers (first_name, last_name) VALUES (?, ?)",
      ["Login", suffix],
    );
    const [user] = await pool.execute(
      `INSERT INTO users (email, password_hash, role, trainer_id, is_active)
       VALUES (?, ?, 'trainer', ?, ?)`,
      [email, await bcrypt.hash(password, 4), trainer.insertId, isActive],
    );
    return { userId: user.insertId, trainerId: trainer.insertId };
  };

  const startServer = async ({ sourceSecret = sessionSecret, sourceLimit = 100 } = {}) => {
    const app = createApp({
      pool,
      sessionStore: new MySqlSessionStore(pool),
      sessionSecret: sourceSecret,
      nodeEnv: "test",
      trustedProxyHops: 0,
      loginLockOptions: {
        limit,
        lockoutMs,
        sourceLimit,
        sourceWindowMs: lockoutMs,
        now: () => currentTime,
      },
    });
    server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  };

  const stopServer = async () => {
    if (!server) return;
    const closing = new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server.closeAllConnections();
    await closing;
    server = undefined;
  };

  const api = async (path, { method = "GET", cookie, csrfToken, body, forwardedFor } = {}) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    if (csrfToken) headers["x-csrf-token"] = csrfToken;
    if (body !== undefined) headers["content-type"] = "application/json";
    if (forwardedFor) headers["x-forwarded-for"] = forwardedFor;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      response,
      data: response.status === 204 ? null : await response.json().catch(() => null),
    };
  };

  const csrf = async () => {
    const { response, data } = await api("/api/auth/csrf");
    assert.equal(response.status, 200);
    return { cookie: cookieFrom(response), csrfToken: data.csrfToken };
  };

  const login = (email, suppliedPassword, session, forwardedFor) => api(
    "/api/auth/login",
    {
      method: "POST",
      cookie: session.cookie,
      csrfToken: session.csrfToken,
      body: { email, password: suppliedPassword },
      forwardedFor,
    },
  );

  const status = (email, session) => api("/api/auth/login-status", {
    method: "POST",
    cookie: session.cookie,
    csrfToken: session.csrfToken,
    body: { email },
  });

  try {
    await createTestUser(identityEmail);
    await createTestUser(concurrentEmail);
    await createTestUser(inactiveEmail, false);
    await startServer();

    const anonymousStatus = await api("/api/auth/login-status", {
      method: "POST",
      body: { email: identityEmail },
    });
    assert.equal(anonymousStatus.response.status, 200);
    assert.equal(anonymousStatus.data.locked, false);

    const successSession = await csrf();
    const successfulLogin = await login(identityEmail, password, successSession);
    assert.equal(successfulLogin.response.status, 200);

    const lockSession = await csrf();
    const beforeFailures = await status(identityEmail, lockSession);
    assert.equal(beforeFailures.response.status, 200);
    assert.equal(beforeFailures.data.locked, false);
    for (let attempt = 1; attempt < limit; attempt += 1) {
      const failedLogin = await login(
        identityEmail,
        "incorrect-password",
        lockSession,
        `198.51.100.${attempt}`,
      );
      assert.equal(failedLogin.response.status, 401);
      assert.equal(failedLogin.data.error.code, "INVALID_CREDENTIALS");
    }
    const reachesLimit = await login(
      identityEmail,
      "incorrect-password",
      lockSession,
      "203.0.113.99",
    );
    assert.equal(reachesLimit.response.status, 429);
    assert.equal(reachesLimit.data.error.code, "LOGIN_TEMPORARILY_LOCKED");
    assert.equal(reachesLimit.data.error.details[0].duration_ms, lockoutMs);
    assert.ok(reachesLimit.data.error.details[0].remaining_ms > 0);
    assert.ok(Date.parse(reachesLimit.data.error.details[0].unlock_at) > currentTime);
    assert.match(reachesLimit.data.error.message, /temporariamente bloqueado/i);

    const lockedStatus = await status(identityEmail, lockSession);
    assert.equal(lockedStatus.data.locked, true);
    assert.equal(lockedStatus.data.duration_ms, lockoutMs);
    assert.equal("email" in lockedStatus.data, false);
    assert.equal("user" in lockedStatus.data, false);
    const blockedLogin = await login(identityEmail, password, lockSession);
    assert.equal(blockedLogin.response.status, 429);
    assert.equal(blockedLogin.data.error.code, "LOGIN_TEMPORARILY_LOCKED");

    const identityHash = createHmac("sha256", sessionSecret)
      .update(`login-identity\0${identityEmail}`)
      .digest();
    const [[bucket]] = await pool.execute(
      `SELECT MAX(attempt_count) AS attempt_count
       FROM login_attempt_buckets
       WHERE bucket_type = 'account_source' AND identity_hash = ?`,
      [identityHash],
    );
    assert.equal(Number(bucket.attempt_count), limit);

    const otherOriginAuth = createAuthService(pool, {
      identitySecret: sessionSecret,
      limit,
      lockoutMs,
      now: () => currentTime,
    });
    assert.equal((await otherOriginAuth.getLoginStatus(identityEmail, "198.51.100.77")).locked, false);
    assert.equal((await otherOriginAuth.authenticate(identityEmail, password, "198.51.100.77")).role, "trainer");
    assert.equal((await status(identityEmail, lockSession)).data.locked, true);

    await stopServer();
    await startServer();
    const restartedSession = await csrf();
    const persistedStatus = await status(identityEmail, restartedSession);
    assert.equal(persistedStatus.response.status, 200);
    assert.equal(persistedStatus.data.locked, true);
    const persistedBlock = await login(identityEmail, password, restartedSession);
    assert.equal(persistedBlock.response.status, 429);

    currentTime += lockoutMs + 1;
    const expiredStatus = await status(identityEmail, restartedSession);
    assert.equal(expiredStatus.data.locked, false);
    const unlockedLogin = await login(identityEmail, password, restartedSession);
    assert.equal(unlockedLogin.response.status, 200);

    await stopServer();
    await startServer();
    const enumerationSession = await csrf();
    const knownUserFailure = await login(identityEmail, "incorrect-password", enumerationSession);
    const unknownUserFailure = await login(
      `missing-${suffix}@example.invalid`,
      "incorrect-password",
      enumerationSession,
    );
    const inactiveUserFailure = await login(inactiveEmail, password, enumerationSession);
    assert.equal(knownUserFailure.response.status, 401);
    assert.deepEqual(knownUserFailure.data, unknownUserFailure.data);
    assert.deepEqual(knownUserFailure.data, inactiveUserFailure.data);

    await stopServer();
    await startServer();
    const concurrentSessions = await Promise.all(
      Array.from({ length: 5 }, () => csrf()),
    );
    const concurrentAttempts = await Promise.all(
      concurrentSessions.map((concurrentSession, index) => login(
        concurrentEmail,
        "incorrect-password",
        concurrentSession,
        `192.0.2.${index + 1}`,
      )),
    );
    assert.ok(concurrentAttempts.every(({ response }) => [401, 429].includes(response.status)));
    assert.ok(concurrentAttempts.some(({ response }) => response.status === 429));
    const concurrentIdentityHash = createHmac("sha256", sessionSecret)
      .update(`login-identity\0${concurrentEmail}`)
      .digest();
    const [[concurrentBucket]] = await pool.execute(
      `SELECT MAX(attempt_count) AS attempt_count
       FROM login_attempt_buckets
       WHERE bucket_type = 'account_source' AND identity_hash = ?`,
      [concurrentIdentityHash],
    );
    assert.equal(Number(concurrentBucket.attempt_count), limit);

    await stopServer();
    const sourceSecret = "login-source-integration-secret-with-at-least-32-bytes";
    await startServer({ sourceSecret, sourceLimit: 2 });
    const sourceSession = await csrf();
    const firstSourceRequest = await login(
      `source-first-${suffix}@example.invalid`,
      "incorrect-password",
      sourceSession,
      "198.51.100.10",
    );
    const secondSourceRequest = await login(
      `source-second-${suffix}@example.invalid`,
      "incorrect-password",
      sourceSession,
      "203.0.113.99",
    );
    assert.equal(firstSourceRequest.response.status, 401);
    assert.equal(secondSourceRequest.response.status, 401);
    const thirdSourceRequest = await login(identityEmail, password, sourceSession);
    assert.equal(thirdSourceRequest.response.status, 429);
    assert.equal(thirdSourceRequest.data.error.code, "LOGIN_TEMPORARILY_LOCKED");
    const sourceStatus = await status(`unrelated-${suffix}@example.invalid`, sourceSession);
    assert.equal(sourceStatus.data.locked, true);

    await stopServer();
    await startServer({ sourceSecret, sourceLimit: 2 });
    const sourceStatusAfterRestart = await status(
      `unrelated-${suffix}@example.invalid`,
      await csrf(),
    );
    assert.equal(sourceStatusAfterRestart.data.locked, true);
    const sourceBlockAfterRestart = await login(identityEmail, password, await csrf());
    assert.equal(sourceBlockAfterRestart.response.status, 429);
  } finally {
    await stopServer();
  }
});