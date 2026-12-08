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

test("account policy migration is parseable and does not infer trainer email links", async () => {
  const migration = await readFile(
    new URL("../database/migrations/005_account_policies.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);
  assert.ok(statements.length >= 8);
  assert.ok(statements.some((statement) =>
    statement.includes("trg_users_before_insert_account_policy"),
  ));
  assert.ok(statements.some((statement) =>
    statement.includes("trg_users_before_update_account_policy"),
  ));
  assert.doesNotMatch(migration, /\bJOIN\s+trainers\b/i);
  assert.doesNotMatch(migration, /\bMATCH.*email\b/i);
});

test("course module migration creates an ordered, non-negative curriculum table", async () => {
  const migration = await readFile(
    new URL("../database/migrations/006_course_modules.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);
  assert.equal(statements.length, 1);
  assert.match(statements[0], /CREATE TABLE course_modules/);
  assert.match(statements[0], /ENGINE=InnoDB/);
  assert.match(statements[0], /DEFAULT CHARSET=utf8mb4/);
  assert.match(statements[0], /FOREIGN KEY \(course_id\) REFERENCES courses \(id\)/);
  assert.match(statements[0], /UNIQUE KEY uq_course_modules_course_position \(course_id, position\)/);
  assert.match(statements[0], /CHECK \(theory_hours >= 0\)/);
  assert.match(statements[0], /CHECK \(practice_hours >= 0\)/);
});

test("academic workflow migration adds settings, publication history, and notifications", async () => {
  const migration = await readFile(
    new URL("../database/migrations/007_academic_workflows.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);
  assert.ok(statements.length >= 14);
  assert.match(migration, /CREATE TABLE assessment_types/);
  assert.match(migration, /CREATE TABLE academic_settings/);
  assert.match(migration, /CREATE TABLE result_corrections/);
  assert.match(migration, /CREATE TABLE notifications/);
  assert.match(migration, /trg_attendance_closed_lesson_before_update/);
  assert.match(migration, /trg_results_submission_before_update/);
});

test("attendance correction migration records immutable, justified history", async () => {
  const migration = await readFile(
    new URL("../database/migrations/016_attendance_correction_history.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);
  assert.equal(statements.length, 3);
  assert.match(statements[0], /CREATE TABLE attendance_corrections/);
  assert.match(statements[0], /FOREIGN KEY \(attendance_id\) REFERENCES attendance \(id\)/);
  assert.match(statements[0], /FOREIGN KEY \(changed_by\) REFERENCES users \(id\)/);
  assert.match(statements[0], /reason VARCHAR\(1000\) NOT NULL/);
  assert.match(migration, /trg_attendance_corrections_before_update/);
  assert.match(migration, /trg_attendance_corrections_before_delete/);
});

test("lesson curriculum migration associates training time with a module and type", async () => {
  const migration = await readFile(
    new URL("../database/migrations/008_lesson_curriculum.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);
  assert.equal(statements.length, 4);
  assert.match(migration, /ADD COLUMN module_id BIGINT UNSIGNED NULL/);
  assert.match(migration, /session_type ENUM\('theory', 'practice'\)/);
  assert.match(migration, /Lesson module must belong to the class course/);
});

test("safe archival migration preserves academic history and gates new relations", async () => {
  const migration = await readFile(
    new URL("../database/migrations/009_safe_archival.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.ok(statements.some((statement) => statement.includes("ADD COLUMN is_active")));
  assert.ok(statements.some((statement) => statement.includes("ADD COLUMN is_archived")));
  const correctionForeignKey = statements.find((statement) =>
    statement.includes("DROP FOREIGN KEY fk_result_corrections_result"),
  );
  assert.match(
    correctionForeignKey,
    /ADD CONSTRAINT fk_result_corrections_result_restrict/,
  );
  assert.match(migration, /fk_result_corrections_result[\s\S]*ON UPDATE RESTRICT ON DELETE RESTRICT/);
  assert.match(migration, /CREATE PROCEDURE assert_class_open/);
  assert.match(migration, /trg_classes_active_course_before_insert/);
  assert.match(migration, /trg_enrollments_active_student_before_insert/);
  assert.match(migration, /trg_assignments_active_trainer_before_insert/);
  assert.match(migration, /trg_course_modules_active_course_before_insert/);
  assert.doesNotMatch(migration, /ON DELETE CASCADE/i);
  assert.doesNotMatch(migration, /\bDELETE\s+FROM\b/i);
});

test("enrollment migration preserves snapshots and confirmed-only capacity", async () => {
  const migration = await readFile(
    new URL("../database/migrations/010_enrollment_states_academic_records.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.ok(statements.length > 10);
  assert.match(migration, /ALTER TABLE enrollments[\s\S]*MODIFY COLUMN status ENUM[\s\S]*pending[\s\S]*confirmed[\s\S]*cancelled[\s\S]*completed[\s\S]*deserted/s);
  assert.match(migration, /WHERE status = 'enrolled'/);
  assert.match(migration, /CREATE TABLE student_academic_records/);
  assert.match(migration, /UNIQUE KEY uq_student_academic_records_enrollment \(enrollment_id\)/);
  assert.doesNotMatch(migration, /ADD COLUMN student_academic_record_id/i);
  assert.doesNotMatch(migration, /AFTER INSERT[\s\S]*UPDATE enrollments/i);
  assert.match(migration, /trg_enrollments_academic_record_after_insert[\s\S]*INSERT INTO student_academic_records[\s\S]*NEW\.id/i);
  assert.match(migration, /SELECT COUNT\(\*\)[\s\S]*e\.status = 'confirmed'/);
  assert.match(migration, /validate_confirmed_enrollment_capacity/);
  assert.match(migration, /Historical confirmed enrollments exceed class capacity/);
  assert.match(migration, /NEW\.status <> 'pending'/);
  assert.match(migration, /OLD\.status = 'confirmed'/);
  assert.match(migration, /NEW\.status <> 'confirmed'/);
});

test("waiting-list migration defines reservations, history, and ordered offers", async () => {
  const migration = await readFile(
    new URL("../database/migrations/011_waitlist.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.ok(statements.length > 10);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS waitlist_entries/);
  assert.match(migration, /UNIQUE KEY uq_waitlist_class_student \(class_id, student_id\)/);
  assert.match(migration, /ENUM\('waiting', 'offered', 'accepted', 'rejected', 'withdrawn'\)/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS waitlist_history/);
  assert.match(migration, /reserved_waitlist_count/);
  assert.match(migration, /CREATE PROCEDURE offer_next_waitlist_candidate/);
  assert.match(migration, /ORDER BY entered_at, id/);
  assert.match(migration, /trg_enrollments_waitlist_release_after_update/);
  assert.match(migration, /ensure_waitlist_reservation_schema/);
  assert.doesNotMatch(migration, /FROM waitlist_entries\s+WHERE class_id = NEW\.class_id\s+FOR UPDATE/);
  assert.doesNotMatch(migration, /CREATE TRIGGER trg_waitlist_entry_after_update/);
});

test("recurring schedule migration preserves rooms and protects session room reservations", async () => {
  const migration = await readFile(
    new URL("../database/migrations/012_recurring_schedules_and_rooms.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);
  assert.ok(statements.length >= 15);
  assert.match(migration, /CREATE TABLE rooms/);
  assert.match(migration, /CREATE TABLE recurring_schedules/);
  assert.match(migration, /CREATE TABLE recurring_schedule_days/);
  assert.match(migration, /ADD COLUMN room_id BIGINT UNSIGNED NULL/);
  assert.match(migration, /recurring_schedule_id, scheduled_on/);
  assert.match(migration, /Lesson must fit within one institutional shift/);
  assert.match(migration, /Room schedule conflict/);
  assert.match(migration, /FOR UPDATE/);
  assert.match(migration, /ON DELETE RESTRICT/);
  assert.doesNotMatch(migration, /DROP TABLE|DELETE FROM lessons/i);
});

test("conclusion transaction updates the enrollment and preserve academic history", async () => {
  const service = await readFile(
    new URL("../src/services/academic.service.js", import.meta.url),
    "utf8",
  );
  const migration = await readFile(
    new URL("../database/migrations/010_enrollment_states_academic_records.sql", import.meta.url),
    "utf8",
  );
  const initialSchema = await readFile(
    new URL("../database/migrations/001_initial_schema.sql", import.meta.url),
    "utf8",
  );

  assert.match(service, /INSERT INTO course_conclusions[\s\S]*UPDATE enrollments SET status = 'completed'/);
  assert.match(initialSchema, /UNIQUE KEY uq_enrollments_class_student \(class_id, student_id\)/);
  assert.match(migration, /CREATE TABLE student_academic_records/);
  assert.match(migration, /Preserves the original student profile records|Preserves the original|preserv/i);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|DATABASE)\b/i);
  assert.doesNotMatch(migration, /\bDELETE\s+FROM\s+(students|enrollments)\b/i);
});

test("financial migration is additive and protects plan and payment history", async () => {
  const migration = await readFile(
    new URL("../database/migrations/013_financial_management.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.ok(statements.length >= 30);
  for (const table of [
    "financial_settings",
    "enrollment_financial_plans",
    "financial_installments",
    "financial_payments",
    "financial_allocations",
    "financial_reversals",
    "financial_receipts",
    "financial_audit_log",
  ]) {
    assert.ok(
      statements.some((statement) => statement.startsWith(`CREATE TABLE ${table} (`)),
      `missing table ${table}`,
    );
  }
  assert.match(migration, /MODIFY COLUMN price DECIMAL\(13,2\) UNSIGNED NOT NULL/);
  assert.match(migration, /is_migration_backfill BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(migration, /is_migration_backfill[\s\S]*TRUE/);
  assert.match(migration, /fk_enrollment_financial_plans_enrollment[\s\S]*ON UPDATE RESTRICT ON DELETE CASCADE/);
  assert.match(migration, /fk_financial_installments_plan[\s\S]*ON UPDATE RESTRICT ON DELETE CASCADE/);
  assert.match(migration, /Calculated enrollment plan exceeds the supported financial amount/);
  assert.match(migration, /trg_enrollment_financial_plans_before_update/);
  assert.match(migration, /trg_financial_payments_before_delete/);
  assert.match(migration, /trg_financial_allocations_before_delete/);
  assert.match(migration, /trg_financial_reversals_before_delete/);
  assert.match(migration, /trg_financial_receipts_before_delete/);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|DATABASE)\b/i);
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

test("historical financial regularization preserves immutable snapshots and requires explicit permission", async () => {
  const migration = await readFile(
    new URL("../database/migrations/014_financial_backfill_regularization.sql", import.meta.url),
    "utf8",
  );
  const service = await readFile(
    new URL("../src/services/finance.service.js", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.ok(statements.length >= 10);
  assert.match(migration, /CREATE TABLE financial_user_permissions/);
  assert.match(service, /financial\.backfill\.regularize/);
  assert.match(migration, /CREATE TABLE financial_plan_regularizations/);
  assert.match(migration, /original_plan JSON NOT NULL/);
  assert.match(migration, /original_installment JSON NOT NULL/);
  assert.match(migration, /trg_financial_plan_regularizations_before_delete/);
  assert.match(migration, /OLD\.is_migration_backfill = TRUE/);
  assert.match(migration, /NEW\.is_migration_backfill = TRUE/);
  assert.match(migration, /v_has_payments = 1 OR v_has_receipts = 1/);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|DATABASE)\b/i);
});

test("login lock migration stores keyed account and source hashes for persistent counters", async () => {
  const migration = await readFile(
    new URL("../database/migrations/015_login_attempt_buckets.sql", import.meta.url),
    "utf8",
  );
  const statements = parseSqlStatements(migration);

  assert.equal(statements.length, 1);
  assert.match(migration, /CREATE TABLE login_attempt_buckets/);
  assert.match(migration, /bucket_type ENUM\('account_source', 'source'\)/);
  assert.match(migration, /identity_hash BINARY\(32\)/);
  assert.match(migration, /source_hash BINARY\(32\)/);
  assert.match(migration, /PRIMARY KEY \(bucket_type, identity_hash, source_hash\)/);
  assert.match(migration, /attempt_count SMALLINT UNSIGNED/);
  assert.match(migration, /locked_until_ms BIGINT UNSIGNED/);
  assert.doesNotMatch(migration, /email|password|ip_address/i);
  assert.doesNotMatch(migration, /DROP\s+(TABLE|DATABASE)/i);
});
