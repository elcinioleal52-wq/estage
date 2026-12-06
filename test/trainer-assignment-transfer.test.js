import assert from "node:assert/strict";
import { test } from "node:test";
import trainerAssignmentDefinition from "../src/modules/trainer-assignments/index.js";
import { createResourceService } from "../src/services/resource.service.js";

const classId = "4";
const sourceTrainerId = "10";
const receivingTrainerId = "20";

function makeLesson(id, startsAt, trainerId = sourceTrainerId, overrides = {}) {
  const startsAtUtc = new Date(`${startsAt.replace(" ", "T")}Z`);
  return {
    id: String(id),
    class_id: classId,
    trainer_id: trainerId,
    title: `Lesson ${id}`,
    starts_at: startsAt,
    ends_at: new Date(startsAtUtc.getTime() + 60 * 60 * 1000).toISOString().slice(0, 19).replace("T", " "),
    location: "Room 1",
    status: "scheduled",
    ...overrides,
  };
}

function createFixture({
  lessons = [],
  assignments = [
    { class_id: classId, trainer_id: sourceTrainerId, assigned_at: "2026-01-01 08:00:00" },
    { class_id: classId, trainer_id: receivingTrainerId, assigned_at: "2026-01-01 08:00:00" },
  ],
  history = {
    attendance: [{ lesson_id: "101", status: "present" }],
    assessments: [{ id: "501", class_id: classId, title: "Assessment" }],
    results: [{ id: "601", assessment_id: "501", score: "18.00" }],
  },
  failOnUpdate = 0,
} = {}) {
  const state = {
    assignments: structuredClone(assignments),
    lessons: structuredClone(lessons),
    history: structuredClone(history),
  };
  const events = [];
  const statements = [];
  let updateCount = 0;
  let snapshot;

  function hasConflict(candidateId, sourceClassId, oldTrainerId) {
    const sources = state.lessons.filter((lesson) =>
      lesson.class_id === sourceClassId &&
      lesson.trainer_id === oldTrainerId &&
      !["cancelled", "suspended"].includes(lesson.status),
    );
    const candidateLessons = state.lessons.filter((lesson) =>
      lesson.trainer_id === candidateId &&
      !["cancelled", "suspended"].includes(lesson.status),
    );
    return sources.some((source) => candidateLessons.some((existing) =>
      existing.id !== source.id &&
      new Date(existing.starts_at) < new Date(source.ends_at) &&
      new Date(existing.ends_at) > new Date(source.starts_at),
    ));
  }

  const connection = {
    async beginTransaction() {
      snapshot = structuredClone(state);
      events.push("begin");
    },
    async commit() {
      events.push("commit");
    },
    async rollback() {
      state.assignments = snapshot.assignments;
      state.lessons = snapshot.lessons;
      state.history = snapshot.history;
      events.push("rollback");
    },
    release() {
      events.push("release");
    },
    async execute(sql, values = []) {
      statements.push(sql);
      if (sql.includes("SELECT id FROM classes")) return [[{ id: classId }], []];
      if (sql.includes("SELECT class_id, trainer_id FROM trainer_assignments")) {
        const found = state.assignments.some((assignment) =>
          assignment.class_id === String(values[0]) && assignment.trainer_id === String(values[1]),
        );
        return [found ? [{ class_id: values[0], trainer_id: values[1] }] : [], []];
      }
      if (sql.includes("SELECT id, starts_at, ends_at, status FROM lessons")) {
        return [state.lessons
          .filter((lesson) => lesson.class_id === String(values[0]) && lesson.trainer_id === String(values[1]))
          .sort((left, right) => left.starts_at.localeCompare(right.starts_at)), []];
      }
      if (sql.includes("SELECT ta.assigned_at") && sql.includes("assigned_in_time")) {
        const [oldTrainerId, assignmentClassId, targetTrainerId] = values.map(String);
        const assignment = state.assignments.find((item) =>
          item.class_id === assignmentClassId && item.trainer_id === targetTrainerId,
        );
        const earliestStart = state.lessons
          .filter((lesson) => lesson.class_id === assignmentClassId && lesson.trainer_id === oldTrainerId)
          .map((lesson) => lesson.starts_at)
          .sort()[0];
        return [assignment ? [{
          assigned_at: assignment.assigned_at,
          assigned_in_time: assignment.assigned_at <= earliestStart,
        }] : [], []];
      }
      if (sql.includes("SELECT is_active FROM trainers")) return [[{ is_active: 1 }], []];
      if (sql.includes("FROM lessons source")) {
        const conflict = hasConflict(String(values[0]), String(values[1]), String(values[2]));
        return [conflict ? [{ id: "999" }] : [], []];
      }
      if (sql.startsWith("UPDATE lessons SET trainer_id")) {
        updateCount += 1;
        if (updateCount === failOnUpdate) throw new Error("Injected transfer failure.");
        const [newTrainerId, lessonId, updateClassId, oldTrainerId] = values.map(String);
        const lesson = state.lessons.find((item) =>
          item.id === lessonId && item.class_id === updateClassId && item.trainer_id === oldTrainerId,
        );
        if (!lesson) return [{ affectedRows: 0 }, []];
        lesson.trainer_id = newTrainerId;
        events.push(`transfer:${lessonId}`);
        return [{ affectedRows: 1 }, []];
      }
      if (sql.startsWith("DELETE FROM trainer_assignments")) {
        if (state.lessons.some((lesson) =>
          lesson.class_id === String(values[0]) && lesson.trainer_id === String(values[1]),
        )) return [{ affectedRows: 0 }, []];
        const before = state.assignments.length;
        state.assignments = state.assignments.filter((item) =>
          item.class_id !== String(values[0]) || item.trainer_id !== String(values[1]),
        );
        events.push("delete-source-assignment");
        return [{ affectedRows: before - state.assignments.length }, []];
      }
      throw new Error(`Unexpected transaction SQL: ${sql}`);
    },
  };

  const pool = {
    async execute(sql, values = []) {
      if (sql.includes("information_schema.COLUMNS")) {
        return [[{ TABLE_NAME: "trainers", COLUMN_NAME: "is_active" }], []];
      }
      if (sql.includes("JOIN classes c") && sql.includes("JOIN trainers source")) {
        const assignment = state.assignments.find((item) =>
          item.class_id === String(values[0]) && item.trainer_id === String(values[1]),
        );
        return [assignment ? [{
          ...assignment,
          class_name: "Class Four",
          trainer_name: "Source Trainer",
        }] : [], []];
      }
      if (sql.includes("FROM lessons l") && sql.includes("module_name")) {
        return [state.lessons
          .filter((lesson) => lesson.class_id === String(values[0]) && lesson.trainer_id === String(values[1]))
          .sort((left, right) => left.starts_at.localeCompare(right.starts_at))
          .map((lesson) => ({ ...lesson, module_name: "Module A" })), []];
      }
      if (sql.includes("NOT EXISTS") && sql.includes("FROM trainer_assignments ta")) {
        const [candidateClassId, oldTrainerId, sourceTrainerIdParam] = values.map(String);
        const earliestStart = state.lessons
          .filter((lesson) => lesson.class_id === candidateClassId && lesson.trainer_id === sourceTrainerIdParam)
          .map((lesson) => lesson.starts_at)
          .sort()[0];
        const eligible = state.assignments.filter((assignment) =>
          assignment.class_id === candidateClassId &&
          assignment.trainer_id !== oldTrainerId &&
          assignment.assigned_at <= earliestStart &&
          !hasConflict(assignment.trainer_id, candidateClassId, sourceTrainerIdParam),
        );
        return [eligible.map((candidate) => ({
          id: candidate.trainer_id,
          name: `Trainer ${candidate.trainer_id}`,
          assigned_at: candidate.assigned_at,
        })), []];
      }
      throw new Error(`Unexpected pool SQL: ${sql}`);
    },
    async getConnection() {
      return connection;
    },
  };

  return {
    state,
    events,
    statements,
    service: createResourceService(pool, trainerAssignmentDefinition),
  };
}

