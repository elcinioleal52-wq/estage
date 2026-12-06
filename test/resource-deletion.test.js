import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceModules } from "../src/modules/index.js";
import { createResourceRepository } from "../src/repositories/resource.repository.js";
import { createResourceService } from "../src/services/resource.service.js";
import { mapDatabaseError } from "../src/utils/api-error.js";
import { dateInTimeZone } from "../src/utils/date.js";

function moduleFor(path) {
  return resourceModules.find((module) => module.path === path);
}

function deletionFixture(path, counts = {}) {
  const queries = [];
  const events = [];
  const { definition } = moduleFor(path);
  const connection = {
    async beginTransaction() {
      events.push("begin");
    },
    async commit() {
      events.push("commit");
    },
    async rollback() {
      events.push("rollback");
    },
    release() {
      events.push("release");
    },
    async execute(sql) {
      queries.push(sql);
      if (sql.startsWith("SELECT 1 FROM")) return [[{ 1: 1 }], []];
      if (sql.startsWith("SELECT COUNT(*)")) {
        const table = sql.match(/FROM\s+([a-z_]+)/i)?.[1];
        return [[{ total: counts[table] ?? 0 }], []];
      }
      if (sql.startsWith("DELETE FROM")) return [{ affectedRows: 1 }, []];
      throw new Error(`Unexpected SQL in deletion test: ${sql}`);
    },
  };
  const repository = createResourceRepository({
    getConnection: async () => connection,
  }, definition);
  return { definition, repository, queries, events };
}

test("student deletion reports academic dependencies and preserves all rows", async () => {
  const fixture = deletionFixture("students", {
    enrollments: 2,
    attendance: 3,
    results: 2,
    course_conclusions: 1,
  });

  await assert.rejects(fixture.repository.delete({ id: "17" }), (error) => {
    assert.equal(error.status, 409);
    assert.equal(error.code, "DELETE_RESTRICTED");
    assert.match(error.message, /2 inscrições, 3 presenças, 2 resultados, 1 conclusão/);
    assert.deepEqual(error.details.map(({ type, count }) => [type, count]), [
      ["inscrições", 2],
      ["presenças", 3],
      ["resultados", 2],
      ["conclusões", 1],
    ]);
    return true;
  });
  assert.equal(fixture.queries.some((sql) => sql.startsWith("DELETE FROM")), false);
  assert.deepEqual(fixture.events, ["begin", "rollback", "release"]);
});

test("class deletion is refused with counted academic dependencies", async () => {
  const fixture = deletionFixture("classes", {
    enrollments: 4,
    trainer_assignments: 1,
    lessons: 3,
    attendance: 12,
    assessments: 2,
    results: 8,
  });

  await assert.rejects(fixture.repository.delete({ id: "31" }), {
    status: 409,
    code: "DELETE_RESTRICTED",
    message: /4 inscrições, 1 atribuição, 3 aulas, 12 presenças, 2 avaliações, 8 resultados.*Arquive-a/,
  });
  assert.equal(fixture.queries.some((sql) => sql.startsWith("DELETE FROM")), false);
  assert.deepEqual(fixture.events, ["begin", "rollback", "release"]);
});

test("trainer deletion reports assignments, lessons, and linked accounts", async () => {
  const fixture = deletionFixture("trainers", {
    trainer_assignments: 2,
    lessons: 4,
    users: 1,
  });

  await assert.rejects(fixture.repository.delete({ id: "9" }), {
    status: 409,
    code: "DELETE_RESTRICTED",
    message: /2 atribuições académicas, 4 aulas, 1 conta associada.*Desative-o/,
  });
  assert.equal(fixture.queries.some((sql) => sql.startsWith("DELETE FROM")), false);
  assert.deepEqual(fixture.events, ["begin", "rollback", "release"]);
});

test("result deletion refuses to cascade away correction history", async () => {
  const fixture = deletionFixture("results", {
    result_corrections: 2,
  });

  await assert.rejects(fixture.repository.delete({ id: "14" }), {
    status: 409,
    code: "DELETE_RESTRICTED",
    message: /2 pedidos de correção.*histórico de correções tem de ser preservado/,
  });
  assert.equal(fixture.queries.some((sql) => sql.startsWith("DELETE FROM")), false);
  assert.deepEqual(fixture.events, ["begin", "rollback", "release"]);
});

test("a record without dependencies is deleted transactionally", async () => {
  const fixture = deletionFixture("trainers");

  assert.equal(await fixture.repository.delete({ id: "9" }), true);
  assert.ok(fixture.queries.some((sql) => sql.startsWith("DELETE FROM `trainers`")));
  assert.deepEqual(fixture.events, ["begin", "commit", "release"]);
});

