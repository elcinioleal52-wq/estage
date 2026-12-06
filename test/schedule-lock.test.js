import assert from "node:assert/strict";
import { test } from "node:test";
import { acquireScheduleLock, scheduleLockName } from "../src/services/schedule-lock.js";

function poolFor({ acquired = 1, failAcquire = false, failRelease = false } = {}) {
  const calls = [];
  const state = { returned: 0, destroyed: 0 };
  const connection = {
    async execute(sql, values) {
      calls.push({ sql, values });
      if (sql.includes("GET_LOCK")) {
        if (failAcquire) throw new Error("GET_LOCK transport failure");
        return [[{ acquired }], []];
      }
      if (sql.includes("RELEASE_LOCK")) {
        if (failRelease) throw new Error("RELEASE_LOCK transport failure");
        return [[{ released: 1 }], []];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() { state.returned += 1; },
    destroy() { state.destroyed += 1; },
  };
  return { pool: { async getConnection() { return connection; } }, calls, state };
}

test("schedule lock uses one pooled connection and releases it exactly once", async () => {
  const fixture = poolFor();
  const lease = await acquireScheduleLock(fixture.pool);

  assert.equal(lease.connection !== undefined, true);
  assert.equal(fixture.calls[0].sql, "SELECT GET_LOCK(?, 30) AS acquired");
  assert.deepEqual(fixture.calls[0].values, [scheduleLockName]);
  await lease.release();
  await lease.release();

  assert.equal(fixture.calls.length, 2);
  assert.equal(fixture.calls[1].sql, "SELECT RELEASE_LOCK(?)");
  assert.equal(fixture.state.returned, 1);
  assert.equal(fixture.state.destroyed, 0);
});

test("schedule lock timeout destroys the connection and reports 503", async () => {
  const fixture = poolFor({ acquired: 0 });

  await assert.rejects(acquireScheduleLock(fixture.pool), {
    status: 503,
    code: "SCHEDULE_LOCK_TIMEOUT",
  });
  assert.equal(fixture.state.returned, 0);
  assert.equal(fixture.state.destroyed, 1);
});

test("uncertain lock acquisition destroys the connection", async () => {
  const fixture = poolFor({ failAcquire: true });

  await assert.rejects(acquireScheduleLock(fixture.pool), /GET_LOCK transport failure/);
  assert.equal(fixture.state.returned, 0);
  assert.equal(fixture.state.destroyed, 1);
});

test("failed lock release destroys the session so a server lock cannot leak into the pool", async () => {
  const fixture = poolFor({ failRelease: true });
  const lease = await acquireScheduleLock(fixture.pool);

  await assert.rejects(lease.release(), /RELEASE_LOCK transport failure/);
  await lease.release();

  assert.equal(fixture.state.returned, 0);
  assert.equal(fixture.state.destroyed, 1);
});