test("transfer preview returns every affected lesson and only eligible conflict-free trainers", async () => {
  const first = makeLesson("101", "2027-01-01 09:00:00");
  const second = makeLesson("102", "2027-01-01 11:00:00");
  const conflict = makeLesson("201", "2027-01-01 11:30:00", "30");
  const fixture = createFixture({
    lessons: [first, second, conflict],
    assignments: [
      { class_id: classId, trainer_id: sourceTrainerId, assigned_at: "2026-01-01 08:00:00" },
      { class_id: classId, trainer_id: receivingTrainerId, assigned_at: "2026-01-01 08:00:00" },
      { class_id: classId, trainer_id: "30", assigned_at: "2026-01-01 08:00:00" },
      { class_id: classId, trainer_id: "40", assigned_at: "2027-01-02 08:00:00" },
    ],
  });

  const options = await fixture.service.getTrainerAssignmentTransferOptions({
    class_id: classId,
    trainer_id: sourceTrainerId,
  });

  assert.equal(options.assignment.class_name, "Class Four");
  assert.deepEqual(options.lessons.map((lesson) => lesson.id), ["101", "102"]);
  assert.deepEqual(options.candidates.map((candidate) => candidate.id), [receivingTrainerId]);
});

test("one lesson is transferred before the original assignment is deleted", async () => {
  const fixture = createFixture({ lessons: [makeLesson("101", "2027-01-01 09:00:00")] });

  const result = await fixture.service.transferAndDeleteTrainerAssignment(
    { class_id: classId, trainer_id: sourceTrainerId },
    receivingTrainerId,
  );

  assert.deepEqual(result, { deleted: true, transferred: 1 });
  assert.equal(fixture.state.lessons[0].trainer_id, receivingTrainerId);
  assert.equal(fixture.state.assignments.some((item) => item.trainer_id === sourceTrainerId), false);
  assert.ok(fixture.events.indexOf("transfer:101") < fixture.events.indexOf("delete-source-assignment"));
  assert.deepEqual(fixture.events.slice(-2), ["commit", "release"]);
});

