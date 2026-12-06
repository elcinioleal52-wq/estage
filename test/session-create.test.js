import assert from "node:assert/strict";
import { test } from "node:test";
import { resourceModules } from "../src/modules/index.js";
import { createResourceService } from "../src/services/resource.service.js";

const lessonDefinition = resourceModules.find(
  ({ path }) => path === "lessons",
).definition;

const validLesson = {
  class_id: "31",
  module_id: "6",
  session_type: "theory",
  trainer_id: "9",
  room_id: "12",
  title: "Curriculum session",
  starts_at: "2026-11-25T10:00",
  ends_at: "2026-11-25T11:00",
};

function createPool({
  moduleRows = [{ id: "6" }],
  assignmentRows = [{ assigned_in_time: 1 }],
  scheduleConflicts = {},
} = {}) {
  const queries = [];
  const pool = {
    async execute(sql) {
      throw new Error(`Lesson writes must use the advisory-lock connection; pool query attempted: ${sql}`);
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        destroy() {},
        async execute(sql) {
          if (sql.includes("GET_LOCK")) return [[{ acquired: 1 }], []];
          if (sql.includes("RELEASE_LOCK")) return [[{ released: 1 }], []];
      queries.push(sql);
      if (sql.includes("FROM classes c") && sql.includes("JOIN course_modules")) {
        return [moduleRows, []];
      }
      if (sql.includes("FROM trainer_assignments") && sql.includes("assigned_at <=")) {
        return [assignmentRows, []];
      }
      if (sql.includes("FROM rooms WHERE id = ?")) {
        return [[{ id: "12", name: "Test room", is_active: 1 }], []];
      }
      if (sql.includes("FROM lessons") && sql.includes("starts_at < ? AND ends_at > ?")) {
        return [scheduleConflicts.room ? [{ id: "99" }] : [], []];
      }
      if (sql.includes("information_schema.COLUMNS")) return [[], []];
      if (sql.startsWith("INSERT INTO `lessons`")) {
        return [{ insertId: "101", affectedRows: 1 }, []];
      }
      if (sql.includes("FROM `lessons`") && sql.includes("WHERE `lessons`.`id`")) {
        return [[{ ...validLesson, id: "101" }], []];
      }
      throw new Error(`Unexpected SQL in session creation test: ${sql}`);
        },
      };
    },
  };
  return { pool, queries };
}

test("lesson creation requires a valid module id and session type", () => {
  assert.equal(lessonDefinition.createSchema.safeParse(validLesson).success, true);
  for (const moduleId of ["", "0", "abc", "1".repeat(21)]) {
    assert.equal(
      lessonDefinition.createSchema.safeParse({
        ...validLesson,
        module_id: moduleId,
      }).success,
      false,
      `accepted invalid module id ${moduleId}`,
    );
  }
  assert.equal(
    lessonDefinition.createSchema.safeParse({
      ...validLesson,
      ends_at: validLesson.starts_at,
    }).success,
    false,
  );
  assert.equal(lessonDefinition.createSchema.safeParse({
    ...validLesson,
    session_type: undefined,
  }).success, false);
});

test("lesson creation rejects a room overlap but does not impose unapproved class or trainer conflicts", async () => {
  const conflicted = createPool({ scheduleConflicts: { room: true } });
  const service = createResourceService(conflicted.pool, lessonDefinition);
  await assert.rejects(service.create(validLesson, { role: "admin" }), {
    status: 409,
    code: "ROOM_SCHEDULE_CONFLICT",
  });
  assert.equal(conflicted.queries.some((sql) => sql.startsWith("INSERT")), false);

  const available = createPool();
  const allowedService = createResourceService(available.pool, lessonDefinition);
  const created = await allowedService.create({
    ...validLesson,
    starts_at: "2026-11-25T10:30",
    ends_at: "2026-11-25T11:30",
  }, { role: "institution_staff" });
  assert.equal(created.id, "101");
});

test("lesson creation refuses to proceed without a curriculum module", async () => {
  const { pool, queries } = createPool();
  const service = createResourceService(pool, lessonDefinition);
  const { module_id: _moduleId, ...withoutModule } = validLesson;

  await assert.rejects(service.create(withoutModule, { role: "admin" }), {
    status: 400,
    code: "CURRICULUM_MODULE_REQUIRED",
    message: /configure o plano do curso/i,
  });
  assert.equal(queries.some((sql) => sql.startsWith("INSERT")), false);
});

test("lesson creation verifies that the module belongs to the selected class course", async () => {
  const { pool, queries } = createPool({ moduleRows: [] });
  const service = createResourceService(pool, lessonDefinition);

  await assert.rejects(service.create(validLesson, { role: "admin" }), {
    status: 409,
    code: "INVALID_MODULE",
    message: /não existe ou não pertence ao curso desta turma/i,
  });
  assert.equal(queries.some((sql) => sql.startsWith("INSERT")), false);
});

test("lesson creation verifies trainer assignment timing without migration 009", async () => {
  const { pool, queries } = createPool({ assignmentRows: [{ assigned_in_time: 0 }] });
  const service = createResourceService(pool, lessonDefinition);

  await assert.rejects(service.create(validLesson, { role: "admin" }), {
    status: 409,
    code: "TRAINER_ASSIGNMENT_TOO_LATE",
    message: /atribuição do formador tem de anteceder/,
  });
  assert.equal(queries.some((sql) => sql.startsWith("INSERT")), false);
});

test("lesson creation succeeds with a valid module and assigned trainer on schema 008", async () => {
  const { pool, queries } = createPool();
  const service = createResourceService(pool, lessonDefinition);

  const created = await service.create(validLesson, { role: "admin" });

  assert.equal(created.id, "101");
  assert.equal(created.module_id, "6");
  assert.ok(queries.some((sql) => sql.startsWith("INSERT INTO `lessons`")));
  assert.ok(queries.some((sql) => sql.includes("JOIN course_modules")));
  assert.ok(queries.some((sql) => sql.includes("assigned_at <=")));
});