test("trainer assignment without lessons follows the normal transactional deletion path", async () => {
  const fixture = deletionFixture("trainer-assignments", { lessons: 0 });

  assert.equal(await fixture.repository.delete({ class_id: "31", trainer_id: "9" }), true);
  assert.ok(fixture.queries.some((sql) => sql.startsWith("DELETE FROM `trainer_assignments`")));
  assert.deepEqual(fixture.events, ["begin", "commit", "release"]);
});

test("a missing foreign-key target is not reported as a deletion conflict", () => {
  const error = mapDatabaseError({ code: "ER_NO_REFERENCED_ROW_2" });
  assert.equal(error.status, 409);
  assert.equal(error.code, "INVALID_REFERENCE");
  assert.match(error.message, /referência selecionada não existe/);
});

test("duplicate records receive a localized conflict message", () => {
  const error = mapDatabaseError({ code: "ER_DUP_ENTRY" });
  assert.equal(error.status, 409);
  assert.equal(error.code, "CONFLICT");
  assert.equal(error.message, "Já existe um registo com estes dados.");
});

test("trainer profile edits work without lifecycle columns", async () => {
  const statements = [];
  const trainer = {
    id: "9",
    first_name: "Ana",
    last_name: "Silva",
  };
  const pool = {
    async execute(sql) {
      statements.push(sql);
      if (sql.includes("information_schema.COLUMNS")) return [[], []];
      if (sql.startsWith("SELECT") && sql.includes("FROM `trainers`")) {
        return [[trainer], []];
      }
      if (sql.startsWith("UPDATE `trainers`")) {
        trainer.first_name = "Ana Maria";
        return [{ affectedRows: 1 }, []];
      }
      throw new Error(`Unexpected SQL in trainer edit test: ${sql}`);
    },
  };
  const service = createResourceService(
    pool,
    moduleFor("trainers").definition,
  );

  const updated = await service.update(
    { id: "9" },
    { first_name: "Ana Maria" },
    { role: "admin" },
  );

  assert.equal(updated.first_name, "Ana Maria");
  assert.ok(statements.some((sql) => sql.startsWith("UPDATE `trainers`")));
  assert.equal(
    statements.some((sql) => sql.startsWith("UPDATE `trainers`") && sql.includes("is_active")),
    false,
    JSON.stringify(statements),
  );
});

test("trainer lifecycle changes require migration 009 when unavailable", async () => {
  const statements = [];
  const pool = {
    async execute(sql) {
      statements.push(sql);
      if (sql.includes("information_schema.COLUMNS")) return [[], []];
      if (sql.startsWith("SELECT") && sql.includes("FROM `trainers`")) {
        return [[{ id: "9", first_name: "Ana", last_name: "Silva" }], []];
      }
      throw new Error(`Unexpected SQL in trainer lifecycle test: ${sql}`);
    },
  };
  const service = createResourceService(
    pool,
    moduleFor("trainers").definition,
  );

  await assert.rejects(
    service.update({ id: "9" }, { is_active: false }, { role: "admin" }),
    {
      status: 409,
      code: "SCHEMA_MIGRATION_REQUIRED",
      message: /migration 009/,
    },
  );
  assert.equal(statements.some((sql) => sql.startsWith("UPDATE")), false);
});

test("new enrollments cannot target an archived class or inactive student", async () => {
  const inactivePool = {
    async execute(sql) {
      if (sql.includes("information_schema.COLUMNS")) {
        return [[
          { TABLE_NAME: "classes", COLUMN_NAME: "is_archived" },
          { TABLE_NAME: "courses", COLUMN_NAME: "is_active" },
          { TABLE_NAME: "students", COLUMN_NAME: "is_active" },
        ], []];
      }
      if (sql.includes("FROM classes c")) {
        return [[{ is_archived: 0, course_is_active: 1 }], []];
      }
      if (sql.includes("SELECT is_active FROM `students`")) {
        return [[{ is_active: 0 }], []];
      }
      throw new Error(`Unexpected SQL in inactive-student test: ${sql}`);
    },
  };
  const service = createResourceService(
    inactivePool,
    moduleFor("enrollments").definition,
  );

  await assert.rejects(
    service.create(
      { class_id: "31", student_id: "17" },
      { role: "institution_staff" },
    ),
    {
      status: 409,
      code: "RELATED_RECORD_INACTIVE",
      message: /formando está desativado/,
    },
  );

  const archivedPool = {
    async execute(sql) {
      if (sql.includes("information_schema.COLUMNS")) {
        return [[
          { TABLE_NAME: "classes", COLUMN_NAME: "is_archived" },
          { TABLE_NAME: "courses", COLUMN_NAME: "is_active" },
        ], []];
      }
      if (sql.includes("FROM classes c")) {
        return [[{ is_archived: 1, course_is_active: 1 }], []];
      }
      throw new Error(`Unexpected SQL in archived-class test: ${sql}`);
    },
  };
  const archivedService = createResourceService(
    archivedPool,
    moduleFor("enrollments").definition,
  );
  await assert.rejects(
    archivedService.create(
      { class_id: "31", student_id: "17" },
      { role: "institution_staff" },
    ),
    {
      status: 409,
      code: "RELATED_RECORD_INACTIVE",
      message: /turma arquivada/,
    },
  );
});

