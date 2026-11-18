import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { randomUUID } from "node:crypto";
import bcrypt from "bcrypt";
import { createApp } from "../src/app.js";
import { createDatabasePool } from "../src/database/pool.js";
import { MySqlSessionStore } from "../src/database/mysql-session-store.js";
import { createAuthService } from "../src/services/auth.service.js";

const testDatabaseIsConfigured = [
  process.env.TEST_DB_HOST,
  process.env.TEST_DB_NAME,
  process.env.TEST_DB_USER,
].every((setting) => setting !== undefined && setting !== "");
const sharesApplicationDatabase =
  process.env.TEST_DB_NAME !== undefined &&
  process.env.TEST_DB_NAME.toLowerCase() ===
    process.env.DB_NAME?.toLowerCase();
const skipReason = sharesApplicationDatabase
  ? "TEST_DB_NAME must identify a database separate from DB_NAME."
  : !testDatabaseIsConfigured
    ? "Configure TEST_DB_* for HTTP integration tests against a dedicated migrated database."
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

async function api(path, { method = "GET", cookie, csrfToken, body } = {}) {
  const headers = {};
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
  const { response, data } = await api("/api/auth/login", {
    method: "POST",
    cookie,
    csrfToken,
    body: { email, password },
  });
  return {
    response,
    data,
    cookie: response.status === 200 ? cookieFrom(response) : cookie,
  };
}

before(async () => {
    if (skipReason) return;
    adminEmail = `integration-admin-${randomUUID()}@example.invalid`;
    trainerEmail = `integration-trainer-${randomUUID()}@example.invalid`;
    const adminHash = await bcrypt.hash(adminPassword, 4);
    await createAuthService(pool).createInitialAdmin(adminEmail, adminHash);
    const trainerHash = await bcrypt.hash(trainerPassword, 4);
    await pool.execute(
      "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'trainer')",
      [trainerEmail, trainerHash],
    );

    const app = createApp({
      pool,
      sessionStore: new MySqlSessionStore(pool),
      sessionSecret: appSessionSecret,
      nodeEnv: "test",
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
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
  if (pool) {
    if (adminEmail) {
      await pool.execute("DELETE FROM users WHERE email IN (?, ?)", [
        adminEmail,
        trainerEmail,
      ]);
    }
    await pool.end();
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

    await t.test("all ten modules support create, read, update and delete", async () => {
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
      });
      assert.equal((await read("courses", course.id)).name, course.name);
      assert.equal(
        (await update("courses", course.id, { name: "Updated HTTP course" }))
          .name,
        "Updated HTTP course",
      );
      const invalidClassDates = await api("/api/classes", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          course_id: course.id,
          name: "Invalid dates test",
          starts_on: "2027-12-31",
          ends_on: "2027-01-01",
          capacity: 2,
        },
      });
      assert.equal(invalidClassDates.response.status, 409);
      assert.equal(
        invalidClassDates.data.error.code,
        "BUSINESS_RULE_VIOLATION",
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
        starts_on: "2027-01-01",
        ends_on: "2027-12-31",
        capacity: 2,
        status: "active",
      });
      const unfilteredClasses = await api("/api/classes?limit=10", { cookie });
      assert.equal(unfilteredClasses.response.status, 200);
      assert.ok(unfilteredClasses.data.data.some((item) => item.id === classRecord.id));
      const filteredClasses = await api("/api/classes?status=active", { cookie });
      assert.equal(filteredClasses.response.status, 200);
      assert.ok(filteredClasses.data.data.some((item) => item.id === classRecord.id));
      assert.equal((await read("classes", classRecord.id)).id, classRecord.id);
      await update("classes", classRecord.id, { location: "Test room" });
      const enrollment = await create("enrollments", {
        class_id: classRecord.id,
        student_id: student.id,
      });
      assert.equal((await read("enrollments", enrollment.id)).id, enrollment.id);
      await update("enrollments", enrollment.id, { status: "cancelled" });
      await update("enrollments", enrollment.id, { status: "enrolled" });
      const assignment = await api("/api/trainer-assignments", {
        method: "POST",
        cookie,
        csrfToken,
        body: {
          class_id: classRecord.id,
          trainer_id: trainer.id,
          assigned_at: "2026-12-01T09:00:00",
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
          body: { assigned_at: "2026-11-30T09:00:00" },
        },
      );
      assert.equal(assignmentUpdate.response.status, 200);

      const lesson = await create("lessons", {
        class_id: classRecord.id,
        trainer_id: trainer.id,
        title: "HTTP integration lesson",
        starts_at: "2027-02-01T09:00:00",
        ends_at: "2027-02-01T12:00:00",
      });
      assert.equal((await read("lessons", lesson.id)).id, lesson.id);
      await update("lessons", lesson.id, { title: "Updated lesson" });
      const attendance = await create("attendance", {
        class_id: classRecord.id,
        lesson_id: lesson.id,
        enrollment_id: enrollment.id,
        status: "present",
      });
      assert.equal((await read("attendance", attendance.id)).id, attendance.id);
      await update("attendance", attendance.id, { status: "late" });
      const assessment = await create("assessments", {
        class_id: classRecord.id,
        title: "HTTP integration assessment",
        max_score: "20.00",
      });
      assert.equal((await read("assessments", assessment.id)).id, assessment.id);
      await update("assessments", assessment.id, { title: "Updated assessment" });
      const result = await create("results", {
        class_id: classRecord.id,
        assessment_id: assessment.id,
        enrollment_id: enrollment.id,
        score: "18.50",
      });
      assert.equal((await read("results", result.id)).id, result.id);
      await update("results", result.id, { score: "18.25" });
      assert.equal((await update("results", result.id, { score: "0" })).score, "0.00");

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
      assert.ok(dashboard.data.enrollments >= 1);
      const distributions = await api("/api/dashboard/classes", { cookie });
      assert.equal(distributions.response.status, 200);
      assert.ok(
        distributions.data.data.some(
          (entry) => entry.id === classRecord.id && entry.current_enrollments === 1,
        ),
      );

      await remove("results", result.id);
      await remove("assessments", assessment.id);
      await remove("attendance", attendance.id);
      await remove("lessons", lesson.id);
      await remove("enrollments", enrollment.id);
      const assignmentDelete = await api(
        `/api/trainer-assignments/${assignmentPath}`,
        { method: "DELETE", cookie, csrfToken },
      );
      assert.equal(assignmentDelete.response.status, 204);
      await remove("classes", classRecord.id);
      await remove("students", student.id);
      await remove("trainers", trainer.id);
      await remove("courses", course.id);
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
  },
);
