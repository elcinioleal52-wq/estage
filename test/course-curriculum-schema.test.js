import assert from "node:assert/strict";
import { test } from "node:test";
import {
  courseModuleCreateSchema,
  courseModuleUpdateSchema,
  coursePlanSchema,
  createCourseWithCurriculumSchema,
  appendCourseModulesSchema,
  updateCourseWithCurriculumSchema,
  reorderCourseModulesSchema,
  replaceCourseCurriculumSchema,
} from "../src/modules/courses/curriculum.js";

const validModule = (name, overrides = {}) => ({
  name,
  description: `Description for ${name}`,
  theory_hours: "0",
  practice_hours: "12.5",
  contents: `Contents for ${name}`,
  ...overrides,
});

test("course curriculum requires at least one complete module", () => {
  assert.equal(coursePlanSchema.safeParse([
    { id: "1", ...validModule("Module one") },
  ]).success, true);
  assert.equal(coursePlanSchema.safeParse([
    { id: "1", ...validModule("Module one") },
    { ...validModule("Module two") },
  ]).success, true);
  assert.equal(coursePlanSchema.safeParse([]).success, false);
});

test("curriculum rejects negative, non-finite, and out-of-range hours", () => {
  for (const value of ["-0.01", "100000", "1.001", "NaN", "Infinity"]) {
    assert.equal(
      courseModuleCreateSchema.safeParse(validModule("Invalid", {
        theory_hours: value,
      })).success,
      false,
      `accepted invalid hours ${value}`,
    );
  }
  assert.equal(courseModuleCreateSchema.safeParse(
    validModule("Zero hours", { theory_hours: 0, practice_hours: "0.00" }),
  ).success, true);
});

test("module update rejects empty payloads and unknown fields", () => {
  assert.equal(courseModuleUpdateSchema.safeParse({}).success, false);
  assert.equal(
    courseModuleUpdateSchema.safeParse({ name: "Updated", extra: true }).success,
    false,
  );
});

test("curriculum rejects repeated module ids during replacement and reordering", () => {
  const repeated = [
    { id: "1", ...validModule("Module one") },
    { id: "1", ...validModule("Module two") },
  ];
  assert.equal(coursePlanSchema.safeParse(repeated).success, false);
});

test("course creation validates nested course and curriculum data", () => {
  const parsed = createCourseWithCurriculumSchema.safeParse({
    name: "Course with modules",
    modules: [validModule("Single module")],
  });
  assert.equal(parsed.success, true);
  assert.equal(createCourseWithCurriculumSchema.safeParse({
    name: "Course with modules",
    modules: [validModule("Module one"), validModule("Module two")],
  }).success, true);
  assert.equal(createCourseWithCurriculumSchema.safeParse({
    name: "Course without modules",
    modules: [],
  }).success, false);
  assert.equal(
    createCourseWithCurriculumSchema.safeParse({
      name: "Invalid course",
      modules: [
        validModule("Module one", { theory_hours: -1 }),
        validModule("Module two"),
      ],
    }).success,
    false,
  );
});

test("general course updates may omit a legacy empty curriculum", () => {
    const parsed = updateCourseWithCurriculumSchema.safeParse({
      name: "Updated legacy course",
      description: "Only general fields changed",
    });
    assert.equal(parsed.success, true);
    assert.equal("modules" in parsed.data, false);
});

test("incremental append accepts one or several complete modules", () => {
    assert.equal(appendCourseModulesSchema.safeParse({
      modules: [validModule("One new module")],
    }).success, true);
    assert.equal(appendCourseModulesSchema.safeParse({
      modules: [
        validModule("Module one"),
        validModule("Module two"),
      ],
    }).success, true);
    assert.equal(appendCourseModulesSchema.safeParse({ modules: [] }).success, false);
});

test("reordering permits a one-module plan but never an empty plan", () => {
    assert.equal(reorderCourseModulesSchema.safeParse({
      moduleIds: ["1"],
    }).success, true);
    assert.equal(reorderCourseModulesSchema.safeParse({
      moduleIds: [],
    }).success, false);
});

test("curriculum replacement accepts one module and rejects zero", () => {
    assert.equal(replaceCourseCurriculumSchema.safeParse({
      modules: [validModule("Only replacement module")],
    }).success, true);
    assert.equal(replaceCourseCurriculumSchema.safeParse({
      modules: [],
    }).success, false);
});

test("course curriculum schemas do not impose an arbitrary module maximum", () => {
  const manyModules = Array.from({ length: 501 }, (_, index) =>
    validModule(`Module ${index + 1}`),
  );
  assert.equal(createCourseWithCurriculumSchema.safeParse({
    name: "Course without an arbitrary module limit",
    modules: manyModules,
  }).success, true);
  assert.equal(appendCourseModulesSchema.safeParse({
    modules: manyModules,
  }).success, true);
  assert.equal(coursePlanSchema.safeParse(manyModules).success, true);
  assert.equal(reorderCourseModulesSchema.safeParse({
    moduleIds: manyModules.map((_, index) => String(index + 1)),
  }).success, true);
});
