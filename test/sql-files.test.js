import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parseSqlStatements } from "../src/database/sql-files.js";
import { assertSupportedServerVersion } from "../src/database/sql-runner.js";

test("SQL parser keeps trigger bodies intact across DELIMITER directives", async () => {
  const migration = await readFile(
    new URL("../database/migrations/002_academic_integrity.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.equal(statements.length, 22);
  assert.match(statements[0], /^CREATE PROCEDURE assert_class_open/);
  assert.match(statements.at(-1), /^CREATE TRIGGER trg_results_before_delete/);
  assert.match(statements[0], /SIGNAL SQLSTATE '45000'/);
});

test("initial schema contains all ten domain tables", async () => {
  const schema = await readFile(
    new URL("../database/migrations/001_initial_schema.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(schema);

  assert.equal(statements.length, 10);
  for (const table of [
    "courses",
    "trainers",
    "students",
    "classes",
    "enrollments",
    "trainer_assignments",
    "lessons",
    "attendance",
    "assessments",
    "results",
  ]) {
    assert.ok(
      statements.some((statement) =>
        statement.startsWith(`CREATE TABLE ${table} (`),
      ),
      `missing table ${table}`,
    );
  }
});

test("SQL parser rejects files with an unterminated statement", () => {
  assert.throws(
    () => parseSqlStatements("CREATE TABLE example (id INT)"),
    /unterminated statement/,
  );
});

test("database version guard handles MariaDB compatibility prefixes", () => {
  assert.doesNotThrow(() =>
    assertSupportedServerVersion("5.5.5-10.11.8-MariaDB"),
  );
  assert.doesNotThrow(() => assertSupportedServerVersion("8.0.16"));
  assert.throws(
    () => assertSupportedServerVersion("8.0.15"),
    /MySQL 8\.0\.16\+ or MariaDB 10\.6\+/,
  );
});
