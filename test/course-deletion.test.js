import assert from "node:assert/strict";
import { test } from "node:test";
import { createCourseCurriculumRepository } from "../src/repositories/course-curriculum.repository.js";

function makePool({ classes = 0, modules = 0 } = {}) {
  const queries = [];
  const transactionEvents = [];
  const connection = {
    async beginTransaction() {
      transactionEvents.push("begin");
    },
    async commit() {
      transactionEvents.push("commit");
    },
    async rollback() {
      transactionEvents.push("rollback");
    },
    release() {
      transactionEvents.push("release");
    },
    async execute(sql) {
      queries.push(sql);
      if (sql.includes("SELECT * FROM courses")) {
        return [[{ id: "8", is_active: 1 }], []];
      }
      if (sql.includes("COUNT(*) AS total FROM classes")) {
        return [[{ total: classes }], []];
      }
      if (sql.includes("COUNT(*) AS total FROM course_modules")) {
        return [[{ total: modules }], []];
      }
      if (sql.startsWith("DELETE")) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected SQL in deletion test: ${sql}`);
    },
  };
  return {
    pool: { getConnection: async () => connection },
    queries,
    transactionEvents,
  };
}

test("course deletion is refused with a clear conflict when classes depend on it", async () => {
  const fixture = makePool({ classes: 2 });
  const repository = createCourseCurriculumRepository(fixture.pool);

  await assert.rejects(
    repository.deleteCourse("8"),
    {
      status: 409,
      code: "COURSE_HAS_DEPENDENCIES",
      message: /2 turmas.*Arquive-o/,
    },
  );
  assert.equal(fixture.queries.some((sql) => sql.startsWith("DELETE")), false);
  assert.deepEqual(fixture.transactionEvents, ["begin", "rollback", "release"]);
});

test("course deletion preserves curriculum and succeeds only when no modules or classes remain", async () => {
  const fixture = makePool();
  const repository = createCourseCurriculumRepository(fixture.pool);

  await repository.deleteCourse("8");

  assert.ok(fixture.queries.some((sql) => sql.includes("DELETE FROM courses")));
  assert.equal(fixture.queries.some((sql) => sql.includes("DELETE FROM course_modules")), false);
  assert.deepEqual(fixture.transactionEvents, ["begin", "commit", "release"]);
});

test("course deletion is refused when only curriculum modules depend on it", async () => {
  const fixture = makePool({ modules: 1 });
  const repository = createCourseCurriculumRepository(fixture.pool);

  await assert.rejects(repository.deleteCourse("8"), {
    status: 409,
    code: "COURSE_HAS_DEPENDENCIES",
    message: /1 módulo curricular.*Arquive-o/,
  });
  assert.equal(fixture.queries.some((sql) => sql.startsWith("DELETE")), false);
  assert.deepEqual(fixture.transactionEvents, ["begin", "rollback", "release"]);
});

test("course updates work on the pre-archival schema without requesting lifecycle columns", async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      queries.push(sql);
      if (sql.includes("SELECT * FROM courses")) {
        return [[{ id: "8", name: "Legacy course" }], []];
      }
      if (sql.includes("UPDATE courses SET `name`")) {
        return [{ affectedRows: 1 }, []];
      }
      if (sql.includes("FROM course_modules")) return [[], []];
      throw new Error(`Unexpected SQL in legacy course update test: ${sql}`);
    },
  };
  const repository = createCourseCurriculumRepository({
    getConnection: async () => connection,
  });

  await repository.replaceCourseCurriculum("8", {
    course: { name: "Updated legacy course" },
  });

  assert.ok(queries.some((sql) => sql.includes("UPDATE courses SET `name`")));
  assert.equal(queries.some((sql) => sql.includes("is_active")), false);
});

test("course lifecycle updates require migration 009 when the column is absent", async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      queries.push(sql);
      if (sql.includes("SELECT * FROM courses")) {
        return [[{ id: "8", name: "Legacy course" }], []];
      }
      throw new Error(`Unexpected SQL in lifecycle migration test: ${sql}`);
    },
  };
  const repository = createCourseCurriculumRepository({
    getConnection: async () => connection,
  });

  await assert.rejects(
    repository.replaceCourseCurriculum("8", {
      course: { is_active: false },
    }),
    {
      status: 409,
      code: "SCHEMA_MIGRATION_REQUIRED",
      message: /migration 009/,
    },
  );
  assert.equal(queries.some((sql) => sql.startsWith("UPDATE courses")), false);
});

test("curriculum module removal reports academic references without deleting them", async () => {
  const queries = [];
  const transactionEvents = [];
  const modules = [
    { id: "3", course_id: "8", name: "Module with history", position: 1 },
    { id: "4", course_id: "8", name: "Retained module", position: 2 },
  ];
  const connection = {
    async beginTransaction() {
      transactionEvents.push("begin");
    },
    async commit() {
      transactionEvents.push("commit");
    },
    async rollback() {
      transactionEvents.push("rollback");
    },
    release() {
      transactionEvents.push("release");
    },
    async execute(sql) {
      queries.push(sql);
      if (sql.includes("SELECT * FROM courses")) {
        return [[{ id: "8", is_active: 1 }], []];
      }
      if (sql.includes("FROM course_modules") && sql.includes("ORDER BY position")) {
        return [modules, []];
      }
      if (sql.includes("FROM lessons WHERE module_id IN")) {
        return [[{ total: 1 }], []];
      }
      if (sql.includes("FROM assessments WHERE module_id IN")) {
        return [[{ total: 2 }], []];
      }
      throw new Error(`Unexpected SQL in module deletion test: ${sql}`);
    },
  };
  const repository = createCourseCurriculumRepository({
    getConnection: async () => connection,
  });

  await assert.rejects(repository.delete("8", "3"), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, "MODULE_HAS_DEPENDENCIES");
    assert.match(error.message, /1 aula, 2 avaliações/);
    assert.deepEqual(error.details, [
      { type: "aulas", count: 1 },
      { type: "avaliações", count: 2 },
    ]);
    return true;
  });
  assert.equal(queries.some((sql) => sql.startsWith("DELETE FROM course_modules")), false);
  assert.deepEqual(transactionEvents, ["begin", "rollback", "release"]);
});

test("legacy course general fields can be edited without creating curriculum modules", async () => {
  const queries = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      queries.push(sql);
      if (sql.includes("SELECT * FROM courses")) {
        return [[{ id: "8", is_active: 1 }], []];
      }
      if (sql.includes("FROM course_modules")) return [[], []];
      if (sql.startsWith("UPDATE courses")) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected SQL in legacy course edit test: ${sql}`);
    },
  };
  const repository = createCourseCurriculumRepository({
    getConnection: async () => connection,
  });

  const modules = await repository.replaceCourseCurriculum("8", {
    course: { name: "Updated legacy course" },
  });

  assert.deepEqual(modules, []);
  assert.ok(queries.some((sql) => sql.startsWith("UPDATE courses SET `name`")));
  assert.equal(queries.some((sql) => sql.startsWith("INSERT INTO course_modules")), false);
  assert.equal(queries.some((sql) => sql.startsWith("DELETE FROM course_modules")), false);
});
