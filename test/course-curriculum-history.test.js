import assert from "node:assert/strict";
import { test } from "node:test";
import { createCourseCurriculumRepository } from "../src/repositories/course-curriculum.repository.js";

const moduleOne = {
  id: "10",
  course_id: "1",
  name: "Module one",
  description: "Current description",
  theory_hours: "5.00",
  practice_hours: "8.00",
  contents: "Current contents",
  position: 1,
};

const moduleTwo = {
  ...moduleOne,
  id: "11",
  name: "Module two",
  position: 2,
};

function createPool({
  modules = [moduleOne],
  lessonModules = [],
  assessmentModules = [],
  enrollments = 0,
  conclusions = 0,
} = {}) {
  const writes = [];
  const connection = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.startsWith("SELECT * FROM courses")) return [[{ id: "1", is_active: 1 }], []];
      if (sql.includes("FROM course_modules") && sql.includes("ORDER BY position, id")) {
        return [modules, []];
      }
      if (sql.includes("SELECT DISTINCT module_id FROM lessons")) {
        return [lessonModules.map((module_id) => ({ module_id })), []];
      }
      if (sql.includes("SELECT DISTINCT module_id FROM assessments")) {
        return [assessmentModules.map((module_id) => ({ module_id })), []];
      }
      if (sql.includes("FROM enrollments e JOIN classes")) {
        return [[{ total: enrollments }], []];
      }
      if (sql.includes("FROM course_conclusions cc JOIN classes")) {
        return [[{ total: conclusions }], []];
      }
      if (/^(UPDATE|INSERT|DELETE)/.test(sql.trim())) {
        writes.push(sql);
        return [{ affectedRows: 1, insertId: "20" }, []];
      }
      throw new Error(`Unexpected SQL in curriculum history test: ${sql}`);
    },
  };
  return {
    pool: { async getConnection() { return connection; } },
    writes,
  };
}

function moduleInput(module, overrides = {}) {
  return {
    id: module.id,
    name: module.name,
    description: module.description,
    theory_hours: module.theory_hours,
    practice_hours: module.practice_hours,
    contents: module.contents,
    ...overrides,
  };
}

test("curriculum changes block hour edits when modules have academic history", async () => {
  const { pool, writes } = createPool({ lessonModules: ["10"] });
  const repository = createCourseCurriculumRepository(pool);

  await assert.rejects(
    repository.replaceCourseCurriculum("1", {
      modules: [moduleInput(moduleOne, { theory_hours: "6.00" })],
    }),
    { code: "CURRICULUM_HISTORY_LOCKED", status: 409 },
  );
  assert.deepEqual(writes, []);
});

test("curriculum replacement blocks reordering when the course has enrollments", async () => {
  const { pool, writes } = createPool({ modules: [moduleOne, moduleTwo], enrollments: 1 });
  const repository = createCourseCurriculumRepository(pool);

  await assert.rejects(
    repository.replaceCourseCurriculum("1", {
      modules: [moduleInput(moduleTwo), moduleInput(moduleOne)],
    }),
    { code: "CURRICULUM_HISTORY_LOCKED", status: 409 },
  );
  assert.deepEqual(writes, []);
});

test("text edits and numerically identical hours remain allowed with academic history", async () => {
  const { pool, writes } = createPool({ assessmentModules: ["10"] });
  const repository = createCourseCurriculumRepository(pool);

  await repository.replaceCourseCurriculum("1", {
    modules: [moduleInput(moduleOne, {
      description: "Updated description",
      theory_hours: "5",
      practice_hours: "8.0",
    })],
  });

  assert.ok(writes.some((sql) => sql.includes("UPDATE course_modules")));
});