import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import ExcelJS from "exceljs";
import { createApp } from "../src/app.js";
import { createDatabasePool } from "../src/database/pool.js";
import { MySqlSessionStore } from "../src/database/mysql-session-store.js";
import { createAuthService } from "../src/services/auth.service.js";
import { createResourceRepository } from "../src/repositories/resource.repository.js";
import attendanceDefinition from "../src/modules/attendance/index.js";
import assessmentDefinition from "../src/modules/assessments/index.js";
import { dateInTimeZone } from "../src/utils/date.js";

const testDatabaseIsConfigured = [
  process.env.TEST_DB_HOST,
  process.env.TEST_DB_NAME,
  process.env.TEST_DB_USER,
].every((setting) => setting !== undefined && setting !== "");
const testDatabaseIsDisposable = process.env.TEST_DB_EPHEMERAL === "true";
const sharesApplicationDatabase =
  process.env.TEST_DB_NAME !== undefined &&
  process.env.TEST_DB_NAME.toLowerCase() ===
    process.env.DB_NAME?.toLowerCase();
const skipReason = sharesApplicationDatabase
  ? "TEST_DB_NAME must identify a database separate from DB_NAME."
  : !testDatabaseIsConfigured
    ? "Configure TEST_DB_* for HTTP integration tests against a dedicated migrated database."
    : !testDatabaseIsDisposable
      ? "Set TEST_DB_EPHEMERAL=true only for a disposable database that will be dropped after the test run."
    : false;

const pool =
  testDatabaseIsConfigured && !sharesApplicationDatabase
    ? createDatabasePool({
        host: process.env.TEST_DB_HOST,
        port: Number.parseInt(process.env.TEST_DB_PORT ?? "3306", 10),
        name: process.env.TEST_DB_NAME,
        user: process.env.TEST_DB_USER,
        password: process.env.TEST_DB_PASSWORD,
        connectionLimit: 5,
      })
    : undefined;

let server;
let baseUrl;
let adminEmail;
let trainerEmail;
let setupTrainerId;
let loginIpCounter = 1;
const adminPassword = "integration-admin-password";
const trainerPassword = "integration-trainer-password";
const appSessionSecret = "integration-test-session-secret-with-more-than-32-bytes";

function cookieFrom(response) {
  const cookies = response.headers.getSetCookie();
  assert.ok(cookies.length > 0, "expected a session cookie");
  return cookies.at(-1).split(";")[0];
}

async function getCsrf(cookie) {
  const response = await fetch(`${baseUrl}/api/auth/csrf`, {
    headers: cookie ? { cookie } : {},
  });
  assert.equal(response.status, 200);
  return {
    cookie: cookie ?? cookieFrom(response),
    csrfToken: (await response.json()).csrfToken,
  };
}

async function api(path, { method = "GET", cookie, csrfToken, body, headers: extraHeaders } = {}) {
  const headers = {};
  if (extraHeaders) Object.assign(headers, extraHeaders);
  if (cookie) headers.cookie = cookie;
  if (csrfToken) headers["x-csrf-token"] = csrfToken;
  if (body !== undefined) headers["content-type"] = "application/json";

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    response,
    data:
      response.status === 204
        ? null
        : await response.json().catch(() => null),
  };
}

async function login(email, password, cookie, csrfToken) {
  const ipIndex = loginIpCounter++;
  const forwardedIp = `10.0.${Math.floor(ipIndex / 254)}.${(ipIndex % 254) + 1}`;
  const { response, data } = await api("/api/auth/login", {
    method: "POST",
    cookie,
    csrfToken,
    body: { email, password },
    headers: { "x-forwarded-for": forwardedIp },
  });
  return {
    response,
    data,
    cookie: response.status === 200 ? cookieFrom(response) : cookie,
  };
}

function curriculumModule(name, overrides = {}) {
  return {
    name,
    description: `Description for ${name}`,
    theory_hours: "0",
    practice_hours: "12.5",
    contents: `Program contents for ${name}`,
    ...overrides,
  };
}