test("new trainer assignments cannot target inactive trainers", async () => {
  const pool = {
    async execute(sql) {
      if (sql.includes("information_schema.COLUMNS")) {
        return [[
          { TABLE_NAME: "classes", COLUMN_NAME: "is_archived" },
          { TABLE_NAME: "courses", COLUMN_NAME: "is_active" },
          { TABLE_NAME: "trainers", COLUMN_NAME: "is_active" },
        ], []];
      }
      if (sql.includes("FROM classes c")) {
        return [[{ is_archived: 0, course_is_active: 1 }], []];
      }
      if (sql.includes("SELECT is_active FROM `trainers`")) {
        return [[{ is_active: 0 }], []];
      }
      throw new Error(`Unexpected SQL in inactive-trainer test: ${sql}`);
    },
  };
  const service = createResourceService(
    pool,
    moduleFor("trainer-assignments").definition,
  );

  await assert.rejects(
    service.create({ class_id: "31", trainer_id: "9" }, { role: "admin" }),
    {
      status: 409,
      code: "RELATED_RECORD_INACTIVE",
      message: /formador está desativado/,
    },
  );
});

test("new classes cannot be created for an archived course", async () => {
  let inserted = false;
  const todayInLuanda = dateInTimeZone(new Date(), "Africa/Luanda");
  const pool = {
    async execute(sql) {
      if (sql.includes("information_schema.COLUMNS")) {
        return [[{ TABLE_NAME: "courses", COLUMN_NAME: "is_active" }], []];
      }
      if (sql.includes("SELECT is_active FROM `courses`")) {
        return [[{ is_active: 0 }], []];
      }
      if (sql.startsWith("INSERT")) inserted = true;
      throw new Error(`Unexpected SQL in active-state test: ${sql}`);
    },
  };
  const service = createResourceService(pool, moduleFor("classes").definition);

  await assert.rejects(
    service.create({
      course_id: "8",
      name: "Archived course class",
      starts_on: todayInLuanda,
      ends_on: todayInLuanda,
      capacity: 10,
    }, { role: "admin" }),
    {
      status: 409,
      code: "RELATED_RECORD_INACTIVE",
      message: /curso está desativado/,
    },
  );
  assert.equal(inserted, false);
});

test("enrollment relation search covers student, class, and course names", async () => {
  const queries = [];
  const pool = {
    async execute(sql, values) {
      queries.push({ sql, values });
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 0 }], []];
      return [[], []];
    },
  };
  const repository = createResourceRepository(
    pool,
    moduleFor("enrollments").definition,
  );

  await repository.list({ limit: 25, offset: 0, search: "Mário" });

  const dataQuery = queries.find(({ sql }) =>
    sql.startsWith("SELECT") &&
    !sql.includes("information_schema") &&
    !sql.startsWith("SELECT COUNT(*)"),
  );
  const countQuery = queries.find(({ sql }) =>
    sql.startsWith("SELECT COUNT(*)"),
  );
  assert.match(dataQuery.sql, /students\.first_name LIKE \?/);
  assert.match(dataQuery.sql, /students\.last_name LIKE \?/);
  assert.match(dataQuery.sql, /classes\.name LIKE \?/);
  assert.match(dataQuery.sql, /courses\.name LIKE \?/);
  assert.deepEqual(countQuery.values, Array(4).fill("%Mário%"));
  assert.deepEqual(dataQuery.values, [...Array(4).fill("%Mário%"), 25, 0]);
});

test("student and trainer search also matches complete names", async () => {
  const queries = [];
  const pool = {
    async execute(sql, values) {
      queries.push({ sql, values });
      if (sql.includes("information_schema.COLUMNS")) return [[], []];
      if (sql.startsWith("SELECT COUNT(*)")) return [[{ total: 0 }], []];
      return [[], []];
    },
  };
  const repository = createResourceRepository(
    pool,
    moduleFor("students").definition,
  );

  await repository.list({ limit: 25, offset: 0, search: "Mário Silva" });

  const dataQuery = queries.find(({ sql }) =>
    sql.startsWith("SELECT") &&
    !sql.includes("information_schema") &&
    !sql.startsWith("SELECT COUNT(*)"),
  );
  const countQuery = queries.find(({ sql }) =>
    sql.startsWith("SELECT COUNT(*)"),
  );
  assert.match(dataQuery.sql, /CONCAT_WS\(' ', `students`\.`first_name`, `students`\.`last_name`\) LIKE \?/);
  assert.deepEqual(countQuery.values, Array(4).fill("%Mário Silva%"));
});
