import assert from "node:assert/strict";
import { test } from "node:test";
import { pedagogicalPolicy } from "../src/routes/resource.routes.js";

function evaluate(table, role, method) {
  let error = null;
  let continued = false;
  pedagogicalPolicy(table)(
    { authUser: { role }, method },
    {},
    (value) => {
      error = value ?? null;
      continued = !value;
    },
  );
  return { error, continued };
}

test("trainer can consult assessment definitions but cannot manage them", () => {
  assert.equal(evaluate("assessments", "trainer", "GET").continued, true);
  for (const method of ["POST", "PATCH", "DELETE"]) {
    const result = evaluate("assessments", "trainer", method);
    assert.equal(result.error?.status, 403, `${method} is rejected`);
    assert.equal(result.error?.code, "FORBIDDEN");
  }
});

test("admin cannot perform academic writes while the operator can", () => {
  assert.equal(evaluate("classes", "admin", "POST").error?.status, 403);
  assert.equal(evaluate("classes", "institution_staff", "POST").continued, true);
});

test("only the institution operator can manage assessment definitions", () => {
  for (const role of ["admin", "trainer"]) {
    assert.equal(evaluate("assessments", role, "GET").continued, true);
    for (const method of ["POST", "PATCH", "DELETE"]) {
      assert.equal(evaluate("assessments", role, method).error?.status, 403, `${role} ${method}`);
    }
  }
  assert.equal(evaluate("assessments", "institution_staff", "GET").continued, true);
  for (const method of ["POST", "PATCH", "DELETE"]) {
    assert.equal(evaluate("assessments", "institution_staff", method).continued, true);
  }
});

test("attendance writes only use the controlled session sheet; results stay trainer-managed", () => {
  for (const role of ["admin", "institution_staff", "trainer"]) {
    assert.equal(evaluate("attendance", role, "GET").continued, true);
    for (const method of ["POST", "PATCH", "DELETE"]) {
      assert.equal(evaluate("attendance", role, method).error?.status, 403, `${role} ${method}`);
    }
  }
  for (const table of ["results"]) {
    for (const role of ["admin", "institution_staff"]) {
      assert.equal(evaluate(table, role, "GET").continued, true);
      for (const method of ["POST", "PATCH", "DELETE"]) {
        assert.equal(evaluate(table, role, method).error?.status, 403, `${role} ${table} ${method}`);
      }
    }
    assert.equal(evaluate(table, "trainer", "GET").continued, true);
    assert.equal(evaluate(table, "trainer", "POST").continued, true);
    assert.equal(evaluate(table, "trainer", "PATCH").continued, true);
    assert.equal(evaluate(table, "trainer", "DELETE").error?.status, 403);
  }
});

test("trainers cannot manage lesson records while the operator can", () => {
  assert.equal(evaluate("lessons", "trainer", "GET").continued, true);
  for (const method of ["POST", "PATCH", "DELETE"]) {
    assert.equal(evaluate("lessons", "trainer", method).error?.status, 403);
  }
  assert.equal(evaluate("lessons", "institution_staff", "POST").continued, true);
  assert.equal(evaluate("lessons", "admin", "POST").error?.status, 403);
});
