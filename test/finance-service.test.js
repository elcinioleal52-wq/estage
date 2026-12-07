import assert from "node:assert/strict";
import { test } from "node:test";
import { createFinanceService } from "../src/services/finance.service.js";

const admin = { id: "1", role: "admin" };
const operator = { id: "2", role: "institution_staff" };
const trainer = { id: "3", role: "trainer" };

test("financial service preserves configuration and operations role boundaries", async () => {
  const pool = {
    execute() {
      assert.fail("unauthorized requests must be rejected before database access");
    },
    getConnection() {
      assert.fail("unauthorized requests must be rejected before database access");
    },
  };
  const service = createFinanceService(pool);

  assert.throws(() => service.getSettings(operator), { status: 403 });
  assert.throws(() => service.updateSettings({}, operator), { status: 403 });
  assert.throws(() => service.listCourses(operator), { status: 403 });
  await assert.rejects(service.listHistoricalPlans(admin), { status: 403 });
  await assert.rejects(service.listHistoricalPlans(trainer), { status: 403 });
  assert.throws(
    () => service.regularizeHistoricalPlan("1", {}, admin),
    { status: 403 },
  );
  assert.throws(
    () => service.regularizeHistoricalPlan("1", {}, trainer),
    { status: 403 },
  );
  assert.throws(() => service.listClasses(admin), { status: 403 });
  assert.throws(() => service.updateClassPrice("1", {}, admin), { status: 403 });
  await assert.rejects(service.report({}, trainer), { status: 403 });
  await assert.rejects(service.getEnrollment("1", trainer), { status: 403 });
  assert.throws(() => service.updatePlan("1", {}, trainer), { status: 403 });
  assert.throws(() => service.recordPayment("1", {}, trainer), { status: 403 });
  assert.throws(() => service.reversePayment("1", {}, admin), { status: 403 });
  assert.throws(() => service.issueReceipt("1", trainer), { status: 403 });
});

function settingsPool({ failAudit = false, failRollback = false } = {}) {
  const calls = [];
  const connection = {
    async beginTransaction() {
      calls.push("begin");
    },
    async execute(sql, values) {
      calls.push({ sql, values });
      if (failAudit && sql.includes("financial_audit_log")) {
        throw new Error("audit insert failed");
      }
      if (sql.includes("SELECT installment_rate")) {
        return [[{ installment_rate: "0.000000", maximum_installments: 1 }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
    async commit() {
      calls.push("commit");
    },
    async rollback() {
      calls.push("rollback");
      if (failRollback) throw new Error("rollback failed");
    },
    release() {
      calls.push("release");
    },
    destroy() {
      calls.push("destroy");
    },
  };
  return {
    calls,
    pool: {
      async getConnection() {
        return connection;
      },
    },
  };
}

test("financial transactions commit and release their connection on success", async () => {
  const { calls, pool } = settingsPool();
  const result = await createFinanceService(pool).updateSettings({
    installment_rate_percentage: "10",
    maximum_installments: 3,
    reason: "Approved test setting",
  }, admin);

  assert.equal(result.maximum_installments, 3);
  assert.deepEqual(calls.filter((call) => typeof call === "string"), [
    "begin",
    "commit",
    "release",
  ]);
});

test("financial transactions roll back and release after an operation exception", async () => {
  const { calls, pool } = settingsPool({ failAudit: true });

  await assert.rejects(
    createFinanceService(pool).updateSettings({
      installment_rate_percentage: "10",
      maximum_installments: 3,
      reason: "Approved test setting",
    }, admin),
    /audit insert failed/,
  );
  assert.deepEqual(calls.filter((call) => typeof call === "string"), [
    "begin",
    "rollback",
    "release",
  ]);
});

test("a connection is destroyed instead of reused when rollback fails", async () => {
  const { calls, pool } = settingsPool({ failAudit: true, failRollback: true });

  await assert.rejects(
    createFinanceService(pool).updateSettings({
      installment_rate_percentage: "10",
      maximum_installments: 3,
      reason: "Approved test setting",
    }, admin),
    (error) => error.message === "audit insert failed" && error.rollbackError.message === "rollback failed",
  );
  assert.deepEqual(calls.filter((call) => typeof call === "string"), [
    "begin",
    "rollback",
    "destroy",
  ]);
});
