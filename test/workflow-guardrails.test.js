import assert from "node:assert/strict";
import { test } from "node:test";
import enrollmentDefinition from "../src/modules/enrollments/index.js";
import assessmentDefinition from "../src/modules/assessments/index.js";
import resultDefinition from "../src/modules/results/index.js";
import { createResourceRepository } from "../src/repositories/resource.repository.js";
import { createResourceService } from "../src/services/resource.service.js";

function createResourcePool({ assessment, result, enrollment, conclusionRows = [] } = {}) {
  const writes = [];
  const pool = {
    async execute(sql, values = []) {
      if (sql.includes("information_schema.COLUMNS")) return [[], []];
      if (sql.includes("FROM results") && sql.includes("status IN")) {
        return [result?.status ? [{ id: "91" }] : [], []];
      }
      if (sql.includes("FROM course_conclusions")) return [conclusionRows, []];
      if (sql.includes("FROM `assessments`")) return [assessment ? [assessment] : [], []];
      if (sql.includes("FROM `results`")) return [result ? [result] : [], []];
      if (sql.includes("FROM `enrollments`")) return [enrollment ? [enrollment] : [], []];
      if (/^(INSERT|UPDATE|DELETE)/.test(sql.trim())) {
        writes.push(sql);
        return [{ insertId: "101", affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected SQL in workflow guardrail test: ${sql}`);
    },
  };
  return { pool, writes };
}

test("assessment metadata cannot be edited after a result is submitted, published, or correction-pending", async () => {
  for (const status of ["submitted", "published", "correction_requested"]) {
    const { pool, writes } = createResourcePool({
      assessment: { id: "7", class_id: "2", max_score: "20" },
      result: { status },
    });
    const service = createResourceService(pool, assessmentDefinition);

    await assert.rejects(
      service.update({ id: "7" }, { max_score: "18" }, {
        id: "5",
        role: "trainer",
        trainerId: "8",
      }),
      { code: "ASSESSMENT_LOCKED", status: 409 },
    );
    assert.deepEqual(writes, []);
  }
});

test("generic result updates reject submitted and published results", async () => {
  for (const status of ["submitted", "published", "correction_requested"]) {
    const { pool, writes } = createResourcePool({
      result: { id: "11", class_id: "2", score: "15", status },
    });
    const service = createResourceService(pool, resultDefinition);

    await assert.rejects(
      service.update({ id: "11" }, { score: "16" }, {
        id: "5",
        role: "trainer",
        trainerId: "8",
      }),
      { code: "RESULT_LOCKED", status: 409 },
    );
    assert.deepEqual(writes, []);
  }
});

test("assessment repository rechecks submitted results under transaction lock", async () => {
  const statements = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      statements.push(sql);
      if (sql.includes("FROM `assessments`")) return [[{ id: "7" }], []];
      if (sql.includes("FROM results") && sql.includes("status IN")) {
        return [[{ id: "91" }], []];
      }
      throw new Error(`Unexpected SQL in assessment repository test: ${sql}`);
    },
  };
  const repository = createResourceRepository({
    async getConnection() { return connection; },
  }, assessmentDefinition);

  await assert.rejects(
    repository.update({ id: "7" }, { max_score: "18" }),
    { code: "ASSESSMENT_LOCKED", status: 409 },
  );
  assert.ok(statements.some((sql) => sql.includes("FOR UPDATE")));
  assert.equal(statements.some((sql) => sql.startsWith("UPDATE `assessments`")), false);
});

test("new enrollments must start pending", async () => {
  const { pool, writes } = createResourcePool();
  const service = createResourceService(pool, enrollmentDefinition);

  for (const status of ["confirmed", "cancelled", "completed", "deserted"]) {
    await assert.rejects(
      service.create({ class_id: "2", student_id: "3", status }, { role: "institution_staff" }),
      { code: "INVALID_ENROLLMENT_TRANSITION", status: 409 },
    );
  }
  assert.deepEqual(writes, []);
});

test("pending enrollments can be confirmed or cancelled and links cannot be reassigned", async () => {
  const current = { id: "12", class_id: "2", student_id: "3", status: "pending" };
  const { pool, writes } = createResourcePool({ enrollment: current });
  const service = createResourceService(pool, enrollmentDefinition);

  await assert.rejects(
    service.update({ id: "12" }, { student_id: "4" }, { role: "institution_staff" }),
    { code: "ENROLLMENT_LINK_IMMUTABLE", status: 409 },
  );
  assert.deepEqual(writes, []);

  await service.update({ id: "12" }, { status: "confirmed" }, { role: "institution_staff" });
  assert.equal(writes.length, 1);
  assert.match(writes[0], /^UPDATE `enrollments`/);

  writes.length = 0;
  await service.update({ id: "12" }, { status: "cancelled" }, { role: "institution_staff" });
  assert.equal(writes.length, 1);
});

test("a cancelled enrollment cannot be reactivated", async () => {
  const { pool, writes } = createResourcePool({
    enrollment: { id: "12", class_id: "2", student_id: "3", status: "cancelled" },
  });
  const service = createResourceService(pool, enrollmentDefinition);

  await assert.rejects(
    service.update({ id: "12" }, { status: "confirmed" }, { role: "institution_staff" }),
    { code: "INVALID_ENROLLMENT_TRANSITION", status: 409 },
  );
  assert.deepEqual(writes, []);
});

test("generic updates cannot directly complete a confirmed enrollment", async () => {
  const { pool, writes } = createResourcePool({
    enrollment: { id: "12", class_id: "2", student_id: "3", status: "confirmed" },
  });
  const service = createResourceService(pool, enrollmentDefinition);

  await assert.rejects(
    service.update({ id: "12" }, { status: "completed" }, { role: "institution_staff" }),
    { code: "INVALID_ENROLLMENT_TRANSITION", status: 409 },
  );
  assert.deepEqual(writes, []);
});

test("only institution staff can create or update enrollments", async () => {
  const { pool, writes } = createResourcePool({
    enrollment: { id: "12", class_id: "2", student_id: "3", status: "pending" },
  });
  const service = createResourceService(pool, enrollmentDefinition);

  await assert.rejects(
    service.create({ class_id: "2", student_id: "3" }, { role: "admin" }),
    { code: "FORBIDDEN", status: 403 },
  );
  await assert.rejects(
    service.create({ class_id: "2", student_id: "3" }, { role: "trainer", trainerId: "8" }),
    { code: "FORBIDDEN", status: 403 },
  );
  await assert.rejects(
    service.update({ id: "12" }, { status: "confirmed" }, { role: "admin" }),
    { code: "FORBIDDEN", status: 403 },
  );
  assert.deepEqual(writes, []);
});