test("multiple lessons transfer atomically without changing attendance or assessment history", async () => {
  const beforeHistory = {
    attendance: [{ lesson_id: "101", status: "present" }],
    assessments: [{ id: "501", class_id: classId, title: "Assessment" }],
    results: [{ id: "601", assessment_id: "501", score: "18.00" }],
  };
  const fixture = createFixture({
    lessons: [
      makeLesson("101", "2027-01-01 09:00:00"),
      makeLesson("102", "2027-01-01 11:00:00"),
    ],
    history: beforeHistory,
  });

  const result = await fixture.service.transferAndDeleteTrainerAssignment(
    { class_id: classId, trainer_id: sourceTrainerId },
    receivingTrainerId,
  );

  assert.equal(result.transferred, 2);
  assert.ok(fixture.state.lessons.every((lesson) => lesson.trainer_id === receivingTrainerId));
  assert.deepEqual(fixture.state.history, beforeHistory);
  assert.equal(fixture.statements.some((sql) => /^UPDATE (attendance|assessments|results)/.test(sql)), false);
  assert.ok(fixture.events.indexOf("transfer:102") < fixture.events.indexOf("delete-source-assignment"));
});

test("transfer rejects a trainer without an assignment to the class", async () => {
  const fixture = createFixture({
    lessons: [makeLesson("101", "2027-01-01 09:00:00")],
    assignments: [
      { class_id: classId, trainer_id: sourceTrainerId, assigned_at: "2026-01-01 08:00:00" },
    ],
  });
  const before = structuredClone(fixture.state);

  await assert.rejects(
    fixture.service.transferAndDeleteTrainerAssignment(
      { class_id: classId, trainer_id: sourceTrainerId },
      receivingTrainerId,
    ),
    { code: "TRAINER_NOT_ASSIGNED", status: 409 },
  );

  assert.deepEqual(fixture.state, before);
  assert.deepEqual(fixture.events.slice(-2), ["rollback", "release"]);
});

test("transfer rejects a receiving trainer assigned after the affected lessons", async () => {
  const fixture = createFixture({
    lessons: [makeLesson("101", "2027-01-01 09:00:00")],
    assignments: [
      { class_id: classId, trainer_id: sourceTrainerId, assigned_at: "2026-01-01 08:00:00" },
      { class_id: classId, trainer_id: receivingTrainerId, assigned_at: "2027-01-02 08:00:00" },
    ],
  });
  const before = structuredClone(fixture.state);

  await assert.rejects(
    fixture.service.transferAndDeleteTrainerAssignment(
      { class_id: classId, trainer_id: sourceTrainerId },
      receivingTrainerId,
    ),
    { code: "TRAINER_ASSIGNMENT_TOO_LATE", status: 409 },
  );

  assert.deepEqual(fixture.state, before);
  assert.deepEqual(fixture.events.slice(-2), ["rollback", "release"]);
});

test("transfer rejects an overlapping trainer schedule", async () => {
  const fixture = createFixture({
    lessons: [
      makeLesson("101", "2027-01-01 09:00:00"),
      makeLesson("201", "2027-01-01 09:30:00", receivingTrainerId),
    ],
  });
  const before = structuredClone(fixture.state);

  await assert.rejects(
    fixture.service.transferAndDeleteTrainerAssignment(
      { class_id: classId, trainer_id: sourceTrainerId },
      receivingTrainerId,
    ),
    { code: "TRAINER_SCHEDULE_CONFLICT", status: 409 },
  );

  assert.deepEqual(fixture.state, before);
  assert.deepEqual(fixture.events.slice(-2), ["rollback", "release"]);
});

test("failure during a multi-lesson transfer rolls back every lesson and keeps the assignment", async () => {
  const fixture = createFixture({
    lessons: [
      makeLesson("101", "2027-01-01 09:00:00"),
      makeLesson("102", "2027-01-01 11:00:00"),
    ],
    failOnUpdate: 2,
  });
  const before = structuredClone(fixture.state);

  await assert.rejects(
    fixture.service.transferAndDeleteTrainerAssignment(
      { class_id: classId, trainer_id: sourceTrainerId },
      receivingTrainerId,
    ),
    /Injected transfer failure/,
  );

  assert.deepEqual(fixture.state, before);
  assert.equal(fixture.events.includes("delete-source-assignment"), false);
  assert.deepEqual(fixture.events.slice(-2), ["rollback", "release"]);
});