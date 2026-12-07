import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import bcrypt from "bcrypt";
import session from "express-session";
import { createApp } from "../src/app.js";
import { createLoginRateLimiter } from "../src/middlewares/login-rate-limit.js";
import { createAuthService } from "../src/services/auth.service.js";

test("login rate limiter returns the persisted source lock from the backend", async () => {
  let requests = 0;
  let clientIp;
  const limiter = createLoginRateLimiter(async (sourceIp) => {
    clientIp = sourceIp;
    requests += 1;
    return requests > 2
      ? { locked: true, remaining_ms: 900, unlock_at: new Date(1_900).toISOString(), duration_ms: 1_000 }
      : { locked: false, remaining_ms: 0, unlock_at: null, duration_ms: 1_000 };
  });
  const rejected = [];
  let retryAfter;
  const request = { ip: "198.51.100.10" };
  const response = { setHeader(_name, value) { retryAfter = value; } };
  const invoke = () => new Promise((resolve) => {
    limiter(request, response, (error) => {
      if (error) rejected.push(error);
      resolve();
    });
  });

  await invoke();
  await invoke();
  await invoke();

  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].status, 429);
  assert.equal(rejected[0].code, "LOGIN_TEMPORARILY_LOCKED");
  assert.match(rejected[0].message, /temporariamente bloqueado/i);
  assert.equal(rejected[0].details[0].remaining_ms, 900);
  assert.equal(retryAfter, "1");
  assert.equal(clientIp, request.ip);
});

test("student account authentication returns the generic invalid-credentials response", async () => {
  const password = "student-password-for-test";
  const passwordHash = await bcrypt.hash(password, 4);
  const pool = {
    async execute() {
      return [[{
        id: "2",
        email: "student@example.invalid",
        password_hash: passwordHash,
        role: "student",
        trainer_id: null,
        auth_version: 1,
        is_active: 1,
      }], []];
    },
  };
  const service = createAuthService(pool, {
    identitySecret: "student-auth-test-secret-with-at-least-32-bytes",
    loginLockService: {
      async status() { return { locked: false }; },
      async recordFailure() { return { locked: false }; },
      async clearFailures() { return { locked: false }; },
    },
  });

  await assert.rejects(
    service.authenticate("student@example.invalid", password),
    (error) => error.status === 401 &&
      error.code === "INVALID_CREDENTIALS" &&
      error.message === "Email or password is incorrect.",
  );
});

test("HTTP security headers are present and HSTS is sent only for HTTPS requests", async () => {
  const app = createApp({
    pool: {},
    sessionStore: new session.MemoryStore(),
    sessionSecret: "security-header-test-secret-with-at-least-32-bytes",
    nodeEnv: "test",
    secureCookie: false,
    trustedProxyHops: 1,
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const httpResponse = await fetch(url);
    assert.equal(httpResponse.headers.get("x-content-type-options"), "nosniff");
    assert.equal(httpResponse.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(httpResponse.headers.get("x-frame-options"), "DENY");
    assert.match(httpResponse.headers.get("content-security-policy"), /script-src 'self'/);
    assert.match(httpResponse.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    assert.equal(httpResponse.headers.get("x-powered-by"), null);
    assert.equal(httpResponse.headers.get("strict-transport-security"), null);

    const httpsResponse = await fetch(url, {
      headers: { "x-forwarded-proto": "https" },
    });
    assert.equal(httpsResponse.headers.get("strict-transport-security"), "max-age=15552000");
  } finally {
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
});