import assert from "node:assert/strict";
import { test } from "node:test";
import { errorHandler } from "../src/middlewares/error-handler.js";

test("unexpected database errors are logged with technical cause and request id", () => {
  const logged = [];
  const originalError = console.error;
  const responseBody = {};
  let responseStatus;
  console.error = (message) => logged.push(message);
  try {
    errorHandler(
      {
        code: "ER_BAD_FIELD_ERROR",
        errno: 1054,
        sqlState: "42S22",
        message: "Unknown column 'courses.is_active' in 'where clause'",
      },
      {
        id: "request-123",
        method: "GET",
        baseUrl: "",
        route: { path: "/:courseId" },
        path: "/api/courses/123",
        originalUrl: "/api/courses/123?access_token=must-not-be-logged",
      },
      {
        headersSent: false,
        status(status) {
          responseStatus = status;
          return this;
        },
        json(body) {
          Object.assign(responseBody, body);
        },
      },
      () => {},
    );
  } finally {
    console.error = originalError;
  }

  assert.equal(responseStatus, 500);
  assert.equal(responseBody.error.code, "INTERNAL_SERVER_ERROR");
  assert.doesNotMatch(logged[0], /must-not-be-logged/);
  assert.deepEqual(JSON.parse(logged[0]), {
    message: "Unhandled application error.",
    requestId: "request-123",
    operation: "GET /api/courses/:id",
    code: "ER_BAD_FIELD_ERROR",
    errno: 1054,
    sqlState: "42S22",
    error: "Unknown column 'courses.is_active' in 'where clause'",
    missingColumn: "courses.is_active",
    tableOrAlias: "courses",
    columnName: "is_active",
  });
});

test("duplicate-key logging does not reveal the conflicting value", () => {
  const logged = [];
  const originalError = console.error;
  console.error = (message) => logged.push(message);
  try {
    errorHandler(
      {
        code: "ER_DUP_ENTRY",
        message: "Duplicate entry 'private@example.invalid' for key 'uq_users_email'",
      },
      {
        id: "request-456",
        method: "POST",
        baseUrl: "",
        route: { path: "/" },
        path: "/api/users",
      },
      {
        headersSent: false,
        status() {
          return this;
        },
        json() {},
      },
      () => {},
    );
  } finally {
    console.error = originalError;
  }

  assert.doesNotMatch(logged[0], /private@example\.invalid/);
  assert.match(logged[0], /Duplicate entry\./);
});
