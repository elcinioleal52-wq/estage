import assert from "node:assert/strict";
import { test } from "node:test";
import { createScheduleService, validateSchedule, validateShift } from "../src/services/schedule.service.js";

test("the three institutional shifts accept flexible session durations", () => {
  for (const [start, end] of [["08:00", "08:45"], ["11:00", "12:00"], ["13:15", "16:30"], ["18:00", "21:45"]]) {
    assert.doesNotThrow(() => validateShift(start, end));
  }
});

test("schedule validation rejects durations outside one shift and malformed times", () => {
  for (const [start, end] of [["07:59", "09:00"], ["11:00", "13:00"], ["12:30", "13:30"], ["21:00", "22:01"], ["10:00", "09:59"], ["24:00", "24:30"]]) {
    assert.throws(() => validateShift(start, end), { status: 400 });
  }
});

test("schedule days require at least one distinct ISO weekday, including Sunday", () => {
  const base = { class_id: "1", module_id: "2", session_type: "theory", trainer_id: "3", room_id: "4", starts_at: "18:00", ends_at: "22:00" };
  assert.doesNotThrow(() => validateSchedule({ ...base, days: [7] }));
  assert.throws(() => validateSchedule({ ...base, days: [] }), { status: 400 });
  assert.throws(() => validateSchedule({ ...base, days: [1, 1] }), { status: 400 });
});

test("schedule directory denies trainer access to recurring templates", async () => {
  const service = createScheduleService({ execute: async () => { throw new Error("query must not run"); } });
  await assert.rejects(service.list({ role: "trainer" }), { status: 403, code: "FORBIDDEN" });
});

function failedScheduleCreatePool({ failRollback = false } = {}) {
  const events = [];
  const state = { returned: 0, destroyed: 0 };
  const connection = {
    async execute(sql) {
      if (sql.includes("GET_LOCK")) return [[{ acquired: 1 }], []];
      if (sql.includes("RELEASE_LOCK")) return [[{ released: 1 }], []];
      if (sql.includes("SELECT c.id AS class_id")) return [[], []];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    async beginTransaction() { events.push("begin"); },
    async commit() { events.push("commit"); },
    async rollback() {
      events.push("rollback");
      if (failRollback) throw new Error("rollback transport failure");
    },
    release() { state.returned += 1; },
    destroy() { state.destroyed += 1; },
  };
  return { pool: { async getConnection() { return connection; } }, events, state };
}

const validSchedule = {
  class_id: "1", module_id: "2", session_type: "theory", trainer_id: "3", room_id: "4",
  days: [1], starts_at: "08:00", ends_at: "09:00",
};

test("schedule creation rolls back and releases its advisory lock after validation errors", async () => {
  const fixture = failedScheduleCreatePool();
  const service = createScheduleService(fixture.pool);

  await assert.rejects(service.create(validSchedule, { id: "9", role: "institution_staff" }), {
    status: 404,
    code: "INVALID_SCHEDULE_REFERENCE",
  });
  assert.deepEqual(fixture.events, ["begin", "rollback"]);
  assert.equal(fixture.state.returned, 1);
  assert.equal(fixture.state.destroyed, 0);
});

test("schedule creation destroys its connection if rollback fails", async () => {
  const fixture = failedScheduleCreatePool({ failRollback: true });
  const service = createScheduleService(fixture.pool);

  await assert.rejects(service.create(validSchedule, { id: "9", role: "institution_staff" }), {
    status: 404,
    code: "INVALID_SCHEDULE_REFERENCE",
  });
  assert.deepEqual(fixture.events, ["begin", "rollback"]);
  assert.equal(fixture.state.returned, 0);
  assert.equal(fixture.state.destroyed, 1);
});