function addCalendarDays(date, days) {
  const result = new Date(`${date}T00:00:00.000Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

before(async () => {
    if (skipReason) return;
    adminEmail = `integration-admin-${randomUUID()}@example.invalid`;
    trainerEmail = `integration-trainer-${randomUUID()}@example.invalid`;
    const adminHash = await bcrypt.hash(adminPassword, 4);
    await createAuthService(pool).createInitialAdmin(adminEmail, adminHash);
    const trainerHash = await bcrypt.hash(trainerPassword, 4);
    const [trainerRecord] = await pool.execute(
      "INSERT INTO trainers (first_name, last_name) VALUES (?, ?)",
      ["Integration", "Trainer"],
    );
    setupTrainerId = trainerRecord.insertId;
    await pool.execute(
      "INSERT INTO users (email, password_hash, role, trainer_id) VALUES (?, ?, 'trainer', ?)",
      [trainerEmail, trainerHash, setupTrainerId],
    );

    const app = createApp({
      pool,
      sessionStore: new MySqlSessionStore(pool),
      sessionSecret: appSessionSecret,
      nodeEnv: "test",
      trustedProxyHops: 1,
    });
    server = app.listen(0);
    await new Promise((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    const closed = new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server.closeAllConnections();
    await closed;
  }
  if (pool) {
    try {
      if (adminEmail && !testDatabaseIsDisposable) {
        await pool.execute("DELETE FROM users WHERE email IN (?, ?)", [
          adminEmail,
          trainerEmail,
        ]);
        if (setupTrainerId) {
          await pool.execute("DELETE FROM trainers WHERE id = ?", [setupTrainerId]);
        }
      }
    } finally {
      await pool.end();
    }
  }
});

test(
  "auth, authorization, CSRF, all CRUD modules, validation, and dashboard",
  { skip: skipReason },
  async (t) => {
    const publicRegistration = await api("/api/auth/register");
    assert.equal(publicRegistration.response.status, 404);
    await assert.rejects(
      createAuthService(pool).createInitialAdmin(
        `second-admin-${randomUUID()}@example.invalid`,
        await bcrypt.hash("another-integration-password", 4),
      ),
      (error) => error.code === "INITIAL_ADMIN_EXISTS",
    );

    const unauthenticated = await api("/api/courses");
    assert.equal(unauthenticated.response.status, 401);

    const csrfDenied = await api("/api/auth/login", {
      method: "POST",
      body: { email: adminEmail, password: adminPassword },
    });
    assert.equal(csrfDenied.response.status, 403);

    const preAuth = await getCsrf();
    const invalidEmail = await api("/api/auth/login", {
      method: "POST",
      cookie: preAuth.cookie,
      csrfToken: preAuth.csrfToken,
      body: { email: "not-an-email", password: adminPassword },
    });
    assert.equal(invalidEmail.response.status, 400);
    assert.equal(invalidEmail.data.error.code, "VALIDATION_ERROR");

    const invalidLogin = await login(
      adminEmail,
      "incorrect-password",
      preAuth.cookie,
      preAuth.csrfToken,
    );
    assert.equal(invalidLogin.response.status, 401);

    const adminLogin = await login(
      adminEmail,
      adminPassword,
      preAuth.cookie,
      preAuth.csrfToken,
    );
    assert.equal(adminLogin.response.status, 200);
    assert.equal(adminLogin.data.user.role, "admin");
    assert.ok(adminLogin.data.csrfToken);
    let cookie = adminLogin.cookie;
    let csrfToken = adminLogin.data.csrfToken;
    const adminAuth = { cookie, csrfToken };
    const oldCsrfRejected = await api("/api/courses", {
      method: "POST",
      cookie,
      csrfToken: preAuth.csrfToken,
      body: { name: "Must not be created" },
    });
    assert.equal(oldCsrfRejected.response.status, 403);

    const me = await api("/api/auth/me", { cookie });
    assert.equal(me.response.status, 200);
    assert.equal(me.data.user.email, adminEmail);
    const managedUsers = await api("/api/users?limit=5", { cookie });
    assert.equal(managedUsers.response.status, 200);
    assert.ok(managedUsers.data.data.some((user) => user.email === adminEmail));
    assert.ok(
      managedUsers.data.data.every(
        (user) => !("password_hash" in user) && !("password" in user),
      ),
    );
    await t.test("course curriculum create, read, update, reorder, isolation, and access", async () => {
      const createdCourseIds = [];
      let operatorId;
      let operatorSession;
      const adminAuth = { cookie, csrfToken };
      const moduleData = (name, overrides = {}) => ({
        name,
        description: `Description for ${name}`,
        theory_hours: "0",
        practice_hours: "12.5",
        contents: `Program contents for ${name}`,
        ...overrides,
      });
      const createPayload = (name, modules) => ({
        name,
        modules,
      });

      try {
        const operatorEmail = `curriculum-operator-${randomUUID()}@example.invalid`;
        const operatorPassword = "curriculum-operator-password";
        const operator = await api("/api/users", {
          method: "POST",
          cookie: adminAuth.cookie,
          csrfToken: adminAuth.csrfToken,
          body: {
            email: operatorEmail,
            password: operatorPassword,
            role: "institution_staff",
            is_active: true,
          },
        });
        assert.equal(operator.response.status, 201);
        operatorId = operator.data.id;
        const operatorCsrf = await getCsrf();
        operatorSession = await login(
          operatorEmail,
          operatorPassword,
          operatorCsrf.cookie,
          operatorCsrf.csrfToken,
        );
        assert.equal(operatorSession.response.status, 200);
        cookie = operatorSession.cookie;
        csrfToken = operatorSession.data.csrfToken;

        const [legacyCourseResult] = await pool.execute(
          "INSERT INTO courses (name, description) VALUES (?, ?)",
          ["Legacy course", "General fields only"],
        );
        const legacyCourseId = String(legacyCourseResult.insertId);
        createdCourseIds.push(legacyCourseId);
        const adminCourseUpdate = await api(`/api/courses/${legacyCourseId}`, {
          method: "PATCH",
          cookie: adminAuth.cookie,
          csrfToken: adminAuth.csrfToken,
          body: { name: "Admin must not update academic data" },
        });
        assert.equal(adminCourseUpdate.response.status, 403);
        const legacyUpdate = await api(`/api/courses/${legacyCourseId}`, {
          method: "PATCH",
          cookie,
          csrfToken,
          body: {
            name: "Updated legacy course",
            description: "Updated general fields",
          },
        });
        assert.equal(legacyUpdate.response.status, 200);
        const [legacyStored] = await pool.execute(
          "SELECT name, description FROM courses WHERE id = ?",
          [legacyCourseId],
        );
        assert.equal(legacyStored[0].name, "Updated legacy course");
        assert.equal(legacyStored[0].description, "Updated general fields");
        const legacyModules = await api(`/api/courses/${legacyCourseId}/curriculum`, {
          cookie,
        });
        assert.equal(legacyModules.response.status, 200);
        assert.equal(legacyModules.data.data.length, 0);
        const legacyAppend = await api(`/api/courses/${legacyCourseId}/curriculum`, {
          method: "POST",
          cookie,
          csrfToken,
          body: { modules: [moduleData("First legacy module")] },
        });
        assert.equal(legacyAppend.response.status, 201);
        assert.equal(legacyAppend.data.data.length, 1);
        const legacyEmptyAppend = await api(`/api/courses/${legacyCourseId}/curriculum`, {
          method: "POST",
          cookie,
          csrfToken,
          body: { modules: [] },
        });
        assert.equal(legacyEmptyAppend.response.status, 400);

        const singleCourse = await api("/api/courses", {
          method: "POST",
          cookie,
          csrfToken,
          body: createPayload(`Single module course ${randomUUID()}`, [
            moduleData("Only module"),
          ]),
        });
        assert.equal(singleCourse.response.status, 201);
        createdCourseIds.push(singleCourse.data.id);
        assert.equal(singleCourse.data.modules.length, 1);
        const singlePath = `/api/courses/${singleCourse.data.id}/curriculum`;
        const singleReorder = await api(`${singlePath}/order`, {
          method: "PUT",
          cookie,
          csrfToken,
          body: { moduleIds: [singleCourse.data.modules[0].id] },
        });
        assert.equal(singleReorder.response.status, 200);
        assert.equal(singleReorder.data.data.length, 1);
        const singleReplacement = await api(singlePath, {
          method: "PUT",
          cookie,
          csrfToken,
          body: {
            modules: [{
              ...singleReorder.data.data[0],
              id: singleReorder.data.data[0].id,
            }].map(({ created_at, updated_at, course_id, position, ...module }) => module),
          },
        });
        assert.equal(singleReplacement.response.status, 200);
        assert.equal(singleReplacement.data.data.length, 1);
        const emptyReplacement = await api(singlePath, {
          method: "PUT",
          cookie,
          csrfToken,
          body: { modules: [] },
        });
        assert.equal(emptyReplacement.response.status, 400);
        const deleteOnlyModule = await api(
          `${singlePath}/${singleCourse.data.modules[0].id}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(deleteOnlyModule.response.status, 409);
        const retainedSinglePlan = await api(singlePath, { cookie });
        assert.equal(retainedSinglePlan.data.data.length, 1);

        const invalid = await api("/api/courses", {
          method: "POST",
          cookie,
          csrfToken,
          body: createPayload(
            `Invalid curriculum ${randomUUID()}`,
            [
              moduleData("Negative module", { theory_hours: "-1" }),
              moduleData("Second module"),
            ],
          ),
        });
        assert.equal(invalid.response.status, 400);

        const courseName = `Curriculum course ${randomUUID()}`;
        const created = await api("/api/courses", {
          method: "POST",
          cookie,
          csrfToken,
          body: createPayload(courseName, [
            moduleData("Theory module"),
            moduleData("Practice module", { practice_hours: "0" }),
            moduleData("Assessment module"),
          ]),
        });
        assert.equal(created.response.status, 201);
        createdCourseIds.push(created.data.id);
        assert.deepEqual(created.data.modules.map((module) => module.position), [1, 2, 3]);
        assert.deepEqual(created.data.modules.map((module) => module.name), [
          "Theory module",
          "Practice module",
          "Assessment module",
        ]);

        const curriculumPath = `/api/courses/${created.data.id}/curriculum`;
        const missingCourse = await api("/api/courses/99999999999999999999/curriculum", {
          cookie,
        });
        assert.equal(missingCourse.response.status, 404);
        const plan = await api(curriculumPath, { cookie });
        assert.equal(plan.response.status, 200);
        assert.equal(plan.data.data.length, 3);
        const firstModule = plan.data.data[0];
        const moduleRead = await api(`${curriculumPath}/${firstModule.id}`, { cookie });
        assert.equal(moduleRead.response.status, 200);
        assert.equal(moduleRead.data.name, firstModule.name);

        const updatedModule = await api(`${curriculumPath}/${firstModule.id}`, {
          method: "PATCH",
          cookie,
          csrfToken,
          body: { description: "Updated module description" },
        });
        assert.equal(updatedModule.response.status, 200);
        assert.equal(updatedModule.data.description, "Updated module description");

        const reverseOrder = [...plan.data.data].reverse().map((module) => module.id);
        const reordered = await api(`${curriculumPath}/order`, {
          method: "PUT",
          cookie,
          csrfToken,
          body: { moduleIds: reverseOrder },
        });
        assert.equal(reordered.response.status, 200);
        assert.deepEqual(reordered.data.data.map((module) => module.id), reverseOrder);
        assert.deepEqual(reordered.data.data.map((module) => module.position), [1, 2, 3]);

        const replaced = await api(curriculumPath, {
          method: "PUT",
          cookie,
          csrfToken,
          body: {
            name: `${courseName} updated`,
            modules: [
              { ...reordered.data.data[0], id: reordered.data.data[0].id },
              { ...reordered.data.data[1], id: reordered.data.data[1].id },
              moduleData("Replacement module", { theory_hours: "3.25" }),
            ].map(({ created_at, updated_at, course_id, position, ...module }) => module),
          },
        });
        assert.equal(replaced.response.status, 200);
        assert.deepEqual(replaced.data.data.map((module) => module.position), [1, 2, 3]);
        assert.ok(replaced.data.data.some((module) => module.name === "Replacement module"));
        const storedCourse = await pool.execute(
          "SELECT name FROM courses WHERE id = ?",
          [created.data.id],
        );
        assert.equal(storedCourse[0][0].name, `${courseName} updated`);

        const invalidReplacement = await api(curriculumPath, {
          method: "PUT",
          cookie,
          csrfToken,
          body: {
            name: "Must roll back",
            modules: [
              {
                ...replaced.data.data[0],
                id: replaced.data.data[0].id,
                theory_hours: "-1",
              },
              { ...replaced.data.data[1], id: replaced.data.data[1].id },
            ].map(({ created_at, updated_at, course_id, position, ...module }) => module),
          },
        });
        assert.equal(invalidReplacement.response.status, 400);
        const preservedCourse = await pool.execute(
          "SELECT name FROM courses WHERE id = ?",
          [created.data.id],
        );
        assert.equal(preservedCourse[0][0].name, `${courseName} updated`);

        const otherCourse = await api("/api/courses", {
          method: "POST",
          cookie,
          csrfToken,
          body: createPayload(`Other curriculum ${randomUUID()}`, [
            moduleData("Other module one"),
            moduleData("Other module two"),
          ]),
        });
        assert.equal(otherCourse.response.status, 201);
        createdCourseIds.push(otherCourse.data.id);
        const foreignModule = await api(
          `${curriculumPath}/${otherCourse.data.modules[0].id}`,
          { cookie },
        );
        assert.equal(foreignModule.response.status, 404);
        const crossCourseModule = await api(curriculumPath, {
          method: "PUT",
          cookie,
          csrfToken,
          body: {
            name: "Must not update across courses",
            modules: [
              { ...replaced.data.data[0], id: otherCourse.data.modules[0].id },
              { ...replaced.data.data[1], id: replaced.data.data[1].id },
            ].map(({ created_at, updated_at, course_id, position, ...module }) => module),
          },
        });
        assert.equal(crossCourseModule.response.status, 404);
        const courseAfterCrossReference = await pool.execute(
          "SELECT name FROM courses WHERE id = ?",
          [created.data.id],
        );
        assert.equal(courseAfterCrossReference[0][0].name, `${courseName} updated`);

        const deleted = await api(
          `${curriculumPath}/${replaced.data.data[2].id}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(deleted.response.status, 204);
        const planAfterDelete = await api(curriculumPath, { cookie });
        assert.equal(planAfterDelete.data.data.length, 2);
        assert.deepEqual(planAfterDelete.data.data.map((module) => module.position), [1, 2]);
        const protectedDelete = await api(
          `${curriculumPath}/${planAfterDelete.data.data[0].id}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(protectedDelete.response.status, 204);
        const oneModulePlan = await api(curriculumPath, { cookie });
        assert.equal(oneModulePlan.data.data.length, 1);
        assert.equal(oneModulePlan.data.data[0].position, 1);
        const finalModuleDelete = await api(
          `${curriculumPath}/${oneModulePlan.data.data[0].id}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(finalModuleDelete.response.status, 409);
        const retainedPlan = await api(curriculumPath, { cookie });
        assert.equal(retainedPlan.data.data.length, 1);

        const incrementalAdd = await api(curriculumPath, {
          method: "POST",
          cookie,
          csrfToken,
          body: { modules: [moduleData("Single incremental module")] },
        });
        assert.equal(incrementalAdd.response.status, 201);
        assert.equal(incrementalAdd.data.data.length, 2);

        const invalidBatchBefore = (
          await api(curriculumPath, { cookie })
        ).data.data.length;
        const invalidBatch = await api(curriculumPath, {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            modules: [
              moduleData("Rollback module one"),
              moduleData("Rollback module two", { theory_hours: "-1" }),
            ],
          },
        });
        assert.equal(invalidBatch.response.status, 400);
        const invalidBatchAfter = (
          await api(curriculumPath, { cookie })
        ).data.data.length;
        assert.equal(invalidBatchAfter, invalidBatchBefore);

        const [concurrentCourseResult] = await pool.execute(
          "INSERT INTO courses (name) VALUES (?)",
          ["Concurrent curriculum course"],
        );
        const concurrentCourseId = String(concurrentCourseResult.insertId);
        createdCourseIds.push(concurrentCourseId);
        for (const [name, position] of [
          ["Concurrent module one", 1],
          ["Concurrent module two", 2],
          ["Concurrent module three", 3],
        ]) {
          await pool.execute(
            `INSERT INTO course_modules
              (course_id, name, description, theory_hours, practice_hours, contents, position)
             VALUES (?, ?, 'Concurrent description', '0', '1', 'Concurrent contents', ?)`,
            [concurrentCourseId, name, position],
          );
        }
        const concurrentPath = `/api/courses/${concurrentCourseId}/curriculum`;
        const concurrentPlan = await api(concurrentPath, { cookie });
        const concurrentIds = concurrentPlan.data.data.map((module) => module.id);
        const [reorderOne, reorderTwo] = await Promise.all([
          api(`${concurrentPath}/order`, {
            method: "PUT",
            cookie,
            csrfToken,
            body: { moduleIds: [...concurrentIds].reverse() },
          }),
          api(`${concurrentPath}/order`, {
            method: "PUT",
            cookie,
            csrfToken,
            body: { moduleIds: [concurrentIds[1], concurrentIds[2], concurrentIds[0]] },
          }),
        ]);
        assert.equal(reorderOne.response.status, 200);
        assert.equal(reorderTwo.response.status, 200);
        const concurrentFinal = await api(concurrentPath, { cookie });
        assert.deepEqual(
          concurrentFinal.data.data.map((module) => module.position),
          [1, 2, 3],
        );
        assert.equal(new Set(concurrentFinal.data.data.map((module) => module.id)).size, 3);

        const [appendCourseResult] = await pool.execute(
          "INSERT INTO courses (name) VALUES (?)",
          ["Concurrent append course"],
        );
        const appendCourseId = String(appendCourseResult.insertId);
        createdCourseIds.push(appendCourseId);
        for (const [name, position] of [
          ["Append existing one", 1],
          ["Append existing two", 2],
        ]) {
          await pool.execute(
            `INSERT INTO course_modules
              (course_id, name, description, theory_hours, practice_hours, contents, position)
             VALUES (?, ?, 'Concurrent append description', '0', '1', 'Concurrent append contents', ?)`,
            [appendCourseId, name, position],
          );
        }
        const appendConcurrentPath = `/api/courses/${appendCourseId}/curriculum`;
        const appendResponses = await Promise.all([
          api(appendConcurrentPath, {
            method: "POST",
            cookie,
            csrfToken,
            body: { modules: [moduleData("Concurrent append one")] },
          }),
          api(appendConcurrentPath, {
            method: "POST",
            cookie,
            csrfToken,
            body: { modules: [moduleData("Concurrent append two")] },
          }),
        ]);
        assert.equal(appendResponses[0].response.status, 201);
        assert.equal(appendResponses[1].response.status, 201);
        const appendConcurrentFinal = await api(appendConcurrentPath, { cookie });
        assert.equal(appendConcurrentFinal.data.data.length, 4);
        assert.deepEqual(
          appendConcurrentFinal.data.data.map((module) => module.position),
          [1, 2, 3, 4],
        );

        const [minimumCourseResult] = await pool.execute(
          "INSERT INTO courses (name) VALUES (?)",
          ["Concurrent minimum course"],
        );
        const minimumCourseId = String(minimumCourseResult.insertId);
        createdCourseIds.push(minimumCourseId);
        const minimumPath = `/api/courses/${minimumCourseId}/curriculum`;
        const minimumResponses = await Promise.all([
          api(minimumPath, {
            method: "POST",
            cookie,
            csrfToken,
            body: { modules: [moduleData("Concurrent minimum one")] },
          }),
          api(minimumPath, {
            method: "POST",
            cookie,
            csrfToken,
            body: { modules: [moduleData("Concurrent minimum two")] },
          }),
        ]);
        assert.equal(minimumResponses[0].response.status, 201);
        assert.equal(minimumResponses[1].response.status, 201);
        const minimumFinal = await api(minimumPath, { cookie });
        assert.equal(minimumFinal.data.data.length, 2);
        assert.deepEqual(
          minimumFinal.data.data.map((module) => module.position),
          [1, 2],
        );

        const persistenceApp = createApp({
          pool,
          sessionStore: new MySqlSessionStore(pool),
          sessionSecret: appSessionSecret,
          nodeEnv: "test",
          trustedProxyHops: 1,
        });
        const persistenceServer = persistenceApp.listen(0);
        await new Promise((resolve, reject) => {
          persistenceServer.once("listening", resolve);
          persistenceServer.once("error", reject);
        });
        try {
          const response = await fetch(
            `http://127.0.0.1:${persistenceServer.address().port}${curriculumPath}`,
            { headers: { cookie } },
          );
          assert.equal(response.status, 200);
          assert.equal((await response.json()).data.length, 2);
        } finally {
          await new Promise((resolve, reject) => {
            persistenceServer.close((error) => error ? reject(error) : resolve());
          });
        }

        const trainerCsrf = await getCsrf();
        const trainerSession = await login(
          trainerEmail,
          trainerPassword,
          trainerCsrf.cookie,
          trainerCsrf.csrfToken,
        );
        assert.equal(trainerSession.response.status, 200);
        const trainerCurriculum = await api(curriculumPath, {
          cookie: trainerSession.cookie,
        });
        assert.equal(trainerCurriculum.response.status, 403);
        const trainerCreate = await api("/api/courses", {
          method: "POST",
          cookie: trainerSession.cookie,
          csrfToken: trainerSession.data.csrfToken,
          body: createPayload("Trainer forbidden", [
            moduleData("Forbidden module one"),
            moduleData("Forbidden module two"),
          ]),
        });
        assert.equal(trainerCreate.response.status, 403);
        await api("/api/auth/logout", {
          method: "POST",
          cookie: trainerSession.cookie,
          csrfToken: trainerSession.data.csrfToken,
        });

        const operatorPlan = await api(curriculumPath, {
          cookie: operatorSession.cookie,
        });
        assert.equal(operatorPlan.response.status, 200);
        const operatorAppend = await api(curriculumPath, {
          method: "POST",
          cookie: operatorSession.cookie,
          csrfToken: operatorSession.data.csrfToken,
          body: {
            modules: [
              moduleData("Operator addition one"),
              moduleData("Operator addition two"),
            ],
          },
        });
        assert.equal(operatorAppend.response.status, 201);
        await api("/api/auth/logout", {
          method: "POST",
          cookie: operatorSession.cookie,
          csrfToken: operatorSession.data.csrfToken,
        });
      } finally {
        cookie = adminAuth.cookie;
        csrfToken = adminAuth.csrfToken;
        if (operatorId) {
          await pool.execute("DELETE FROM notifications WHERE user_id = ?", [operatorId]);
          await pool.execute("DELETE FROM users WHERE id = ?", [operatorId]);
        }
        for (const courseId of createdCourseIds) {
          await pool.execute("DELETE FROM course_modules WHERE course_id = ?", [courseId]);
          await pool.execute("DELETE FROM courses WHERE id = ?", [courseId]);
        }
      }
    });
    for (const path of ["attendance", "assessments", "results"]) {
      const list = await api(`/api/${path}`, { cookie });
      assert.equal(list.response.status, 200);
      const deniedCreate = await api(`/api/${path}`, {
        method: "POST",
        cookie,
        csrfToken,
        body: {},
      });
      assert.equal(deniedCreate.response.status, 403);
      const deniedUpdate = await api(`/api/${path}/1`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: {},
      });
      assert.equal(deniedUpdate.response.status, 403);
      const deniedDelete = await api(`/api/${path}/1`, {
        method: "DELETE",
        cookie,
        csrfToken,
      });
      assert.equal(deniedDelete.response.status, 403);
    }

    await t.test("account session invalidation", async () => {
      const deactivateEmail = `integration-deactivate-${randomUUID()}@example.invalid`;
      const resetEmail = `integration-reset-${randomUUID()}@example.invalid`;
      const deactivatePassword = "temporary-deactivate-password";
      const resetPassword = "temporary-reset-password";

      const deactivated = await api("/api/users", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          email: deactivateEmail,
          password: deactivatePassword,
          role: "admin",
          is_active: true,
        },
      });
      assert.equal(deactivated.response.status, 201);

      const deactivateCsrf = await getCsrf();
      const deactivateLogin = await login(
        deactivateEmail,
        deactivatePassword,
        deactivateCsrf.cookie,
        deactivateCsrf.csrfToken,
      );
      assert.equal(deactivateLogin.response.status, 200);

      const [deactivateVersionBefore] = await pool.execute(
        "SELECT auth_version FROM users WHERE id = ?",
        [deactivated.data.id],
      );
      const deactivateUpdate = await api(`/api/users/${deactivated.data.id}`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: { is_active: false },
      });
      assert.equal(deactivateUpdate.response.status, 200);
      const [deactivateVersionAfter] = await pool.execute(
        "SELECT auth_version FROM users WHERE id = ?",
        [deactivated.data.id],
      );
      assert.equal(
        Number(deactivateVersionAfter[0].auth_version),
        Number(deactivateVersionBefore[0].auth_version) + 1,
      );
      const oldDeactivateSession = await api("/api/auth/me", {
        cookie: deactivateLogin.cookie,
      });
      assert.equal(oldDeactivateSession.response.status, 401);

      const reset = await api("/api/users", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          email: resetEmail,
          password: resetPassword,
          role: "institution_staff",
          is_active: true,
        },
      });
      assert.equal(reset.response.status, 201);

      const resetCsrf = await getCsrf();
      const resetLogin = await login(
        resetEmail,
        resetPassword,
        resetCsrf.cookie,
        resetCsrf.csrfToken,
      );
      assert.equal(resetLogin.response.status, 200);
      for (const path of ["attendance", "assessments", "results"]) {
        const staffList = await api(`/api/${path}`, {
          cookie: resetLogin.cookie,
        });
        assert.equal(staffList.response.status, 200);
        if (path === "assessments") {
          const staffCreate = await api(`/api/${path}`, {
            method: "POST",
            cookie: resetLogin.cookie,
            csrfToken: resetLogin.data.csrfToken,
            body: {},
          });
          assert.equal(staffCreate.response.status, 400);
          assert.equal(staffCreate.data.error.code, "VALIDATION_ERROR");
          const staffUpdate = await api(`/api/${path}/1`, {
            method: "PATCH",
            cookie: resetLogin.cookie,
            csrfToken: resetLogin.data.csrfToken,
            body: {},
          });
          assert.equal(staffUpdate.response.status, 400);
          assert.equal(staffUpdate.data.error.code, "VALIDATION_ERROR");
          const staffDelete = await api(`/api/${path}/1`, {
            method: "DELETE",
            cookie: resetLogin.cookie,
            csrfToken: resetLogin.data.csrfToken,
          });
          assert.equal(staffDelete.response.status, 404);
          continue;
        }
        const staffCreate = await api(`/api/${path}`, {
          method: "POST",
          cookie: resetLogin.cookie,
          csrfToken: resetLogin.data.csrfToken,
          body: {},
        });
        assert.equal(staffCreate.response.status, 403);
        const staffUpdate = await api(`/api/${path}/1`, {
          method: "PATCH",
          cookie: resetLogin.cookie,
          csrfToken: resetLogin.data.csrfToken,
          body: {},
        });
        assert.equal(staffUpdate.response.status, 403);
        const staffDelete = await api(`/api/${path}/1`, {
          method: "DELETE",
          cookie: resetLogin.cookie,
          csrfToken: resetLogin.data.csrfToken,
        });
        assert.equal(staffDelete.response.status, 403);
      }
      assert.equal(
        (await api("/api/dashboard/summary", { cookie: resetLogin.cookie }))
          .response.status,
        200,
      );
      const [staffFixtureCourse] = await pool.execute(
        "INSERT INTO courses (name) VALUES (?)",
        [`Operator global-read ${randomUUID()}`],
      );
      const staffClassIds = [];
      for (const name of ["Operator global class one", "Operator global class two"]) {
        const [classResult] = await pool.execute(
          `INSERT INTO classes
            (course_id, name, starts_on, ends_on, capacity, status)
           VALUES (?, ?, '2027-01-01', '2027-12-31', 5, 'active')`,
          [staffFixtureCourse.insertId, `${name} ${randomUUID()}`],
        );
        staffClassIds.push(String(classResult.insertId));
      }
      const staffClasses = await api("/api/classes", {
        cookie: resetLogin.cookie,
      });
      assert.equal(staffClasses.response.status, 200);
      for (const id of staffClassIds) {
        assert.ok(staffClasses.data.data.some((item) => item.id === id));
      }
      await pool.execute(
        "DELETE FROM classes WHERE id IN (?, ?)",
        staffClassIds,
      );
      await pool.execute("DELETE FROM courses WHERE id = ?", [
        staffFixtureCourse.insertId,
      ]);
      const staffAccounts = await api("/api/users", {
        cookie: resetLogin.cookie,
      });
      assert.equal(staffAccounts.response.status, 403);
      const staffCourse = await api("/api/courses", {
        method: "POST",
        cookie: resetLogin.cookie,
        csrfToken: resetLogin.data.csrfToken,
        body: {
          name: `Operator-created ${randomUUID()}`,
          modules: [
            curriculumModule(`Operator module one ${randomUUID()}`),
            curriculumModule(`Operator module two ${randomUUID()}`),
          ],
        },
      });
      assert.equal(staffCourse.response.status, 201);
      await pool.execute("DELETE FROM course_modules WHERE course_id = ?", [staffCourse.data.id]);
      await pool.execute("DELETE FROM courses WHERE id = ?", [staffCourse.data.id]);

      const changedEmail = `integration-reset-updated-${randomUUID()}@example.invalid`;
      const emailUpdate = await api(`/api/users/${reset.data.id}`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: { email: changedEmail },
      });
      assert.equal(emailUpdate.response.status, 200);
      const currentMe = await api("/api/auth/me", { cookie: resetLogin.cookie });
      assert.equal(currentMe.response.status, 200);
      assert.equal(currentMe.data.user.email, changedEmail);

      const [resetVersionBefore] = await pool.execute(
        "SELECT auth_version FROM users WHERE id = ?",
        [reset.data.id],
      );
      const resetUpdate = await api(`/api/users/${reset.data.id}`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: { password: "new-reset-password-2026" },
      });
      assert.equal(resetUpdate.response.status, 200);
      const [resetVersionAfter] = await pool.execute(
        "SELECT auth_version FROM users WHERE id = ?",
        [reset.data.id],
      );
      assert.equal(
        Number(resetVersionAfter[0].auth_version),
        Number(resetVersionBefore[0].auth_version) + 1,
      );
      const oldResetSession = await api("/api/auth/me", {
        cookie: resetLogin.cookie,
      });
      assert.equal(oldResetSession.response.status, 401);
      await pool.execute(
        "DELETE FROM users WHERE id IN (?, ?)",
        [deactivated.data.id, reset.data.id],
      );

      const [roleTrainer] = await pool.execute(
        "INSERT INTO trainers (first_name, last_name) VALUES (?, ?)",
        ["Role", "Change"],
      );
      const roleUser = await api("/api/users", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          email: `integration-role-change-${randomUUID()}@example.invalid`,
          password: "temporary-role-change-password",
          role: "admin",
          is_active: true,
        },
      });
      assert.equal(roleUser.response.status, 201);
      const roleCsrf = await getCsrf();
      const roleLogin = await login(
        roleUser.data.email,
        "temporary-role-change-password",
        roleCsrf.cookie,
        roleCsrf.csrfToken,
      );
      assert.equal(roleLogin.response.status, 200);
      const [roleVersionBefore] = await pool.execute(
        "SELECT auth_version FROM users WHERE id = ?",
        [roleUser.data.id],
      );
      const roleUpdate = await api(`/api/users/${roleUser.data.id}`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: {
          role: "trainer",
          trainer_id: String(roleTrainer.insertId),
        },
      });
      assert.equal(roleUpdate.response.status, 200);
      const [roleVersionAfter] = await pool.execute(
        "SELECT auth_version FROM users WHERE id = ?",
        [roleUser.data.id],
      );
      assert.equal(
        Number(roleVersionAfter[0].auth_version),
        Number(roleVersionBefore[0].auth_version) + 1,
      );
      const oldRoleSession = await api("/api/auth/me", { cookie: roleLogin.cookie });
      assert.equal(oldRoleSession.response.status, 401);
      await pool.execute("DELETE FROM users WHERE id = ?", [roleUser.data.id]);
      await pool.execute("DELETE FROM trainers WHERE id = ?", [roleTrainer.insertId]);

      const studentEmail = `integration-student-${randomUUID()}@example.invalid`;
      await pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'student')",
        [studentEmail, await bcrypt.hash("temporary-student-password", 4)],
      );
      const studentCsrf = await getCsrf();
      const studentLogin = await login(
        studentEmail,
        "temporary-student-password",
        studentCsrf.cookie,
        studentCsrf.csrfToken,
      );
      assert.equal(studentLogin.response.status, 401);
      assert.equal(studentLogin.data.error.code, "INVALID_CREDENTIALS");
      assert.equal(
        (await api("/api/auth/me", { cookie: studentLogin.cookie })).response.status,
        401,
      );
      assert.equal(
        (await api("/api/classes", { cookie: studentLogin.cookie })).response.status,
        401,
      );
      assert.equal(
        (await api("/api/dashboard/summary", { cookie: studentLogin.cookie }))
          .response.status,
        401,
      );
      await pool.execute("DELETE FROM users WHERE email = ?", [studentEmail]);
    });

    await t.test("all ten modules support create, read, update and delete", async () => {
      const savedAdminAuth = { cookie, csrfToken };
      let operatorId;
      try {
        const operatorEmail = "integration-crud-operator@example.invalid";
        const operatorPassword = "integration-crud-operator-password";
        const operatorAccount = await api("/api/users", {
          method: "POST",
          cookie: savedAdminAuth.cookie,
          csrfToken: savedAdminAuth.csrfToken,
          body: {
            email: operatorEmail,
            password: operatorPassword,
            role: "institution_staff",
            is_active: true,
          },
        });
        assert.equal(operatorAccount.response.status, 201);
        operatorId = operatorAccount.data.id;
        const operatorCsrf = await getCsrf();
        const operatorLogin = await login(
          operatorEmail,
          operatorPassword,
          operatorCsrf.cookie,
          operatorCsrf.csrfToken,
        );
        assert.equal(operatorLogin.response.status, 200);
        cookie = operatorLogin.cookie;
        csrfToken = operatorLogin.data.csrfToken;
        const adminCourseWrite = await api("/api/courses", {
          method: "POST",
          cookie: savedAdminAuth.cookie,
          csrfToken: savedAdminAuth.csrfToken,
          body: { name: `Admin forbidden course ${randomUUID()}` },
        });
        assert.equal(adminCourseWrite.response.status, 403);

      const create = async (path, body) => {
        const result = await api(`/api/${path}`, {
          method: "POST",
          cookie,
          csrfToken,
          body,
        });
        assert.equal(result.response.status, 201, `${path} create`);
        return result.data;
      };
      const read = async (path, id) => {
        const result = await api(`/api/${path}/${id}`, { cookie });
        assert.equal(result.response.status, 200, `${path} read`);
        return result.data;
      };
      const update = async (path, id, body) => {
        const result = await api(`/api/${path}/${id}`, {
          method: "PATCH",
          cookie,
          csrfToken,
          body,
        });
        assert.equal(result.response.status, 200, `${path} update`);
        return result.data;
      };
      const remove = async (path, id) => {
        const result = await api(`/api/${path}/${id}`, {
          method: "DELETE",
          cookie,
          csrfToken,
        });
        assert.equal(result.response.status, 204, `${path} delete`);
      };

      const course = await create("courses", {
        name: "HTTP integration course",
        description: "Test-only course.",
        modules: [
          curriculumModule("CRUD course module one", { practice_hours: "3" }),
          curriculumModule("CRUD course module two", { practice_hours: "4" }),
        ],
      });
      assert.equal((await read("courses", course.id)).name, course.name);
      const courseCurriculum = await api(`/api/courses/${course.id}/curriculum`, { cookie });
      assert.equal(courseCurriculum.response.status, 200);
      const updatedCourse = await api(`/api/courses/${course.id}`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: {
          name: "Updated HTTP course",
          modules: courseCurriculum.data.data.map(({ created_at, updated_at, course_id, position, ...module }) => module),
        },
      });
      assert.equal(
        updatedCourse.response.status,
        200,
        JSON.stringify(updatedCourse.data),
      );
      assert.equal((await read("courses", course.id)).name, "Updated HTTP course");
      const operatorFinanceConfiguration = await api("/api/finance/settings", { cookie });
      assert.equal(operatorFinanceConfiguration.response.status, 403);
      const adminFinancialSettings = await api("/api/finance/settings", {
        cookie: savedAdminAuth.cookie,
      });
      assert.equal(adminFinancialSettings.response.status, 200);
      const setFinancialSettings = await api("/api/finance/settings", {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          installment_rate_percentage: "10",
          maximum_installments: 4,
          reason: "Integration financial configuration",
        },
      });
      assert.equal(setFinancialSettings.response.status, 200);
      const setCourseFinancialSettings = await api(`/api/finance/courses/${course.id}`, {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          default_price: "1000.00",
          installment_limit: 3,
          reason: "Integration course financial configuration",
        },
      });
      assert.equal(setCourseFinancialSettings.response.status, 200);
      const adminOperationalFinance = await api("/api/finance/classes", {
        cookie: savedAdminAuth.cookie,
      });
      assert.equal(adminOperationalFinance.response.status, 403);
      const todayInLuanda = dateInTimeZone(new Date(), "Africa/Luanda");
      const classStartDate = addCalendarDays(todayInLuanda, 1);
      const classEndDate = addCalendarDays(classStartDate, 365);
      const invalidClassDates = await api("/api/classes", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          course_id: course.id,
          name: "Invalid dates test",
          starts_on: addCalendarDays(classStartDate, 1),
          ends_on: classStartDate,
          capacity: 2,
        },
      });
      assert.equal(invalidClassDates.response.status, 400);
      assert.equal(
        invalidClassDates.data.error.code,
        "VALIDATION_ERROR",
      );

      const trainer = await create("trainers", {
        first_name: "Test",
        last_name: "Trainer",
        email: `trainer-${randomUUID()}@example.invalid`,
      });
      assert.equal((await read("trainers", trainer.id)).id, trainer.id);
      await update("trainers", trainer.id, { first_name: "Updated" });
      const student = await create("students", {
        first_name: "Test",
        last_name: "Student",
        email: `student-${randomUUID()}@example.invalid`,
      });
      assert.equal((await read("students", student.id)).id, student.id);
      await update("students", student.id, { first_name: "Updated" });
      const classRecord = await create("classes", {
        course_id: course.id,
        name: "HTTP integration class",
        starts_on: classStartDate,
        ends_on: classEndDate,
        capacity: 2,
        status: "active",
      });
      const inheritedClassPrice = await api("/api/finance/classes", { cookie });
      assert.equal(inheritedClassPrice.response.status, 200);
      assert.equal(
        inheritedClassPrice.data.data.find((item) => item.id === classRecord.id).price,
        "1000.00",
      );
      const adminClassPriceChange = await api(`/api/finance/classes/${classRecord.id}/price`, {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: { price: "1100.00", reason: "Admin cannot manage operational class pricing" },
      });
      assert.equal(adminClassPriceChange.response.status, 403);
      const operatorClassPrice = await api(`/api/finance/classes/${classRecord.id}/price`, {
        method: "PATCH",
        cookie,
        csrfToken,
        body: { price: "900.00", reason: "Integration class price override" },
      });
      assert.equal(operatorClassPrice.response.status, 200);
      const changedCoursePrice = await api(`/api/finance/courses/${course.id}`, {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          default_price: "1200.00",
          installment_limit: 3,
          reason: "Integration course price update",
        },
      });
      assert.equal(changedCoursePrice.response.status, 200);
      const classPriceAfterCourseUpdate = await api("/api/finance/classes", { cookie });
      assert.equal(
        classPriceAfterCourseUpdate.data.data.find((item) => item.id === classRecord.id).price,
        "900.00",
      );
      const futureDefaultClass = await create("classes", {
        course_id: course.id,
        name: "Future default price class",
        starts_on: classStartDate,
        ends_on: classEndDate,
        capacity: 2,
        status: "active",
      });
      const futureClassPrice = await api("/api/finance/classes", { cookie });
      assert.equal(
        futureClassPrice.data.data.find((item) => item.id === futureDefaultClass.id).price,
        "1200.00",
      );
      const protectedCourseDelete = await api(`/api/courses/${course.id}`, {
        method: "DELETE",
        cookie,
        csrfToken,
      });
      assert.equal(protectedCourseDelete.response.status, 409);
      assert.equal(
        (await api(`/api/courses/${course.id}/curriculum`, { cookie })).data.data.length,
        2,
      );
      const unfilteredClasses = await api("/api/classes?limit=10", { cookie });
      assert.equal(unfilteredClasses.response.status, 200);
      assert.ok(unfilteredClasses.data.data.some((item) => item.id === classRecord.id));
      const filteredClasses = await api("/api/classes?status=active", { cookie });
      assert.equal(filteredClasses.response.status, 200);
      assert.ok(filteredClasses.data.data.some((item) => item.id === classRecord.id));
      assert.equal((await read("classes", classRecord.id)).id, classRecord.id);
      await update("classes", classRecord.id, { location: "Test room" });
      const makeRoom = async (name) => {
        const result = await api("/api/academic/rooms", {
          method: "POST", cookie, csrfToken, body: { name },
        });
        assert.equal(result.response.status, 201, `room ${name} create`);
        return result.data;
      };
      const testRoom = await makeRoom("Test room");
      const differentRoom = await makeRoom("Different room");
      const auditRoom = await makeRoom("Shared audit room");
      const deniedScheduleWrite = await api("/api/academic/schedules", {
        method: "POST", cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken, body: {},
      });
      assert.equal(deniedScheduleWrite.response.status, 403);
      const enrollment = await create("enrollments", {
        class_id: classRecord.id,
        student_id: student.id,
      });
      const initialFinanceDetails = await api(`/api/finance/enrollments/${enrollment.id}`, { cookie });
      assert.equal(initialFinanceDetails.response.status, 200);
      assert.equal(initialFinanceDetails.data.plan.base_price, "900.00");
      assert.equal(initialFinanceDetails.data.plan.installment_rate_percentage, "10");
      assert.equal(initialFinanceDetails.data.plan.effective_installment_limit, 3);
      assert.equal(initialFinanceDetails.data.plan.is_migration_backfill, false);
      const laterFinancialSettings = await api("/api/finance/settings", {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          installment_rate_percentage: "20",
          maximum_installments: 2,
          reason: "Verify financial snapshots remain unchanged",
        },
      });
      assert.equal(laterFinancialSettings.response.status, 200);
      const laterCourseFinancialSettings = await api(`/api/finance/courses/${course.id}`, {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          default_price: "1300.00",
          installment_limit: null,
          reason: "Verify captured course conditions remain unchanged",
        },
      });
      assert.equal(laterCourseFinancialSettings.response.status, 200);
      const capturedPlanLimit = await api(`/api/finance/enrollments/${enrollment.id}`, { cookie });
      assert.equal(capturedPlanLimit.data.plan.base_price, "900.00");
      assert.equal(capturedPlanLimit.data.plan.installment_rate_percentage, "10");
      assert.equal(capturedPlanLimit.data.plan.global_installment_limit, 4);
      assert.equal(capturedPlanLimit.data.plan.course_installment_limit, 3);
      const courseLimitExceeded = await api(`/api/finance/enrollments/${enrollment.id}/plan`, {
        method: "PUT",
        cookie,
        csrfToken,
        body: { installment_count: 4, reason: "Check course installment limit" },
      });
      assert.equal(courseLimitExceeded.response.status, 400);
      const globalLimitStudent = await create("students", {
        first_name: "Global Limit",
        last_name: "Fixture",
      });
      const globalLimitEnrollment = await create("enrollments", {
        class_id: futureDefaultClass.id,
        student_id: globalLimitStudent.id,
      });
      const globalLimitDetails = await api(`/api/finance/enrollments/${globalLimitEnrollment.id}`, { cookie });
      assert.equal(globalLimitDetails.data.plan.course_installment_limit, null);
      assert.equal(globalLimitDetails.data.plan.global_installment_limit, 2);
      assert.equal(globalLimitDetails.data.plan.effective_installment_limit, 2);
      const globalLimitExceeded = await api(`/api/finance/enrollments/${globalLimitEnrollment.id}/plan`, {
        method: "PUT",
        cookie,
        csrfToken,
        body: { installment_count: 3, reason: "Check global installment limit" },
      });
      assert.equal(globalLimitExceeded.response.status, 400);
      const historicalClass = await create("classes", {
        course_id: course.id,
        name: "Historical backfill class",
        starts_on: classStartDate,
        ends_on: classEndDate,
        capacity: 2,
        status: "active",
      });
      const historicalStudent = await create("students", {
        first_name: "Historical",
        last_name: "Backfill",
      });
      const historicalEnrollment = await create("enrollments", {
        class_id: historicalClass.id,
        student_id: historicalStudent.id,
      });
      await pool.execute(
        `UPDATE enrollment_financial_plans
         SET base_price = 0.00, total_amount = 0.00, is_migration_backfill = TRUE
         WHERE enrollment_id = ?`,
        [historicalEnrollment.id],
      );
      await pool.execute(
        "UPDATE financial_installments SET amount = 0.00 WHERE enrollment_id = ?",
        [historicalEnrollment.id],
      );
      await pool.execute(
        "UPDATE enrollments SET status = 'confirmed' WHERE id = ?",
        [historicalEnrollment.id],
      );
      const historicalDetails = await api(
        `/api/finance/enrollments/${historicalEnrollment.id}`,
        { cookie },
      );
      assert.equal(historicalDetails.response.status, 200);
      assert.equal(historicalDetails.data.plan.is_unregularized_backfill, true);
      assert.equal(historicalDetails.data.plan.base_price, null);
      assert.equal(historicalDetails.data.plan.balance, null);
      assert.equal(historicalDetails.data.plan.installments[0].amount, null);
      const placeholderReport = await api(
        `/api/finance/reports?enrollment_id=${historicalEnrollment.id}`,
        { cookie },
      );
      assert.equal(placeholderReport.response.status, 200);
      assert.equal(placeholderReport.data.data.length, 0);
      const historicalQueue = await api("/api/finance/historical-plans", { cookie });
      assert.equal(historicalQueue.response.status, 200);
      assert.equal(
        (await api("/api/finance/historical-plans", {
          cookie: savedAdminAuth.cookie,
        })).response.status,
        403,
      );
      const historicalEntry = historicalQueue.data.data.find(
        (item) => item.enrollment_id === historicalEnrollment.id,
      );
      assert.equal(historicalEntry.status, "pending");
      assert.equal(historicalEntry.can_regularize, false);
      const legacyInstallmentId = historicalDetails.data.plan.installments[0].id;
      const blockedPlaceholderPayment = await api(
        `/api/finance/enrollments/${historicalEnrollment.id}/payments`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            idempotency_key: randomUUID(),
            amount: "0.01",
            allocations: [{ installment_id: legacyInstallmentId, amount: "0.01" }],
          },
        },
      );
      assert.equal(blockedPlaceholderPayment.response.status, 409);
      assert.equal(blockedPlaceholderPayment.data.error.code, "INSTALLMENT_OVERPAID");
      const unauthorizedRegularization = await api(
        `/api/finance/historical-plans/${historicalEnrollment.id}/regularization`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            confirmed_amount: "1250.00",
            information_source: "Institutional archive",
            reason: "Confirm documented historical amount",
          },
        },
      );
      assert.equal(unauthorizedRegularization.response.status, 403);
      const [adminRecords] = await pool.execute(
        "SELECT id FROM users WHERE email = ? LIMIT 1",
        [adminEmail],
      );
      await pool.execute(
        `INSERT INTO financial_user_permissions
         (user_id, permission_key, granted_by, reason)
         VALUES (?, 'financial.backfill.regularize', ?, ?)`,
        [operatorId, adminRecords[0].id, "Explicit integration-test grant"],
      );
      const activityClass = await create("classes", {
        course_id: course.id,
        name: "Backfill with financial activity",
        starts_on: classStartDate,
        ends_on: classEndDate,
        capacity: 2,
        status: "active",
      });
      const activityStudent = await create("students", {
        first_name: "Historical",
        last_name: "Activity",
      });
      const activityEnrollment = await create("enrollments", {
        class_id: activityClass.id,
        student_id: activityStudent.id,
      });
      const activityPlan = await api(
        `/api/finance/enrollments/${activityEnrollment.id}`,
        { cookie },
      );
      const historicPayment = await api(
        `/api/finance/enrollments/${activityEnrollment.id}/payments`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            idempotency_key: randomUUID(),
            amount: "1.00",
            allocations: [{
              installment_id: activityPlan.data.plan.installments[0].id,
              amount: "1.00",
            }],
          },
        },
      );
      assert.equal(historicPayment.response.status, 201);
      const historicReceipt = await api(
        `/api/finance/payments/${historicPayment.data.id}/receipt`,
        { method: "POST", cookie, csrfToken },
      );
      assert.equal(historicReceipt.response.status, 201);
      await pool.execute(
        "UPDATE enrollment_financial_plans SET is_migration_backfill = TRUE WHERE enrollment_id = ?",
        [activityEnrollment.id],
      );
      await pool.execute(
        "UPDATE enrollments SET status = 'confirmed' WHERE id = ?",
        [activityEnrollment.id],
      );
      const blockedActivityRegularization = await api(
        `/api/finance/historical-plans/${activityEnrollment.id}/regularization`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            confirmed_amount: "1250.00",
            information_source: "Institutional archive",
            reason: "Must preserve existing payment and receipt",
          },
        },
      );
      assert.equal(blockedActivityRegularization.response.status, 409);
      assert.equal(
        blockedActivityRegularization.data.error.code,
        "FINANCIAL_BACKFILL_HAS_ACTIVITY",
      );
      const retainedActivity = await api(
        `/api/finance/enrollments/${activityEnrollment.id}`,
        { cookie },
      );
      assert.equal(retainedActivity.data.payments.length, 1);
      assert.equal(retainedActivity.data.receipts.length, 1);
      const activityQueue = await api("/api/finance/historical-plans", { cookie });
      assert.equal(
        activityQueue.data.data.find(
          (item) => item.enrollment_id === activityEnrollment.id,
        ).status,
        "blocked_existing_activity",
      );
      const missingReason = await api(
        `/api/finance/historical-plans/${historicalEnrollment.id}/regularization`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            confirmed_amount: "1250.00",
            information_source: "Institutional archive",
            reason: " ",
          },
        },
      );
      assert.equal(missingReason.response.status, 400);
      const regularizedHistorical = await api(
        `/api/finance/historical-plans/${historicalEnrollment.id}/regularization`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            confirmed_amount: "1250.00",
            information_source: "Institutional archive, file 17",
            reason: "Confirm documented historical amount",
          },
        },
      );
      assert.equal(regularizedHistorical.response.status, 200, JSON.stringify(regularizedHistorical.data));
      assert.equal(regularizedHistorical.data.plan.base_price, "1250.00");
      assert.equal(regularizedHistorical.data.plan.total_amount, "1250.00");
      assert.equal(regularizedHistorical.data.plan.is_migration_backfill, true);
      assert.equal(regularizedHistorical.data.plan.frozen, true);
      assert.equal(regularizedHistorical.data.plan.regularization.information_source, "Institutional archive, file 17");
      assert.ok(regularizedHistorical.data.history.some(
        (entry) => entry.event_type === "historical_plan_regularized",
      ));
      const duplicateRegularization = await api(
        `/api/finance/historical-plans/${historicalEnrollment.id}/regularization`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: {
            confirmed_amount: "1250.00",
            information_source: "Institutional archive, file 17",
            reason: "Retry must not create another plan",
          },
        },
      );
      assert.equal(duplicateRegularization.response.status, 409);
      assert.equal(
        duplicateRegularization.data.error.code,
        "FINANCIAL_BACKFILL_ALREADY_REGULARIZED",
      );
      const [regularizationRows] = await pool.execute(
        `SELECT original_plan, original_installment
         FROM financial_plan_regularizations WHERE enrollment_id = ?`,
        [historicalEnrollment.id],
      );
      const originalPlan = typeof regularizationRows[0].original_plan === "string"
        ? JSON.parse(regularizationRows[0].original_plan)
        : regularizationRows[0].original_plan;
      const originalInstallment = typeof regularizationRows[0].original_installment === "string"
        ? JSON.parse(regularizationRows[0].original_installment)
        : regularizationRows[0].original_installment;
      assert.equal(originalPlan.base_price, "0.00");
      assert.equal(originalPlan.is_migration_backfill, true);
      assert.equal(originalPlan.is_frozen, true);
      assert.equal(originalInstallment.amount, "0.00");
      const regularizedQueue = await api("/api/finance/historical-plans", { cookie });
      assert.equal(
        regularizedQueue.data.data.find(
          (item) => item.enrollment_id === historicalEnrollment.id,
        ).status,
        "regularized",
      );
      const enrollmentFinance = await api(`/api/finance/enrollments/${enrollment.id}/plan`, {
        method: "PUT",
        cookie,
        csrfToken,
        body: { installment_count: 3, reason: "Integration three-installment plan" },
      });
      assert.equal(enrollmentFinance.response.status, 200, JSON.stringify(enrollmentFinance.data));
      assert.equal(enrollmentFinance.data.plan.total_amount, "1170.00");
      assert.deepEqual(
        enrollmentFinance.data.plan.installments.map((installment) => installment.amount),
        ["390.00", "390.00", "390.00"],
      );
      const confirmedEnrollment = await api(`/api/academic/enrollments/${enrollment.id}/confirm`, {
        method: "POST",
        cookie,
        csrfToken,
      });
      assert.equal(confirmedEnrollment.response.status, 200);
      assert.equal(confirmedEnrollment.data.status, "confirmed");
      const frozenPlanChange = await api(`/api/finance/enrollments/${enrollment.id}/plan`, {
        method: "PUT",
        cookie,
        csrfToken,
        body: { installment_count: 2, reason: "Must not change a confirmed plan" },
      });
      assert.equal(frozenPlanChange.response.status, 409);
      const trainerFinancialCsrf = await getCsrf();
      const trainerFinancialLogin = await login(
        trainerEmail,
        trainerPassword,
        trainerFinancialCsrf.cookie,
        trainerFinancialCsrf.csrfToken,
      );
      assert.equal(trainerFinancialLogin.response.status, 200);
      const trainerFinanceRead = await api(`/api/finance/enrollments/${enrollment.id}`, {
        cookie: trainerFinancialLogin.cookie,
      });
      assert.equal(trainerFinanceRead.response.status, 403);
      const trainerHistoricalFinance = await api("/api/finance/historical-plans", {
        cookie: trainerFinancialLogin.cookie,
      });
      assert.equal(trainerHistoricalFinance.response.status, 403);
      const financeInstallments = enrollmentFinance.data.plan.installments;
      const firstAllocation = [{ installment_id: financeInstallments[0].id, amount: "100.00" }];
      const financePaymentDate = `${dateInTimeZone(new Date(), "Africa/Luanda")}T12:00:00`;
      const duplicatePaymentBody = {
        idempotency_key: randomUUID(),
        amount: "100.00",
        paid_at: financePaymentDate,
        allocations: firstAllocation,
      };
      const duplicatePaymentRequests = await Promise.all([
        api(`/api/finance/enrollments/${enrollment.id}/payments`, {
          method: "POST", cookie, csrfToken, body: duplicatePaymentBody,
        }),
        api(`/api/finance/enrollments/${enrollment.id}/payments`, {
          method: "POST", cookie, csrfToken, body: duplicatePaymentBody,
        }),
      ]);
      assert.deepEqual(
        duplicatePaymentRequests.map((result) => result.response.status).sort(),
        [200, 201],
      );
      assert.equal(
        duplicatePaymentRequests[0].data.id,
        duplicatePaymentRequests[1].data.id,
      );
      assert.ok(duplicatePaymentRequests.some((result) => result.data.idempotent_replay));
      const originalPaymentId = duplicatePaymentRequests[0].data.id;
      const [[originalAllocation]] = await pool.execute(
        "SELECT id FROM financial_allocations WHERE payment_id = ? LIMIT 1",
        [originalPaymentId],
      );
      await assert.rejects(
        pool.execute("DELETE FROM financial_payments WHERE id = ?", [originalPaymentId]),
        (error) => error.sqlState === "45000",
      );
      await assert.rejects(
        pool.execute("DELETE FROM financial_allocations WHERE id = ?", [originalAllocation.id]),
        (error) => error.sqlState === "45000",
      );
      const partialPlan = await api(`/api/finance/enrollments/${enrollment.id}`, { cookie });
      assert.equal(partialPlan.data.plan.total_received, "100.00");
      assert.equal(partialPlan.data.plan.installments[0].status, "partially_paid");
      const finishFirstInstallment = await api(`/api/finance/enrollments/${enrollment.id}/payments`, {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          idempotency_key: randomUUID(),
          amount: "290.00",
          paid_at: financePaymentDate,
          allocations: [{ installment_id: financeInstallments[0].id, amount: "290.00" }],
        },
      });
      assert.equal(finishFirstInstallment.response.status, 201);
      const concurrentOverpayments = await Promise.all(
        [randomUUID(), randomUUID()].map((idempotencyKey) =>
          api(`/api/finance/enrollments/${enrollment.id}/payments`, {
            method: "POST",
            cookie,
            csrfToken,
            body: {
              idempotency_key: idempotencyKey,
              amount: "200.00",
              paid_at: financePaymentDate,
              allocations: [{ installment_id: financeInstallments[1].id, amount: "200.00" }],
            },
          }),
        ),
      );
      assert.deepEqual(
        concurrentOverpayments.map((result) => result.response.status).sort(),
        [201, 409],
      );
      const successfulConcurrentPayment = concurrentOverpayments.find(
        (result) => result.response.status === 201,
      );
      const reversePayment = await api(
        `/api/finance/payments/${successfulConcurrentPayment.data.id}/reversal`,
        {
          method: "POST",
          cookie,
          csrfToken,
          body: { reason: "Integration reversal restores the installment balance" },
        },
      );
      assert.equal(reversePayment.response.status, 200);
      assert.equal(reversePayment.data.status, "reversed");
      const balanceAfterReversal = await api(`/api/finance/enrollments/${enrollment.id}`, { cookie });
      assert.equal(balanceAfterReversal.data.plan.total_received, "390.00");
      assert.equal(balanceAfterReversal.data.plan.installments[1].balance, "390.00");
      const settleRemaining = await api(`/api/finance/enrollments/${enrollment.id}/payments`, {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          idempotency_key: randomUUID(),
          amount: "780.00",
          paid_at: financePaymentDate,
          allocations: [
            { installment_id: financeInstallments[1].id, amount: "390.00" },
            { installment_id: financeInstallments[2].id, amount: "390.00" },
          ],
        },
      });
      assert.equal(settleRemaining.response.status, 201);
      const receiptBefore = await api(`/api/finance/enrollments/${enrollment.id}`, { cookie });
      const issuedReceipt = await api(`/api/finance/payments/${settleRemaining.data.id}/receipt`, {
        method: "POST",
        cookie,
        csrfToken,
      });
      assert.equal(issuedReceipt.response.status, 201);
      const repeatedReceipt = await api(`/api/finance/payments/${settleRemaining.data.id}/receipt`, {
        method: "POST",
        cookie,
        csrfToken,
      });
      assert.equal(repeatedReceipt.response.status, 200);
      assert.equal(repeatedReceipt.data.id, issuedReceipt.data.id);
      const receiptPdf = await fetch(
        `${baseUrl}/api/finance/receipts/${issuedReceipt.data.id}/pdf`,
        { headers: { cookie } },
      );
      assert.equal(receiptPdf.status, 200);
      assert.match(receiptPdf.headers.get("content-type"), /application\/pdf/);
      const receiptBytes = new Uint8Array(await receiptPdf.arrayBuffer());
      assert.equal(String.fromCharCode(...receiptBytes.slice(0, 4)), "%PDF");
      const receiptAfter = await api(`/api/finance/enrollments/${enrollment.id}`, { cookie });
      assert.equal(receiptAfter.data.payments.length, receiptBefore.data.payments.length);
      assert.equal(receiptAfter.data.plan.balance, "0.00");
      assert.ok(receiptAfter.data.payments.some(
        (payment) => payment.id === successfulConcurrentPayment.data.id && payment.status === "reversed",
      ));
      assert.ok(receiptAfter.data.history.some((entry) => entry.event_type === "payment_reversed"));
      const financialReport = await api(`/api/finance/reports?enrollment_id=${enrollment.id}`, { cookie });
      assert.equal(financialReport.response.status, 200);
      assert.equal(financialReport.data.summary.total_planned, "1170.00");
      assert.equal(financialReport.data.summary.total_received, "1170.00");
      const today = financePaymentDate.slice(0, 10);
      const periodFinancialReport = await api(
        `/api/finance/reports?enrollment_id=${enrollment.id}&from=${today}&to=${today}`,
        { cookie },
      );
      assert.equal(periodFinancialReport.response.status, 200);
      assert.equal(periodFinancialReport.data.summary.received_in_period, "1170.00");
      assert.equal(
        periodFinancialReport.data.data[0].is_migration_backfill,
        false,
      );
      const financialXlsx = await fetch(
        `${baseUrl}/api/finance/reports.xlsx?enrollment_id=${enrollment.id}`,
        { headers: { cookie } },
      );
      assert.equal(financialXlsx.status, 200);
      assert.match(financialXlsx.headers.get("content-type"), /spreadsheetml\.sheet/);
      const xlsxBytes = new Uint8Array(await financialXlsx.arrayBuffer());
      assert.deepEqual([...xlsxBytes.slice(0, 2)], [0x50, 0x4b]);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(Buffer.from(xlsxBytes));
      assert.equal(workbook.worksheets[0].name, "Financeiro");
      assert.equal(workbook.worksheets[1].name, "Resumo");
      const financialPdf = await fetch(
        `${baseUrl}/api/finance/reports.pdf?enrollment_id=${enrollment.id}`,
        { headers: { cookie } },
      );
      assert.equal(financialPdf.status, 200);
      assert.match(financialPdf.headers.get("content-type"), /application\/pdf/);
      assert.equal(
        Buffer.from(await financialPdf.arrayBuffer()).subarray(0, 4).toString(),
        "%PDF",
      );
      assert.equal((await read("enrollments", enrollment.id)).id, enrollment.id);
      const confirmedDashboard = await api("/api/dashboard/summary", { cookie });
      assert.equal(confirmedDashboard.response.status, 200);
      assert.ok(confirmedDashboard.data.enrollments >= 1);
      const confirmedDistribution = await api("/api/dashboard/classes", { cookie });
      assert.equal(confirmedDistribution.response.status, 200);
      assert.ok(
        confirmedDistribution.data.data.some(
          (entry) => entry.id === classRecord.id && entry.current_enrollments === 1,
        ),
      );
      const cancelledStudent = await create("students", {
        first_name: "Cancellation",
        last_name: "Fixture",
      });
      const cancelledEnrollment = await create("enrollments", {
        class_id: classRecord.id,
        student_id: cancelledStudent.id,
      });
      await update("enrollments", cancelledEnrollment.id, { status: "cancelled" });
      assert.equal((await read("enrollments", cancelledEnrollment.id)).status, "cancelled");
      const assignment = await api("/api/trainer-assignments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          trainer_id: trainer.id,
          assigned_at: "2026-01-01T09:00:00",
        },
      });
      assert.equal(assignment.response.status, 201);
      const assignmentPath = `${classRecord.id}/${trainer.id}`;
      const assignmentRead = await api(
        `/api/trainer-assignments/${assignmentPath}`,
        { cookie },
      );
      assert.equal(assignmentRead.response.status, 200);
      const assignmentUpdate = await api(
        `/api/trainer-assignments/${assignmentPath}`,
        {
          method: "PATCH",
          cookie,
          csrfToken,
          body: { assigned_at: "2026-01-01T09:00:00" },
        },
      );
      assert.equal(assignmentUpdate.response.status, 200);
      const trainerAssignment = await api("/api/trainer-assignments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          trainer_id: String(setupTrainerId),
          assigned_at: "2026-01-01T09:00:00",
        },
      });
      assert.equal(trainerAssignment.response.status, 201);

      const foreignClass = await create("classes", {
        course_id: course.id,
        name: "Class assigned to another trainer",
        starts_on: classStartDate,
        ends_on: classEndDate,
        capacity: 2,
        status: "active",
      });
      const foreignAssignment = await api("/api/trainer-assignments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: foreignClass.id,
          trainer_id: trainer.id,
          assigned_at: "2026-12-01T09:00:00",
        },
      });
      assert.equal(foreignAssignment.response.status, 201);
      const otherTrainer = await create("trainers", {
        first_name: "Different",
        last_name: "Trainer",
      });
      const otherTrainerAssignment = await api("/api/trainer-assignments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: foreignClass.id,
          trainer_id: otherTrainer.id,
          assigned_at: "2026-01-01T09:00:00",
        },
      });
      assert.equal(otherTrainerAssignment.response.status, 201);
      const isoWeekday = (date) => {
        const weekday = new Date(`${date}T00:00:00.000Z`).getUTCDay();
        return weekday === 0 ? 7 : weekday;
      };
      const firstWeekday = isoWeekday(classStartDate);
      const nextWeekday = firstWeekday === 7 ? 1 : firstWeekday + 1;
      const lastWeekday = nextWeekday === 7 ? 1 : nextWeekday + 1;
      const createSchedule = async (body) => {
        const result = await api("/api/academic/schedules", { method: "POST", cookie, csrfToken, body });
        assert.equal(result.response.status, 201, `schedule create: ${JSON.stringify(result.data)}`);
        return result.data;
      };
      const schedule = await createSchedule({
        class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
        session_type: "theory", trainer_id: String(setupTrainerId), room_id: String(testRoom.id),
        days: [firstWeekday], starts_at: "08:30", ends_at: "10:15",
      });
      const afternoonSchedule = await createSchedule({
        class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
        session_type: "practice", trainer_id: String(setupTrainerId), room_id: String(differentRoom.id),
        days: [nextWeekday], starts_at: "13:00", ends_at: "17:00",
      });
      const nightSchedule = await createSchedule({
        class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
        session_type: "practice", trainer_id: String(setupTrainerId), room_id: String(auditRoom.id),
        days: [lastWeekday], starts_at: "18:00", ends_at: "22:00",
      });
      assert.ok(afternoonSchedule.id && nightSchedule.id);
      const listedSchedules = await api("/api/academic/schedules", { cookie });
      assert.equal(listedSchedules.response.status, 200);
      assert.ok(listedSchedules.data.data.some((row) => row.id === schedule.id));
      const editedSchedule = await api(`/api/academic/schedules/${schedule.id}`, {
        method: "PATCH", cookie, csrfToken, body: { ends_at: "10:00", days: [firstWeekday] },
      });
      assert.equal(editedSchedule.response.status, 200);
      assert.equal(editedSchedule.data.ends_at, "10:00");

      const invalidShift = await api("/api/academic/schedules", {
        method: "POST", cookie, csrfToken, body: {
          class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
          session_type: "theory", trainer_id: String(setupTrainerId), room_id: String(auditRoom.id),
          days: [firstWeekday], starts_at: "11:30", ends_at: "13:00",
        },
      });
      assert.equal(invalidShift.response.status, 400);
      assert.equal(invalidShift.data.error.code, "INVALID_SHIFT");
      for (const reference of [
        { module_id: "999999999", trainer_id: String(setupTrainerId), room_id: String(testRoom.id) },
        { module_id: String(courseCurriculum.data.data[0].id), trainer_id: "999999999", room_id: String(testRoom.id) },
        { module_id: String(courseCurriculum.data.data[0].id), trainer_id: String(setupTrainerId), room_id: "999999999" },
      ]) {
        const missing = await api("/api/academic/schedules", { method: "POST", cookie, csrfToken,
          body: { class_id: classRecord.id, session_type: "theory", days: [firstWeekday], starts_at: "08:00", ends_at: "09:00", ...reference },
        });
        assert.equal(missing.response.status, 404);
      }
      const unassignedTrainer = await api("/api/academic/schedules", { method: "POST", cookie, csrfToken,
        body: { class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
          session_type: "theory", trainer_id: String(otherTrainer.id), room_id: String(testRoom.id),
          days: [firstWeekday], starts_at: "08:00", ends_at: "09:00" },
      });
      assert.equal(unassignedTrainer.response.status, 409);
      assert.equal(unassignedTrainer.data.error.code, "TRAINER_NOT_ASSIGNED");
      const patternConflict = await api("/api/academic/schedules", { method: "POST", cookie, csrfToken,
        body: { class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
          session_type: "practice", trainer_id: String(setupTrainerId), room_id: String(testRoom.id),
          days: [firstWeekday], starts_at: "09:00", ends_at: "10:30" },
      });
      assert.equal(patternConflict.response.status, 409);
      assert.equal(patternConflict.data.error.code, "ROOM_SCHEDULE_CONFLICT");

      const generatedSessions = await api(`/api/academic/schedules/${schedule.id}/generate`, {
        method: "POST", cookie, csrfToken, body: { from: classStartDate, to: classStartDate },
      });
      assert.equal(generatedSessions.response.status, 200, JSON.stringify(generatedSessions.data));
      assert.equal(generatedSessions.data.generated, 1);
      const repeatedGeneration = await api(`/api/academic/schedules/${schedule.id}/generate`, {
        method: "POST", cookie, csrfToken, body: { from: classStartDate, to: classStartDate },
      });
      assert.equal(repeatedGeneration.data.generated, 0);
      assert.equal(repeatedGeneration.data.duplicates, 1);
      const generatedSessionId = generatedSessions.data.session_ids[0];
      await pool.execute("INSERT INTO attendance (class_id, lesson_id, enrollment_id, status) VALUES (?, ?, ?, 'present')", [classRecord.id, generatedSessionId, enrollment.id]);
      const protectedSessionDelete = await api(`/api/lessons/${generatedSessionId}`, { method: "DELETE", cookie, csrfToken });
      assert.equal(protectedSessionDelete.response.status, 409);

      const operatorGlobalClasses = await api("/api/classes", { cookie });
      assert.ok(operatorGlobalClasses.data.data.some((item) => item.id === classRecord.id));
      assert.ok(operatorGlobalClasses.data.data.some((item) => item.id === foreignClass.id));
      const foreignEnrollment = await create("enrollments", {
        class_id: foreignClass.id,
        student_id: student.id,
      });
      const foreignLesson = await create("lessons", {
        class_id: foreignClass.id,
        module_id: String(courseCurriculum.data.data[0].id),
        session_type: "practice",
        trainer_id: trainer.id,
        room_id: testRoom.id,
        title: "Foreign trainer lesson",
        starts_at: "2027-03-01T09:00:00",
        ends_at: "2027-03-01T12:00:00",
      });
      const concurrentReservations = await Promise.all([
        api("/api/lessons", { method: "POST", cookie, csrfToken, body: {
          class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
          session_type: "theory", trainer_id: String(setupTrainerId), room_id: String(testRoom.id),
          title: "Concurrent room reservation A", starts_at: `${classStartDate}T20:00:00`, ends_at: `${classStartDate}T21:00:00`,
        } }),
        api("/api/lessons", { method: "POST", cookie, csrfToken, body: {
          class_id: foreignClass.id, module_id: String(courseCurriculum.data.data[0].id),
          session_type: "theory", trainer_id: String(otherTrainer.id), room_id: String(testRoom.id),
          title: "Concurrent room reservation B", starts_at: `${classStartDate}T20:30:00`, ends_at: `${classStartDate}T21:30:00`,
        } }),
      ]);
      assert.deepEqual(concurrentReservations.map((result) => result.response.status).sort(), [201, 409]);
      const concurrentConflict = concurrentReservations.find((result) => result.response.status === 409);
      assert.equal(concurrentConflict.data.error.code, "ROOM_SCHEDULE_CONFLICT");
      const concurrentCreatedId = concurrentReservations.find((result) => result.response.status === 201).data.id;
      const [reservationRows] = await pool.execute(
        `SELECT COUNT(*) AS total FROM room_session_reservations
         WHERE room_id = ? AND starts_at < ? AND ends_at > ?`,
        [testRoom.id, `${classStartDate} 21:30:00`, `${classStartDate} 20:00:00`],
      );
      assert.equal(Number(reservationRows[0].total), 1, "only the winning concurrent operation must have a reservation ledger row");
      const afterConflictReservation = await api("/api/lessons", { method: "POST", cookie, csrfToken, body: {
        class_id: classRecord.id, module_id: String(courseCurriculum.data.data[0].id),
        session_type: "theory", trainer_id: String(setupTrainerId), room_id: String(testRoom.id),
        title: "Reservation after concurrent conflict", starts_at: `${classStartDate}T18:00:00`, ends_at: `${classStartDate}T19:00:00`,
      } });
      assert.equal(afterConflictReservation.response.status, 201, JSON.stringify(afterConflictReservation.data));
      const recoveredReservationId = afterConflictReservation.data.id;

      const trainerCsrf = await getCsrf();
      const trainerSession = await login(
        trainerEmail,
        trainerPassword,
        trainerCsrf.cookie,
        trainerCsrf.csrfToken,
      );
      assert.equal(trainerSession.response.status, 200);
      const trainerAuth = {
        cookie: trainerSession.cookie,
        csrfToken: trainerSession.data.csrfToken,
      };
      const trainerScheduleList = await api("/api/academic/schedules", { cookie: trainerAuth.cookie });
      assert.equal(trainerScheduleList.response.status, 403);
      const trainerAssignedSessions = await api("/api/lessons", { cookie: trainerAuth.cookie });
      assert.equal(trainerAssignedSessions.response.status, 200);
      assert.ok(trainerAssignedSessions.data.data.some((item) => item.class_id === String(classRecord.id)));
      assert.ok(trainerAssignedSessions.data.data.every((item) => [String(classRecord.id), String(foreignClass.id)].includes(item.class_id)));
      const otherTrainerEmail = `integration-other-trainer-${randomUUID()}@example.invalid`;
      const otherTrainerPassword = "integration-other-trainer-password";
      const otherTrainerAccount = await api("/api/users", {
        method: "POST",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          email: otherTrainerEmail,
          password: otherTrainerPassword,
          role: "trainer",
          trainer_id: String(otherTrainer.id),
          is_active: true,
        },
      });
      assert.equal(otherTrainerAccount.response.status, 201);
      const otherTrainerCsrf = await getCsrf();
      const otherTrainerSession = await login(
        otherTrainerEmail,
        otherTrainerPassword,
        otherTrainerCsrf.cookie,
        otherTrainerCsrf.csrfToken,
      );
      assert.equal(otherTrainerSession.response.status, 200);
      const otherTrainerAuth = {
        cookie: otherTrainerSession.cookie,
        csrfToken: otherTrainerSession.data.csrfToken,
      };
      const otherTrainerClasses = await api("/api/classes", {
        cookie: otherTrainerAuth.cookie,
      });
      assert.ok(otherTrainerClasses.data.data.some((item) => item.id === foreignClass.id));
      assert.ok(!otherTrainerClasses.data.data.some((item) => item.id === classRecord.id));
      const trainerClasses = await api("/api/classes?status=active", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(trainerClasses.response.status, 200);
      assert.ok(trainerClasses.data.data.some((item) => item.id === classRecord.id));
      assert.ok(!trainerClasses.data.data.some((item) => item.id === foreignClass.id));
      const foreignClassFilter = await api(
        `/api/enrollments?class_id=${foreignClass.id}`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(foreignClassFilter.response.status, 200);
      assert.equal(foreignClassFilter.data.pagination.total, 0);
      const foreignClassById = await api(`/api/classes/${foreignClass.id}`, {
        cookie: trainerAuth.cookie,
      });
      assert.equal(foreignClassById.response.status, 404);
      const foreignLessonById = await api(`/api/lessons/${foreignLesson.id}`, {
        cookie: trainerAuth.cookie,
      });
      assert.equal(foreignLessonById.response.status, 404);
      const trainerAccounts = await api("/api/users", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(trainerAccounts.response.status, 403);
      const trainerAssignmentDelete = await api(
        `/api/trainer-assignments/${assignmentPath}`,
        {
          method: "DELETE",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
        },
      );
      assert.equal(trainerAssignmentDelete.response.status, 403);
      const foreignAttendance = await api("/api/attendance", {
        method: "POST",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
        body: {
          class_id: foreignClass.id,
          lesson_id: foreignLesson.id,
          enrollment_id: foreignEnrollment.id,
          status: "present",
        },
      });
      assert.equal(foreignAttendance.response.status, 403);

      const lesson = await create("lessons", {
        class_id: classRecord.id,
        module_id: String(courseCurriculum.data.data[0].id),
        session_type: "practice",
        trainer_id: trainer.id,
        room_id: testRoom.id,
        title: "HTTP integration lesson",
        starts_at: "2026-01-02T09:00:00",
        ends_at: "2026-01-02T12:00:00",
      });
      assert.equal((await read("lessons", lesson.id)).id, lesson.id);
      await update("lessons", lesson.id, { title: "Updated lesson" });
      const secondModuleLesson = await create("lessons", {
        class_id: classRecord.id,
        module_id: String(courseCurriculum.data.data[1].id),
        session_type: "practice",
        trainer_id: String(setupTrainerId),
        room_id: differentRoom.id,
        title: "Second module practice session",
        starts_at: "2026-01-03T13:00:00",
        ends_at: "2026-01-03T17:00:00",
      });
      const cancelledLesson = await create("lessons", {
        class_id: classRecord.id,
        module_id: String(courseCurriculum.data.data[0].id),
        session_type: "practice",
        trainer_id: String(setupTrainerId),
        room_id: testRoom.id,
        title: "Cancelled practice session",
        starts_at: "2026-01-04T09:00:00",
        ends_at: "2026-01-04T12:00:00",
        status: "cancelled",
      });
      const futureLesson = await create("lessons", {
        class_id: classRecord.id,
        module_id: String(courseCurriculum.data.data[0].id),
        session_type: "practice",
        trainer_id: String(setupTrainerId),
        room_id: testRoom.id,
        title: "Future practice session",
        starts_at: `${addCalendarDays(classStartDate, 180)}T09:00:00`,
        ends_at: `${addCalendarDays(classStartDate, 180)}T12:00:00`,
      });
      const classOverlapAllowed = await api("/api/lessons", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          session_type: "practice",
          trainer_id: String(setupTrainerId),
          room_id: differentRoom.id,
          title: "Overlapping class schedule",
          starts_at: "2026-01-02T10:00:00",
          ends_at: "2026-01-02T11:00:00",
        },
      });
      assert.equal(classOverlapAllowed.response.status, 201);

      const trainerOverlapAllowed = await api("/api/lessons", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          session_type: "practice",
          trainer_id: String(trainer.id),
          room_id: differentRoom.id,
          title: "Overlapping trainer schedule",
          starts_at: "2027-03-01T10:00:00",
          ends_at: "2027-03-01T11:00:00",
        },
      });
      assert.equal(trainerOverlapAllowed.response.status, 201);

      const sharedRoomUpdate = await update("lessons", foreignLesson.id, {
        room_id: auditRoom.id,
      });
      assert.equal(sharedRoomUpdate.location, "Shared audit room");
      const roomScheduleConflict = await api("/api/lessons", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          session_type: "practice",
          trainer_id: String(setupTrainerId),
          room_id: auditRoom.id,
          title: "Overlapping room schedule",
          starts_at: "2027-03-01T10:00:00",
          ends_at: "2027-03-01T11:00:00",
        },
      });
      assert.equal(roomScheduleConflict.response.status, 409);
      assert.equal(roomScheduleConflict.data.error.code, "ROOM_SCHEDULE_CONFLICT");

      const classScheduleUpdateConflict = await api(
        `/api/lessons/${futureLesson.id}`,
        {
          method: "PATCH",
          cookie,
          csrfToken,
          body: {
            starts_at: "2026-01-02T10:00:00",
            ends_at: "2026-01-02T11:00:00",
            room_id: auditRoom.id,
          },
        },
      );
      assert.equal(classScheduleUpdateConflict.response.status, 200);
      assert.equal((await read("lessons", futureLesson.id)).starts_at, "2026-01-02 10:00:00");

      const trainerOverlapUpdateAllowed = await api(
        `/api/lessons/${futureLesson.id}`,
        {
          method: "PATCH",
          cookie,
          csrfToken,
          body: {
            trainer_id: String(trainer.id),
            starts_at: "2027-03-01T10:00:00",
            ends_at: "2027-03-01T11:00:00",
            room_id: testRoom.id,
          },
        },
      );
      assert.equal(trainerOverlapUpdateAllowed.response.status, 200);
      assert.equal((await read("lessons", futureLesson.id)).trainer_id, trainer.id);

      const roomScheduleUpdateConflict = await api(
        `/api/lessons/${futureLesson.id}`,
        {
          method: "PATCH",
          cookie,
          csrfToken,
          body: {
            starts_at: "2027-03-01T10:00:00",
            ends_at: "2027-03-01T11:00:00",
            room_id: auditRoom.id,
          },
        },
      );
      assert.equal(roomScheduleUpdateConflict.response.status, 409);
      assert.equal(roomScheduleUpdateConflict.data.error.code, "ROOM_SCHEDULE_CONFLICT");
      assert.equal((await read("lessons", futureLesson.id)).location, futureLesson.location ?? null);

      const createAs = async (path, body, auth) => {
        const result = await api(`/api/${path}`, {
          method: "POST",
          cookie: auth.cookie,
          csrfToken: auth.csrfToken,
          body,
        });
        assert.equal(result.response.status, 201, `${path} create as trainer: ${JSON.stringify(result.data)}`);
        return result.data;
      };
      const createAssessment = async (data) => {
        const result = await api("/api/assessments", {
          method: "POST",
          cookie,
          csrfToken,
          body: data,
        });
        assert.equal(
          result.response.status,
          201,
          `assessment create: ${JSON.stringify(result.data)}`,
        );
        return result.data;
      };
      const updateAs = async (path, id, body, auth) => {
        const result = await api(`/api/${path}/${id}`, {
          method: "PATCH",
          cookie: auth.cookie,
          csrfToken: auth.csrfToken,
          body,
        });
        assert.equal(result.response.status, 200, `${path} update as trainer`);
        return result.data;
      };
      const genericAttendanceCreate = await api("/api/attendance", {
        method: "POST",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
        body: {
          class_id: classRecord.id,
          lesson_id: lesson.id,
          enrollment_id: enrollment.id,
          status: "present",
        },
      });
      assert.equal(genericAttendanceCreate.response.status, 403);
      const initialAttendanceSheet = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(initialAttendanceSheet.response.status, 200);
      assert.equal(initialAttendanceSheet.data.lesson.can_edit, true);
      const attendanceSave = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "present",
              expected_updated_at: null,
            }],
          },
        },
      );
      assert.equal(attendanceSave.response.status, 200);
      assert.equal(attendanceSave.data.corrected, 0);
      const [[attendanceRecord]] = await pool.execute(
        "SELECT id, status, updated_at FROM attendance WHERE lesson_id = ? AND enrollment_id = ?",
        [lesson.id, enrollment.id],
      );
      const attendanceId = String(attendanceRecord.id);
      const attendance = { id: attendanceId };
      const malformedAttendanceSheet = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "present",
            }],
          },
        },
      );
      assert.equal(malformedAttendanceSheet.response.status, 400);
      assert.equal(malformedAttendanceSheet.data.error.code, "VALIDATION_ERROR");
      const attendanceMove = await api(`/api/attendance/${attendanceId}`, {
        method: "PATCH",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
        body: {
          class_id: foreignClass.id,
          lesson_id: foreignLesson.id,
          enrollment_id: foreignEnrollment.id,
          status: "absent",
        },
      });
      assert.equal(attendanceMove.response.status, 403);
      const genericAttendanceDelete = await api(`/api/attendance/${attendanceId}`, {
        method: "DELETE",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
      });
      assert.equal(genericAttendanceDelete.response.status, 403);
      const [attendanceAfterGenericDelete] = await pool.execute(
        "SELECT id, status FROM attendance WHERE id = ?",
        [attendanceId],
      );
      assert.equal(attendanceAfterGenericDelete.length, 1);
      assert.equal(attendanceAfterGenericDelete[0].status, "present");
      const [foreignAttendanceRecord] = await pool.execute(
        `INSERT INTO attendance (class_id, lesson_id, enrollment_id, status)
         VALUES (?, ?, ?, 'present')`,
        [foreignClass.id, foreignLesson.id, foreignEnrollment.id],
      );
      const attendanceRepository = createResourceRepository(
        pool,
        attendanceDefinition,
      );
      await assert.rejects(
        attendanceRepository.update(
          { id: String(foreignAttendanceRecord.insertId) },
          {
            class_id: classRecord.id,
            lesson_id: lesson.id,
            enrollment_id: enrollment.id,
            status: "absent",
          },
          {
            role: "trainer",
            trainerId: String(setupTrainerId),
          },
        ),
        (error) => error.status === 403,
      );
      const [foreignAttendanceState] = await pool.execute(
        "SELECT class_id FROM attendance WHERE id = ?",
        [foreignAttendanceRecord.insertId],
      );
      assert.equal(
        String(foreignAttendanceState[0].class_id),
        String(foreignClass.id),
      );
      await pool.execute("DELETE FROM attendance WHERE id = ?", [
        foreignAttendanceRecord.insertId,
      ]);
      assert.equal(
        (await api(`/api/attendance/${attendanceId}`, { cookie: trainerAuth.cookie }))
          .data.id,
        attendanceId,
      );
      const otherTrainerAttendance = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        { cookie: otherTrainerAuth.cookie },
      );
      assert.equal(otherTrainerAttendance.response.status, 403);
      const missingJustification = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "late",
              expected_updated_at: attendanceRecord.updated_at,
            }],
          },
        },
      );
      assert.equal(missingJustification.response.status, 400);
      assert.equal(missingJustification.data.error.code, "VALIDATION_ERROR");
      const unchangedAttendance = await pool.execute(
        "SELECT status FROM attendance WHERE id = ?",
        [attendanceId],
      );
      assert.equal(unchangedAttendance[0][0].status, "present");
      const trainerCorrection = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "late",
              expected_updated_at: attendanceRecord.updated_at,
            }],
            reason: "Registo corrigido após confirmação da presença.",
          },
        },
      );
      assert.equal(trainerCorrection.response.status, 200);
      assert.equal(trainerCorrection.data.corrected, 1);
      const [savedAttendanceCorrection] = await pool.execute(
        `SELECT ac.previous_status, ac.new_status, ac.reason, u.email AS changed_by
         FROM attendance_corrections ac
         JOIN users u ON u.id = ac.changed_by
         WHERE ac.attendance_id = ?`,
        [attendanceId],
      );
      assert.equal(savedAttendanceCorrection[0].previous_status, "present");
      assert.equal(savedAttendanceCorrection[0].new_status, "late");
      assert.equal(savedAttendanceCorrection[0].reason, "Registo corrigido após confirmação da presença.");
      assert.equal(savedAttendanceCorrection[0].changed_by, trainerEmail);
      const [[historyEntry]] = await pool.execute(
        "SELECT id FROM attendance_corrections WHERE attendance_id = ?",
        [attendanceId],
      );
      await assert.rejects(
        pool.execute(
          "UPDATE attendance_corrections SET reason = 'Edited history' WHERE id = ?",
          [historyEntry.id],
        ),
        (error) => error.sqlState === "45000",
      );
      await assert.rejects(
        pool.execute("DELETE FROM attendance_corrections WHERE id = ?", [historyEntry.id]),
        (error) => error.sqlState === "45000",
      );
      const staleAttendanceSave = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "absent",
              expected_updated_at: attendanceRecord.updated_at,
            }],
            reason: "Tentativa com pauta desatualizada.",
          },
        },
      );
      assert.equal(staleAttendanceSave.response.status, 409);
      assert.equal(staleAttendanceSave.data.error.code, "ATTENDANCE_CONFLICT");
      const futureAttendanceSheet = await api(
        `/api/academic/sessions/${futureLesson.id}/attendance`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(futureAttendanceSheet.response.status, 200);
      assert.equal(futureAttendanceSheet.data.lesson.can_edit, false);
      const futureAttendanceSave = await api(
        `/api/academic/sessions/${futureLesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "present",
              expected_updated_at: null,
            }],
          },
        },
      );
      assert.equal(futureAttendanceSave.response.status, 409);
      assert.equal(futureAttendanceSave.data.error.code, "SESSION_NOT_FINISHED");
      const activeAssessmentTypes = await api("/api/academic/assessment-types", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(activeAssessmentTypes.response.status, 200);
      if (activeAssessmentTypes.data.data.length === 0) {
        const createdType = await api("/api/academic/assessment-types", {
          method: "POST",
          cookie,
          csrfToken,
          body: { name: "Integration test assessment type" },
        });
        assert.equal(createdType.response.status, 201);
        const refreshedTypes = await api("/api/academic/assessment-types", {
          cookie: trainerAuth.cookie,
        });
        assert.equal(refreshedTypes.response.status, 200);
        activeAssessmentTypes.data.data = refreshedTypes.data.data;
      }
      const assessmentTypeId = activeAssessmentTypes.data.data[0].id;
      const configuredSettings = await api("/api/academic/settings", { cookie });
      assert.equal(configuredSettings.response.status, 200);
      assert.equal(Number(configuredSettings.data.default_assessment_max_score), 20);
      const foreignCourse = await create("courses", {
        name: "Different course for module isolation",
        modules: [curriculumModule("Foreign module")],
      });
      const foreignCourseModules = await api(
        `/api/courses/${foreignCourse.id}/curriculum`,
        { cookie },
      );
      const wrongModuleAssessment = await api("/api/assessments", {
        method: "POST",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(foreignCourseModules.data.data[0].id),
          assessment_type_id: String(assessmentTypeId),
          title: "Wrong course module",
          max_score: "20.00",
          due_at: "2027-03-01T09:00:00",
        },
      });
      assert.equal(wrongModuleAssessment.response.status, 403);
      const overScaleAssessment = await api("/api/assessments", {
        method: "POST",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          assessment_type_id: String(assessmentTypeId),
          title: "Over scale assessment",
          max_score: "21.00",
          due_at: "2027-03-01T09:00:00",
        },
      });
      assert.equal(overScaleAssessment.response.status, 403);
      assert.equal(overScaleAssessment.data.error.code, "FORBIDDEN");
      const adminAssessmentCreate = await api("/api/assessments", {
        method: "POST",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          assessment_type_id: String(assessmentTypeId),
          title: "Admin cannot define an assessment",
          max_score: "20.00",
          due_at: "2027-03-01T09:00:00",
        },
      });
      assert.equal(adminAssessmentCreate.response.status, 403);
      assert.equal(adminAssessmentCreate.data.error.code, "FORBIDDEN");
      const invalidAssessment = await api("/api/assessments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          assessment_type_id: String(assessmentTypeId),
          title: "Invalid assessment definition",
          max_score: "21.00",
          due_at: "2027-03-01T09:00:00",
        },
      });
      assert.equal(invalidAssessment.response.status, 400);
      assert.equal(invalidAssessment.data.error.code, "VALIDATION_ERROR");
      const invalidAssessmentCount = await pool.execute(
        "SELECT COUNT(*) AS total FROM assessments WHERE title = ?",
        ["Invalid assessment definition"],
      );
      assert.equal(Number(invalidAssessmentCount[0][0].total), 0);
      const mismatchedModuleAssessment = await api("/api/assessments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(foreignCourseModules.data.data[0].id),
          assessment_type_id: String(assessmentTypeId),
          title: "Mismatched class module",
          max_score: "20.00",
          due_at: "2027-03-01T09:00:00",
        },
      });
      assert.equal(mismatchedModuleAssessment.response.status, 400);
      assert.equal(mismatchedModuleAssessment.data.error.code, "VALIDATION_ERROR");
      const operatorDefinitionCreate = await api("/api/assessments", {
        method: "POST", cookie, csrfToken,
        body: {
          class_id: classRecord.id,
          module_id: String(courseCurriculum.data.data[0].id),
          assessment_type_id: String(assessmentTypeId),
          title: "Operator definition write policy",
          max_score: "20.00",
          due_at: "2027-03-01T09:00:00",
        },
      });
      assert.equal(operatorDefinitionCreate.response.status, 201);
      const assessment = operatorDefinitionCreate.data;
      const operatorDefinitionUpdate = await api(
        `/api/assessments/${assessment.id}`,
        {
          method: "PATCH",
          cookie,
          csrfToken,
          body: { title: "Updated assessment" },
        },
      );
      assert.equal(operatorDefinitionUpdate.response.status, 200);
      const assessmentList = await api("/api/assessments?limit=100", { cookie });
      assert.equal(assessmentList.response.status, 200);
      assert.ok(
        assessmentList.data.data.some(
          (item) =>
            String(item.id) === String(assessment.id) &&
            item.title === "Updated assessment",
        ),
      );
      const [storedAssessment] = await pool.execute(
        "SELECT title FROM assessments WHERE id = ?",
        [assessment.id],
      );
      assert.equal(storedAssessment[0].title, "Updated assessment");
      const trainerDefinitionUpdate = await api("/api/assessments/1", {
        method: "PATCH", cookie: trainerAuth.cookie, csrfToken: trainerAuth.csrfToken,
        body: { title: "Unauthorized definition update" },
      });
      assert.equal(trainerDefinitionUpdate.response.status, 403);
      assert.equal(trainerDefinitionUpdate.data.error.code, "FORBIDDEN");
      assert.equal(
        (await api(`/api/assessments/${assessment.id}`, { cookie: trainerAuth.cookie }))
          .data.id,
        assessment.id,
      );
      const result = await createAs("results", {
        class_id: classRecord.id,
        assessment_id: assessment.id,
        enrollment_id: enrollment.id,
        score: "18.50",
      }, trainerAuth);
      const assessmentDeleteWithResult = await api(
        `/api/assessments/${assessment.id}`,
        {
          method: "DELETE",
          cookie,
          csrfToken,
        },
      );
      assert.equal(assessmentDeleteWithResult.response.status, 409);
      assert.equal(
        assessmentDeleteWithResult.data.error.code,
        "DELETE_RESTRICTED",
      );
      assert.equal(
        (await api(`/api/assessments/${assessment.id}`, { cookie })).data.id,
        assessment.id,
      );
      const initialResultList = await api("/api/results?limit=100", {
        cookie,
      });
      assert.equal(initialResultList.response.status, 200);
      const listedResult = initialResultList.data.data.find(
        (row) => String(row.id) === String(result.id),
      );
      assert.ok(listedResult);
      assert.equal(listedResult.assessment_title, "Updated assessment");
      assert.match(listedResult.enrollment_label, /^Updated Student · HTTP integration class · /);
      assert.equal(listedResult.course_name, "Updated HTTP course");
      assert.equal(listedResult.class_name, classRecord.name);
      assert.equal(listedResult.score, "18.50");
      assert.equal(listedResult.status, "draft");
      assert.ok(listedResult.recorded_at);
      const [expectedResultRelations] = await pool.execute(
        `SELECT a.title AS assessment_title,
                CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
                c.name AS class_name, co.name AS course_name
         FROM results r
         JOIN assessments a ON a.id = r.assessment_id AND a.class_id = r.class_id
         JOIN enrollments e ON e.id = r.enrollment_id AND e.class_id = r.class_id
         JOIN students s ON s.id = e.student_id
         JOIN classes c ON c.id = r.class_id
         JOIN courses co ON co.id = c.course_id
         WHERE r.id = ?`,
        [result.id],
      );
      assert.equal(listedResult.assessment_title, expectedResultRelations[0].assessment_title);
      assert.ok(listedResult.enrollment_label.startsWith(expectedResultRelations[0].student_name));
      assert.equal(listedResult.class_name, expectedResultRelations[0].class_name);
      assert.equal(listedResult.course_name, expectedResultRelations[0].course_name);
      const secondCourseClass = await create("classes", {
        course_id: foreignCourse.id,
        name: "Second course result class",
        starts_on: classStartDate,
        ends_on: classEndDate,
        capacity: 2,
        status: "active",
      });
      const secondCourseAssignment = await api("/api/trainer-assignments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: secondCourseClass.id,
          trainer_id: otherTrainer.id,
          assigned_at: "2026-01-01T09:00:00",
        },
      });
      assert.equal(secondCourseAssignment.response.status, 201);
      const secondCourseEnrollment = await create("enrollments", {
        class_id: secondCourseClass.id,
        student_id: student.id,
      });
      const secondCourseAssessment = await createAssessment({
        class_id: secondCourseClass.id,
        module_id: String(foreignCourseModules.data.data[0].id),
        assessment_type_id: String(assessmentTypeId),
        title: "Second course assessment",
        max_score: "20.00",
        due_at: "2027-03-03T09:00:00",
      });
      const secondCourseResult = await createAs("results", {
        class_id: secondCourseClass.id,
        assessment_id: secondCourseAssessment.id,
        enrollment_id: secondCourseEnrollment.id,
        score: "16.00",
      }, otherTrainerAuth);
      const trainerResultList = await api("/api/results?limit=100", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(trainerResultList.response.status, 200);
      assert.ok(
        trainerResultList.data.data.some(
          (row) => String(row.id) === String(result.id),
        ),
        `Assigned trainer results must include ${result.id}; received ${JSON.stringify(trainerResultList.data.data.map(({ id, class_id }) => ({ id, class_id })))}`,
      );
      assert.ok(
        !trainerResultList.data.data.some(
          (row) => String(row.id) === String(secondCourseResult.id),
        ),
      );
      const otherTrainerResultList = await api("/api/results?limit=100", {
        cookie: otherTrainerAuth.cookie,
      });
      assert.equal(otherTrainerResultList.response.status, 200);
      assert.ok(
        otherTrainerResultList.data.data.some(
          (row) =>
            String(row.id) === String(secondCourseResult.id) &&
            row.assessment_title === secondCourseAssessment.title &&
            row.course_name === foreignCourse.name &&
            row.class_name === secondCourseClass.name,
        ),
      );
      assert.ok(
        !otherTrainerResultList.data.data.some(
          (row) => String(row.id) === String(result.id),
        ),
      );
      const orphanStudent = await create("students", {
        first_name: "Orphan",
        last_name: "Fixture",
      });
      const orphanEnrollment = await create("enrollments", {
        class_id: classRecord.id,
        student_id: orphanStudent.id,
      });
      const orphanAssessment = await createAssessment({
        class_id: classRecord.id,
        module_id: String(courseCurriculum.data.data[0].id),
        assessment_type_id: String(assessmentTypeId),
        title: "Orphan relation fixture",
        max_score: "20.00",
        due_at: "2027-03-04T09:00:00",
      });
      const orphanResult = await createAs("results", {
        class_id: classRecord.id,
        assessment_id: orphanAssessment.id,
        enrollment_id: orphanEnrollment.id,
        score: "9.50",
      }, trainerAuth);
      const orphanConnection = await pool.getConnection();
      try {
        await orphanConnection.query("SET FOREIGN_KEY_CHECKS = 0");
        await orphanConnection.execute(
          "DELETE FROM assessments WHERE id = ?",
          [orphanAssessment.id],
        );
        await orphanConnection.execute(
          "DELETE FROM enrollments WHERE id = ?",
          [orphanEnrollment.id],
        );
      } finally {
        await orphanConnection.query("SET FOREIGN_KEY_CHECKS = 1");
        orphanConnection.release();
      }
      try {
        const orphanList = await api("/api/results?limit=100", { cookie });
        assert.equal(orphanList.response.status, 200);
        const orphanRow = orphanList.data.data.find(
          (row) => String(row.id) === String(orphanResult.id),
        );
        assert.ok(orphanRow);
        assert.equal(orphanRow.assessment_title, null);
        assert.equal(orphanRow.enrollment_label, null);
        assert.equal(orphanRow.course_name, "Updated HTTP course");
        assert.equal(orphanRow.class_name, classRecord.name);
        assert.equal(orphanRow.status, "draft");
        assert.ok(orphanRow.recorded_at);
      } finally {
        await pool.execute("DELETE FROM results WHERE id = ?", [orphanResult.id]);
        await pool.execute(
          "DELETE FROM student_academic_records WHERE source_student_id = ?",
          [orphanStudent.id],
        );
        await pool.execute("DELETE FROM students WHERE id = ?", [orphanStudent.id]);
      }
      assert.equal(
        (await api(`/api/results/${result.id}`, { cookie: trainerAuth.cookie })).data.id,
        result.id,
      );
      await updateAs("results", result.id, { score: "18.25" }, trainerAuth);
      const refreshedResults = await api("/api/results?limit=100", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(refreshedResults.response.status, 200);
      const refreshedResult = refreshedResults.data.data.find(
        (row) => String(row.id) === String(result.id),
      );
      assert.ok(refreshedResult);
      assert.equal(
        refreshedResult.score,
        "18.25",
      );
      assert.equal(
        (
          await updateAs("results", result.id, { score: "0" }, trainerAuth)
        ).score,
        "0.00",
      );
      const assessmentTwo = await createAssessment({
        class_id: classRecord.id,
        module_id: String(courseCurriculum.data.data[1].id),
        assessment_type_id: String(assessmentTypeId),
        title: "Second module assessment",
        max_score: "20.00",
        due_at: "2027-03-02T09:00:00",
      });
      const incompleteConclusion = await api(
        `/api/academic/conclusion/${enrollment.id}`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(incompleteConclusion.response.status, 200);
      assert.equal(incompleteConclusion.data.eligible, false);
      const operatorAuth = {
        cookie,
        csrfToken,
      };
      const attendanceOperatorEmail = "integration-crud-operator@example.invalid";
      const attendanceOperatorPassword = "integration-crud-operator-password";
      const attendanceOperatorHash = await bcrypt.hash(
        attendanceOperatorPassword,
        4,
      );
      const [[existingAttendanceOperator]] = await pool.execute(
        "SELECT id FROM users WHERE email = ? AND role = 'institution_staff' LIMIT 1",
        [attendanceOperatorEmail],
      );
      if (existingAttendanceOperator) {
        await pool.execute(
          "UPDATE users SET password_hash = ?, is_active = 1 WHERE id = ?",
          [attendanceOperatorHash, existingAttendanceOperator.id],
        );
      } else {
        const attendanceOperator = await api("/api/users", {
          method: "POST",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
          body: {
            email: attendanceOperatorEmail,
            password: attendanceOperatorPassword,
            role: "institution_staff",
            is_active: true,
          },
        });
        assert.equal(attendanceOperator.response.status, 201);
      }
      const attendanceOperatorCsrf = await getCsrf();
      const attendanceOperatorLogin = await login(
        attendanceOperatorEmail,
        attendanceOperatorPassword,
        attendanceOperatorCsrf.cookie,
        attendanceOperatorCsrf.csrfToken,
      );
      assert.equal(attendanceOperatorLogin.response.status, 200);
      const attendanceOperatorAuth = {
        cookie: attendanceOperatorLogin.cookie,
        csrfToken: attendanceOperatorLogin.data.csrfToken,
      };
      const readOnlyStaffLogin = { ...operatorAuth, data: { csrfToken } };
      const adminSettings = await api("/api/academic/settings", { cookie });
      assert.equal(adminSettings.response.status, 200);
      assert.equal(Number(adminSettings.data.passing_score), 12);
      assert.equal(Number(adminSettings.data.default_assessment_max_score), 20);
      const settingsDenied = await api("/api/academic/settings", {
        method: "PATCH",
        cookie: operatorAuth.cookie,
        csrfToken: operatorAuth.csrfToken,
        body: { passingScore: 11, maximumScore: 20 },
      });
      assert.equal(settingsDenied.response.status, 403);
      const adminSettingsUpdate = await api("/api/academic/settings", {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
        body: { passingScore: 12, maximumScore: 20 },
      });
      assert.equal(adminSettingsUpdate.response.status, 200);

      const incompleteGradebook = await api(
        `/api/academic/assessments/${assessment.id}/gradebook`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(incompleteGradebook.response.status, 200);
      assert.equal(incompleteGradebook.data.students.length, 1);
      const emptyGradebookSubmit = await api(
        `/api/academic/assessments/${assessment.id}/submit`,
        {
          method: "POST",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: { entries: [] },
        },
      );
      assert.equal(emptyGradebookSubmit.response.status, 400);
      const trainerCannotClose = await api(`/api/academic/sessions/${lesson.id}/close`, {
        method: "PATCH",
        cookie: trainerAuth.cookie,
        csrfToken: trainerAuth.csrfToken,
      });
      assert.equal(trainerCannotClose.response.status, 403);
      const adminCannotClose = await api(`/api/academic/sessions/${lesson.id}/close`, {
        method: "PATCH",
        cookie: savedAdminAuth.cookie,
        csrfToken: savedAdminAuth.csrfToken,
      });
      assert.equal(adminCannotClose.response.status, 403);

      const secondAttendanceSave = await api(
        `/api/academic/sessions/${secondModuleLesson.id}/attendance`,
        {
          method: "PUT",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "present",
              expected_updated_at: null,
            }],
          },
        },
      );
      assert.equal(secondAttendanceSave.response.status, 200);
      assert.equal(secondAttendanceSave.data.saved, 1);
      const attendanceSheet = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(attendanceSheet.response.status, 200);
      assert.equal(attendanceSheet.data.students[0].status, "late");
      const operatorSheetBeforeCorrection = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        { cookie: attendanceOperatorAuth.cookie },
      );
      assert.equal(operatorSheetBeforeCorrection.data.lesson.can_edit, true);
      const attendanceBeforeClose = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: attendanceOperatorAuth.cookie,
          csrfToken: attendanceOperatorAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "present",
              expected_updated_at: operatorSheetBeforeCorrection.data.students[0].updated_at,
            }],
            reason: "Correção validada pelo operador.",
          },
        },
      );
      assert.equal(attendanceBeforeClose.response.status, 200);
      assert.equal(attendanceBeforeClose.data.corrected, 1);
      const operatorHistory = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        { cookie: attendanceOperatorAuth.cookie },
      );
      assert.equal(operatorHistory.response.status, 200);
      assert.equal(operatorHistory.data.history.length, 2);
      assert.equal(operatorHistory.data.history[0].changed_by, attendanceOperatorEmail);
      assert.equal(operatorHistory.data.history[0].reason, "Correção validada pelo operador.");
      const adminAttendanceCorrection = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: savedAdminAuth.cookie,
          csrfToken: savedAdminAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "absent",
              expected_updated_at: operatorHistory.data.students[0].updated_at,
            }],
            reason: "Tentativa não autorizada pelo administrador.",
          },
        },
      );
      assert.equal(adminAttendanceCorrection.response.status, 403);

      const gradebookSubmit = await api(
        `/api/academic/assessments/${assessment.id}/submit`,
        {
          method: "POST",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{ enrollment_id: enrollment.id, score: 18.25 }],
          },
        },
      );
      assert.equal(gradebookSubmit.response.status, 200);
      assert.equal(gradebookSubmit.data.submitted, 1);
      const submittedAssessmentEdit = await api(
        `/api/assessments/${assessment.id}`,
        {
          method: "PATCH",
          cookie,
          csrfToken,
          body: { max_score: "19.00" },
        },
      );
      assert.equal(submittedAssessmentEdit.response.status, 409);
      assert.equal(submittedAssessmentEdit.data.error.code, "ASSESSMENT_LOCKED");
      const [lockedAssessment] = await pool.execute(
        "SELECT max_score FROM assessments WHERE id = ?",
        [assessment.id],
      );
      assert.equal(Number(lockedAssessment[0].max_score), 20);
      const secondGradebookSubmit = await api(
        `/api/academic/assessments/${assessmentTwo.id}/submit`,
        {
          method: "POST",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: {
            entries: [{ enrollment_id: enrollment.id, score: 14 }],
          },
        },
      );
      assert.equal(secondGradebookSubmit.response.status, 200);
      const trainerCannotPublish = await api(
        `/api/academic/assessments/${assessment.id}/publish`,
        {
          method: "POST",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
        },
      );
      assert.equal(trainerCannotPublish.response.status, 403);
      const adminCannotPublish = await api(
        `/api/academic/assessments/${assessment.id}/publish`,
        {
          method: "POST",
          cookie: savedAdminAuth.cookie,
          csrfToken: savedAdminAuth.csrfToken,
        },
      );
      assert.equal(adminCannotPublish.response.status, 403);
      const operatorCannotEditResult = await api(`/api/results/${result.id}`, {
        method: "PATCH",
        cookie: operatorAuth.cookie,
        csrfToken: operatorAuth.csrfToken,
        body: { score: 19 },
      });
      assert.equal(operatorCannotEditResult.response.status, 403);
      const published = await api(
        `/api/academic/assessments/${assessment.id}/publish`,
        {
          method: "POST",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
        },
      );
      assert.equal(published.response.status, 200);
      const publishedSecond = await api(
        `/api/academic/assessments/${assessmentTwo.id}/publish`,
        {
          method: "POST",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
        },
      );
      assert.equal(publishedSecond.response.status, 200);

      const correctionRequest = await api(
        `/api/academic/results/${result.id}/correction-request`,
        {
          method: "POST",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
          body: { reason: "A nota foi lançada incorretamente." },
        },
      );
      assert.equal(correctionRequest.response.status, 201);
      const pendingCorrections = await api("/api/academic/corrections", {
        cookie: operatorAuth.cookie,
      });
      assert.equal(pendingCorrections.response.status, 200);
      const pendingCorrection = pendingCorrections.data.data.find(
        (item) => item.result_id === result.id,
      );
      assert.ok(pendingCorrection);
      const correctionResolution = await api(
        `/api/academic/corrections/${pendingCorrection.id}/resolve`,
        {
          method: "POST",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
          body: { approved: true, new_score: 17.5 },
        },
      );
      assert.equal(correctionResolution.response.status, 200);
      const correctionHistory = await pool.execute(
        "SELECT old_score, new_score, status FROM result_corrections WHERE id = ?",
        [pendingCorrection.id],
      );
      assert.equal(correctionHistory[0][0].status, "approved");
      assert.equal(Number(correctionHistory[0][0].old_score), 18.25);
      assert.equal(Number(correctionHistory[0][0].new_score), 17.5);
      const republished = await api(
        `/api/academic/assessments/${assessment.id}/publish`,
        {
          method: "POST",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
        },
      );
      assert.equal(republished.response.status, 200);

      for (const session of [lesson, secondModuleLesson]) {
        const closed = await api(`/api/academic/sessions/${session.id}/close`, {
          method: "PATCH",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
        });
        assert.equal(closed.response.status, 200);
      }
      const afterCloseAttendance = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        {
          method: "PUT",
          cookie: attendanceOperatorAuth.cookie,
          csrfToken: attendanceOperatorAuth.csrfToken,
          body: {
            entries: [{
              enrollment_id: enrollment.id,
              status: "absent",
              expected_updated_at: operatorHistory.data.students[0].updated_at,
            }],
            reason: "Tentativa de alteração após o encerramento.",
          },
        },
      );
      assert.equal(afterCloseAttendance.response.status, 409);
      const afterCloseSheet = await api(
        `/api/academic/sessions/${lesson.id}/attendance`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(afterCloseSheet.data.lesson.can_edit, false);
      const attendanceSummary = await api(
        `/api/academic/attendance-summary?class_id=${classRecord.id}&enrollment_id=${enrollment.id}`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(attendanceSummary.response.status, 200);
      assert.equal(attendanceSummary.data.sessions, 2);
      assert.equal(attendanceSummary.data.attended, 2);
      assert.equal(attendanceSummary.data.percentage, 100);
      const periodSummary = await api(
        `/api/academic/attendance-summary?class_id=${classRecord.id}&enrollment_id=${enrollment.id}&from=2026-01-03&to=2026-01-03`,
        { cookie: trainerAuth.cookie },
      );
      assert.equal(periodSummary.response.status, 200);
      assert.equal(periodSummary.data.sessions, 1);

      const completeConclusion = await api(
        `/api/academic/conclusion/${enrollment.id}`,
        { cookie: operatorAuth.cookie },
      );
      assert.equal(completeConclusion.response.status, 200);
      assert.equal(completeConclusion.data.eligible, true);
      assert.ok(completeConclusion.data.modules.every((module) => module.complete));
      const conclusion = await api(
        `/api/academic/conclusion/${enrollment.id}`,
        {
          method: "POST",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
        },
      );
      assert.equal(conclusion.response.status, 200);
      assert.equal(conclusion.data.status, "concluded");
      const storedConclusion = await pool.execute(
        "SELECT status FROM course_conclusions WHERE enrollment_id = ?",
        [enrollment.id],
      );
      assert.equal(storedConclusion[0][0].status, "concluded");

      const operatorNotifications = await api("/api/academic/notifications", {
        cookie: operatorAuth.cookie,
      });
      assert.equal(operatorNotifications.response.status, 200);
      assert.ok(operatorNotifications.data.unread > 0);
      const operatorNotice = operatorNotifications.data.data.find(
        (notice) => notice.type === "gradebook_submitted",
      );
      assert.ok(operatorNotice);
      const crossUserNotice = await api(
        `/api/academic/notifications/${operatorNotice.id}/read`,
        {
          method: "PATCH",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
        },
      );
      assert.equal(crossUserNotice.response.status, 404);
      const otherTrainerNotice = await api(
        `/api/academic/notifications/${operatorNotice.id}/read`,
        {
          method: "PATCH",
          cookie: otherTrainerAuth.cookie,
          csrfToken: otherTrainerAuth.csrfToken,
        },
      );
      assert.equal(otherTrainerNotice.response.status, 404);
      const markRead = await api(
        `/api/academic/notifications/${operatorNotice.id}/read`,
        {
          method: "PATCH",
          cookie: operatorAuth.cookie,
          csrfToken: operatorAuth.csrfToken,
        },
      );
      assert.equal(markRead.response.status, 204);
      const afterMarkRead = await api("/api/academic/notifications", {
        cookie: operatorAuth.cookie,
      });
      assert.equal(afterMarkRead.data.unread, operatorNotifications.data.unread - 1);

      const persistedAttendance = await pool.execute(
        `SELECT status FROM attendance WHERE lesson_id IN (?, ?)
         AND enrollment_id = ? ORDER BY lesson_id`,
        [lesson.id, secondModuleLesson.id, enrollment.id],
      );
      assert.deepEqual(persistedAttendance[0].map((row) => row.status), ["present", "present"]);
      const trainerNotifications = await api("/api/academic/notifications", {
        cookie: trainerAuth.cookie,
      });
      assert.ok(trainerNotifications.data.data.some((notice) => notice.type === "session_closed"));

      for (const [path, record] of [
        ["attendance", attendance],
        ["assessments", assessment],
        ["results", result],
      ]) {
        const staffGlobalList = await api(`/api/${path}`, {
          cookie: readOnlyStaffLogin.cookie,
        });
        assert.equal(staffGlobalList.response.status, 200);
        assert.ok(
          staffGlobalList.data.data.some((item) => item.id === record.id),
        );
      }
      const staffGlobalClasses = await api("/api/dashboard/classes", {
        cookie: readOnlyStaffLogin.cookie,
      });
      assert.ok(
        staffGlobalClasses.data.data.some((entry) => entry.id === foreignClass.id),
      );
      const staffUserManagement = await api("/api/users", {
        cookie: readOnlyStaffLogin.cookie,
      });
      assert.equal(staffUserManagement.response.status, 403);

      for (const [path, id] of [
        ["attendance", attendance.id],
        ["assessments", assessment.id],
        ["results", result.id],
      ]) {
        const trainerDelete = await api(`/api/${path}/${id}`, {
          method: "DELETE",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
        });
        assert.equal(trainerDelete.response.status, 403);
        const adminDelete = await api(`/api/${path}/${id}`, {
          method: "DELETE",
          cookie: savedAdminAuth.cookie,
          csrfToken: savedAdminAuth.csrfToken,
        });
        assert.equal(adminDelete.response.status, 403);
      }

      const list = await api(`/api/courses?search=Updated&limit=5`, { cookie });
      assert.equal(list.response.status, 200);
      assert.ok(list.data.pagination.total >= 1);
      const courseValidation = await api("/api/courses", {
        method: "POST",
        cookie,
        csrfToken,
        body: { name: "" },
      });
      assert.equal(courseValidation.response.status, 400);
      assert.ok(
        courseValidation.data.error.details.some((issue) => issue.path === "name"),
      );

      const dashboard = await api("/api/dashboard/summary", { cookie });
      assert.equal(dashboard.response.status, 200);
      assert.ok(dashboard.data.courses >= 1);
      const distributions = await api("/api/dashboard/classes", { cookie });
      assert.equal(distributions.response.status, 200);
      const trainerDashboard = await api("/api/dashboard/classes", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(trainerDashboard.response.status, 200);
      assert.ok(
        trainerDashboard.data.data.some((entry) => entry.id === classRecord.id),
      );
      assert.ok(
        !trainerDashboard.data.data.some((entry) => entry.id === foreignClass.id),
      );
      const trainerSummary = await api("/api/dashboard/summary", {
        cookie: trainerAuth.cookie,
      });
      assert.equal(trainerSummary.response.status, 200);
      assert.equal(trainerSummary.data.classes, 1);

      if (!testDatabaseIsDisposable) {
        await pool.execute(
          "DELETE FROM course_conclusions WHERE enrollment_id = ?",
          [enrollment.id],
        );
        await pool.execute(
          "DELETE FROM results WHERE assessment_id IN (?, ?)",
          [assessment.id, assessmentTwo.id],
        );
        await pool.execute(
          "DELETE FROM attendance WHERE lesson_id IN (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          [lesson.id, secondModuleLesson.id, cancelledLesson.id, futureLesson.id,
            classOverlapAllowed.data.id, trainerOverlapAllowed.data.id, generatedSessionId, concurrentCreatedId, recoveredReservationId],
        );
        await pool.execute(
          "DELETE FROM assessments WHERE id IN (?, ?)",
          [assessment.id, assessmentTwo.id],
        );
        await remove("lessons", lesson.id);
        await remove("lessons", secondModuleLesson.id);
        await remove("lessons", cancelledLesson.id);
        await remove("lessons", futureLesson.id);
        await remove("lessons", classOverlapAllowed.data.id);
        await remove("lessons", trainerOverlapAllowed.data.id);
        await remove("lessons", generatedSessionId);
        await remove("lessons", concurrentCreatedId);
        await remove("lessons", recoveredReservationId);
        await remove("enrollments", enrollment.id);
        await remove("lessons", foreignLesson.id);
        await pool.execute("DELETE FROM recurring_schedule_days WHERE schedule_id IN (?, ?, ?)", [schedule.id, afternoonSchedule.id, nightSchedule.id]);
        await pool.execute("DELETE FROM recurring_schedules WHERE id IN (?, ?, ?)", [schedule.id, afternoonSchedule.id, nightSchedule.id]);
        await pool.execute("DELETE FROM rooms WHERE id IN (?, ?, ?)", [testRoom.id, differentRoom.id, auditRoom.id]);
        await remove("enrollments", foreignEnrollment.id);
        const assignmentDelete = await api(
          `/api/trainer-assignments/${assignmentPath}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(assignmentDelete.response.status, 204);
        const trainerAssignmentDeleteAsOperator = await api(
          `/api/trainer-assignments/${classRecord.id}/${setupTrainerId}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(trainerAssignmentDeleteAsOperator.response.status, 204);
        const foreignAssignmentDelete = await api(
          `/api/trainer-assignments/${foreignClass.id}/${trainer.id}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(foreignAssignmentDelete.response.status, 204);
        const otherTrainerAssignmentDelete = await api(
          `/api/trainer-assignments/${foreignClass.id}/${otherTrainer.id}`,
          { method: "DELETE", cookie, csrfToken },
        );
        assert.equal(otherTrainerAssignmentDelete.response.status, 204);
        await api("/api/auth/logout", {
          method: "POST",
          cookie: trainerAuth.cookie,
          csrfToken: trainerAuth.csrfToken,
        });
        await api("/api/auth/logout", {
          method: "POST",
          cookie: otherTrainerAuth.cookie,
          csrfToken: otherTrainerAuth.csrfToken,
        });
        await remove("classes", foreignClass.id);
        await remove("classes", classRecord.id);
        await pool.execute("DELETE FROM users WHERE id = ?", [otherTrainerAccount.data.id]);
        await remove("students", student.id);
        await remove("trainers", otherTrainer.id);
        await remove("trainers", trainer.id);
        for (const [courseId, moduleCount] of [
          [foreignCourse.id, 1],
          [course.id, 2],
        ]) {
          const refusedCourseDelete = await api(`/api/courses/${courseId}`, {
            method: "DELETE",
            cookie,
            csrfToken,
          });
          assert.equal(refusedCourseDelete.response.status, 409);
          assert.equal(refusedCourseDelete.data.error.code, "COURSE_HAS_DEPENDENCIES");
          assert.equal(refusedCourseDelete.data.error.details[0].count, moduleCount);

          const archivedCourse = await api(`/api/courses/${courseId}`, {
            method: "PATCH",
            cookie,
            csrfToken,
            body: { is_active: false },
          });
          assert.equal(archivedCourse.response.status, 200);
          assert.equal(Number((await read("courses", courseId)).is_active), 0);

          await pool.execute("DELETE FROM course_modules WHERE course_id = ?", [courseId]);
          await remove("courses", courseId);
        }
      }
      } finally {
        if (operatorId) {
          await api("/api/auth/logout", {
            method: "POST",
            cookie,
            csrfToken,
          });
          await pool.execute("DELETE FROM notifications WHERE user_id = ?", [operatorId]);
          const [userHistory] = await pool.execute(
            `SELECT id FROM attendance_corrections WHERE changed_by = ?
             UNION ALL
             SELECT id FROM financial_audit_log WHERE actor_user_id = ?
             UNION ALL
             SELECT id FROM financial_user_permissions WHERE user_id = ?
             LIMIT 1`,
            [operatorId, operatorId, operatorId],
          );
          if (userHistory.length > 0) {
            await assert.rejects(
              pool.execute("DELETE FROM users WHERE id = ?", [operatorId]),
              (error) => error.code === "ER_ROW_IS_REFERENCED_2",
            );
          } else {
            await pool.execute("DELETE FROM users WHERE id = ?", [operatorId]);
          }
        }
        cookie = savedAdminAuth.cookie;
        csrfToken = savedAdminAuth.csrfToken;
      }
    });

    const logout = await api("/api/auth/logout", {
      method: "POST",
      cookie,
      csrfToken,
    });
    assert.equal(logout.response.status, 204);
    const afterLogout = await api("/api/auth/me", { cookie });
    assert.equal(afterLogout.response.status, 401);

    const trainerCsrf = await getCsrf();
    const trainerLogin = await login(
      trainerEmail,
      trainerPassword,
      trainerCsrf.cookie,
      trainerCsrf.csrfToken,
    );
    assert.equal(trainerLogin.response.status, 200);
    assert.equal(trainerLogin.data.user.role, "trainer");
    const deniedByRole = await api("/api/courses", {
      cookie: trainerLogin.cookie,
    });
    assert.equal(deniedByRole.response.status, 403);
    const trainerLogout = await api("/api/auth/logout", {
      method: "POST",
      cookie: trainerLogin.cookie,
      csrfToken: trainerLogin.data.csrfToken,
    });
    assert.equal(trainerLogout.response.status, 204);

    const [policyTrainerResult] = await pool.execute(
      "INSERT INTO trainers (first_name, last_name) VALUES (?, ?)",
      ["Policy", "Trainer"],
    );
    const policyAdminIds = [];
    const [existingAdminRows] = await pool.execute(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'admin'",
    );
    assert.equal(Number(existingAdminRows[0].total), 1);
    for (let index = 0; index < 8; index += 1) {
      const [result] = await pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
        [
          `policy-admin-${randomUUID()}@example.invalid`,
          await bcrypt.hash(`policy-admin-password-${index}`, 4),
        ],
      );
      policyAdminIds.push(result.insertId);
    }
    const [adminCountBeforeRace] = await pool.execute(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'admin'",
    );
    assert.equal(Number(adminCountBeforeRace[0].total), 9);
    const concurrentAdminCandidates = await Promise.all(
      [0, 1].map(async () => [
        `policy-admin-race-${randomUUID()}@example.invalid`,
        await bcrypt.hash("policy-admin-race-password", 4),
      ]),
    );
    const concurrentAdminAttempts = await Promise.allSettled(
      concurrentAdminCandidates.map(([email, passwordHash]) =>
        pool.execute(
          "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
          [email, passwordHash],
        ),
      ),
    );
    const successfulAdminAttempts = concurrentAdminAttempts.filter(
      (attempt) => attempt.status === "fulfilled",
    );
    assert.equal(successfulAdminAttempts.length, 1);
    assert.equal(
      concurrentAdminAttempts.filter((attempt) => attempt.status === "rejected")
        .length,
      1,
    );
    policyAdminIds.push(successfulAdminAttempts[0].value[0].insertId);
    const [adminCountAtLimit] = await pool.execute(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'admin'",
    );
    assert.equal(Number(adminCountAtLimit[0].total), 10);
    await assert.rejects(
      pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
        [
          `policy-admin-over-limit-${randomUUID()}@example.invalid`,
          await bcrypt.hash("policy-admin-over-limit-password", 4),
        ],
      ),
      (error) => error.sqlState === "45000",
    );
    const [existingStaffRows] = await pool.execute(
      "SELECT id FROM users WHERE role = 'institution_staff' LIMIT 1",
    );
    let policyStaffId = existingStaffRows[0]?.id;
    let ownsPolicyStaff = false;
    if (existingStaffRows.length === 0) {
      const [policyStaff] = await pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'institution_staff')",
        [
          `policy-staff-at-limit-${randomUUID()}@example.invalid`,
          await bcrypt.hash("policy-staff-at-limit-password", 4),
        ],
      );
      policyStaffId = policyStaff.insertId;
      ownsPolicyStaff = true;
    }
    await assert.rejects(
      pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'institution_staff')",
        [
          `policy-staff-over-limit-${randomUUID()}@example.invalid`,
          await bcrypt.hash("policy-staff-password", 4),
        ],
      ),
      (error) => error.sqlState === "45000",
    );
    const [staffCountAtLimit] = await pool.execute(
      "SELECT COUNT(*) AS total FROM users WHERE role = 'institution_staff'",
    );
    assert.equal(Number(staffCountAtLimit[0].total), 1);
    if (ownsPolicyStaff) {
      await pool.execute("DELETE FROM notifications WHERE user_id = ?", [policyStaffId]);
      await pool.execute("DELETE FROM users WHERE id = ?", [policyStaffId]);
    }

    const [policyTrainerAccount] = await pool.execute(
      "INSERT INTO users (email, password_hash, role, trainer_id) VALUES (?, ?, 'trainer', ?)",
      [
        `policy-trainer-${randomUUID()}@example.invalid`,
        await bcrypt.hash("policy-trainer-password", 4),
        policyTrainerResult.insertId,
      ],
    );
    await assert.rejects(
      pool.execute(
        "INSERT INTO users (email, password_hash, role, trainer_id) VALUES (?, ?, 'trainer', ?)",
        [
          `policy-trainer-duplicate-${randomUUID()}@example.invalid`,
          await bcrypt.hash("policy-trainer-duplicate-password", 4),
          policyTrainerResult.insertId,
        ],
      ),
      (error) => error.code === "ER_DUP_ENTRY",
    );
    await assert.rejects(
      pool.execute(
        "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'trainer')",
        [
          `policy-trainer-missing-link-${randomUUID()}@example.invalid`,
          await bcrypt.hash("policy-trainer-missing-link-password", 4),
        ],
      ),
      (error) => error.sqlState === "45000",
    );
    assert.ok(policyTrainerAccount.insertId);
    await t.test("removal of trainer assignment races with scoped write", async () => {
      const [raceCourse] = await pool.execute(
        "INSERT INTO courses (name) VALUES (?)",
        ["Concurrent authorization course"],
      );
      const [raceClass] = await pool.execute(
        `INSERT INTO classes
         (course_id, name, starts_on, ends_on, capacity, status)
         VALUES (?, ?, '2027-01-01', '2027-12-31', 5, 'active')`,
        [raceCourse.insertId, "Concurrent authorization class"],
      );
      await pool.execute(
        "INSERT INTO trainer_assignments (class_id, trainer_id) VALUES (?, ?)",
        [raceClass.insertId, policyTrainerResult.insertId],
      );

      const deleteConnection = await pool.getConnection();
      await deleteConnection.beginTransaction();
      await deleteConnection.execute(
        "DELETE FROM trainer_assignments WHERE class_id = ? AND trainer_id = ?",
        [raceClass.insertId, policyTrainerResult.insertId],
      );

      const assessments = createResourceRepository(pool, assessmentDefinition);
      const scopedCreate = assessments.create(
        {
          class_id: String(raceClass.insertId),
          title: "Unauthorized concurrent assessment",
          max_score: "20",
        },
        {
          role: "trainer",
          trainerId: String(policyTrainerResult.insertId),
        },
      );
      const scopedWriteRejected = assert.rejects(
        scopedCreate,
        (error) => error.status === 403,
      );
      await new Promise((resolve) => setTimeout(resolve, 50));
      await deleteConnection.commit();
      deleteConnection.release();

      await scopedWriteRejected;
      const [unauthorizedRows] = await pool.execute(
        "SELECT COUNT(*) AS total FROM assessments WHERE class_id = ? AND title = ?",
        [raceClass.insertId, "Unauthorized concurrent assessment"],
      );
      assert.equal(Number(unauthorizedRows[0].total), 0);
      await pool.execute("DELETE FROM classes WHERE id = ?", [raceClass.insertId]);
      await pool.execute("DELETE FROM courses WHERE id = ?", [raceCourse.insertId]);
    });
    for (const id of policyAdminIds) {
      await pool.execute("UPDATE users SET is_active = 0 WHERE id = ?", [id]);
    }
    await assert.rejects(
      pool.execute("UPDATE users SET is_active = 0 WHERE email = ?", [adminEmail]),
      (error) => error.sqlState === "45000",
    );

    await pool.execute(
      "DELETE FROM users WHERE email LIKE 'policy-%@example.invalid'",
    );
    await pool.execute("DELETE FROM trainers WHERE id = ?", [policyTrainerResult.insertId]);
  },
);
