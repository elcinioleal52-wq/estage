import assert from "node:assert/strict";
import { test } from "node:test";
import { createAcademicService } from "../src/services/academic.service.js";

function createPool({
  lesson = {
    id: "21",
    class_id: "4",
    title: "Session",
    starts_at: new Date(Date.now() - 60_000),
    status: "scheduled",
    closed_at: null,
  },
  pendingAttendance = 0,
  enrollmentStatus,
  assessment = { id: "31", class_id: "4", title: "Assessment", max_score: "20.00" },
  enrollments = [{ id: "41" }],
  results = [{ id: "51", enrollment_id: "41", status: "submitted", score: "18.00" }],
} = {}) {
  const writes = [];
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      queries.push(sql);
      if (sql.includes("FROM lessons WHERE id = ?") && sql.includes("FOR UPDATE")) {
        return [lesson ? [lesson] : [], []];
      }
      if (sql.includes("FROM classes WHERE id = ?")) return [[{ id: "4" }], []];
      if (sql.includes("SELECT COUNT(*) AS total") && sql.includes("LEFT JOIN attendance")) {
        return [[{ total: pendingAttendance }], []];
      }
      if (sql.includes("SELECT status FROM enrollments WHERE id = ?")) {
        return [enrollmentStatus === undefined ? [] : [{ status: enrollmentStatus }], []];
      }
      if (sql.includes("SELECT id, status FROM enrollments WHERE id = ?")) {
        return [enrollmentStatus === undefined ? [] : [{ id: "41", status: enrollmentStatus }], []];
      }
      if (sql.includes("FROM assessments WHERE id = ?") && sql.includes("FOR UPDATE")) {
        return [assessment ? [assessment] : [], []];
      }
      if (sql.includes("SELECT id FROM enrollments WHERE class_id = ?")) return [enrollments, []];
      if (sql.includes("SELECT id, enrollment_id, status, score FROM results")) return [results, []];
      if (/^(UPDATE|INSERT|DELETE)/.test(sql.trim())) {
        writes.push(sql);
        return [{ affectedRows: 1, insertId: "61" }, []];
      }
      if (sql.includes("INSERT INTO notifications")) return [{ affectedRows: 0 }, []];
      throw new Error(`Unexpected SQL in academic guardrail test: ${sql}`);
    },
  };
  return {
    pool: { async getConnection() { return connection; } },
    writes,
    queries,
  };
}

test("session closure reports pending attendance and does not update the lesson", async () => {
  const { pool, writes, queries } = createPool({ pendingAttendance: 2 });
  const service = createAcademicService(pool);

  await assert.rejects(
    service.closeSession("21", { id: "8", role: "institution_staff" }),
    (error) => error.code === "ATTENDANCE_INCOMPLETE" &&
      error.status === 409 &&
      /2 attendance records are missing/.test(error.message) &&
      error.details[0].count === 2,
  );
  assert.deepEqual(writes, []);
  assert.ok(queries.some((sql) => sql.includes("LEFT JOIN attendance")));
});

test("cancelled and suspended sessions are not treated as normal sessions", async () => {
  for (const status of ["cancelled", "suspended"]) {
    const { pool, writes, queries } = createPool({
      lesson: { id: "21", class_id: "4", status, closed_at: null, starts_at: new Date(Date.now() - 60_000) },
    });
    const service = createAcademicService(pool);

    await assert.rejects(
      service.closeSession("21", { id: "8", role: "institution_staff" }),
      { code: "SESSION_EXCLUDED", status: 409 },
    );
    assert.deepEqual(writes, []);
    assert.equal(queries.some((sql) => sql.includes("LEFT JOIN attendance")), false);
  }
});

test("operator cannot publish a submitted score outside the assessment scale", async () => {
  const { pool, writes } = createPool({
    results: [{ id: "51", enrollment_id: "41", status: "submitted", score: "21.00" }],
  });
  const service = createAcademicService(pool);

  await assert.rejects(
    service.publishGradebook("31", { id: "8", role: "institution_staff" }),
    { code: "INVALID_RESULT_SCORE", status: 409 },
  );
  assert.deepEqual(writes, []);
});

test("missing, cancelled, or completed enrollments cannot be concluded", async () => {
  for (const status of [undefined, "cancelled", "completed"]) {
    const { pool, writes } = createPool({ enrollmentStatus: status });
    const service = createAcademicService(pool);
    const expectedCode = status === undefined ? "NOT_FOUND" : "ENROLLMENT_NOT_ELIGIBLE";

    await assert.rejects(
      service.conclude("41", { id: "8", role: "institution_staff" }),
      { code: expectedCode },
    );
    assert.deepEqual(writes, []);
  }
});

test("only the institution operator can confirm a pending enrollment", async () => {
  for (const role of ["admin", "trainer"]) {
    const { pool, writes } = createPool({ enrollmentStatus: "pending" });
    const service = createAcademicService(pool);
    await assert.rejects(
      service.confirmEnrollment("41", { id: "8", role }),
      { code: "FORBIDDEN", status: 403 },
    );
    assert.deepEqual(writes, []);
  }

  const { pool, writes } = createPool({ enrollmentStatus: "pending" });
  const service = createAcademicService(pool);
  await assert.deepEqual(
    await service.confirmEnrollment("41", { id: "8", role: "institution_staff" }),
    { id: "41", status: "confirmed" },
  );
  assert.ok(writes.some((sql) => sql.includes("status = 'confirmed'")));
});