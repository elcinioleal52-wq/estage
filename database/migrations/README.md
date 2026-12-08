# Migrations

SQL migrations are forward-only, numbered files. Apply them with
`npm run db:migrate`; the runner verifies MySQL/MariaDB version, serializes
concurrent runs with a database advisory lock, records SHA-256 checksums, and
refuses to re-run a file whose contents changed.

MySQL/MariaDB DDL implicitly commits; a migration is not a transaction. The
runner never drops or rewrites tables and stops on the first SQL error. If a
migration fails partway through, inspect the database and correct the migration
state manually before trying again; do not assume automatic rollback.

Supported versions are MySQL 8.0.16+ and MariaDB 10.6+. Migrations must only
target the database selected by the configured connection. Configure `.env`
before running a migration; the runner never creates or drops a database.

The migration runner has no rollback command. The course-module migration is
additive and does not populate existing courses with invented curriculum data.

Migration `007_academic_workflows.sql` adds academic workflow states, configurable
assessment types and passing settings, correction history, conclusions and internal
notifications. Existing academic records remain intact.

Before applying `009_safe_archival.sql`, create and verify a restorable backup.
It adds archival flags and replaces the result-correction FK with `RESTRICT`;
the migration must be applied explicitly after the backup is available.

Migration `010_enrollment_states_academic_records.sql` implements the approved
enrollment lifecycle, maps legacy `enrolled` records to `confirmed`, creates
one academic learner snapshot per existing or new enrollment, and makes
confirmed enrollments the only state that consumes class capacity. Existing
student records and enrollment history remain preserved.

Migration `011_waitlist.sql` adds waiting-list entries, provisional offers,
auditable state history and a reserved-vacancy counter. The migration replaces
the enrollment capacity triggers to account for temporary reservations.

Migration `012_recurring_schedules_and_rooms.sql` adds the room directory,
recurring weekday schedules and links sessions to rooms and generated schedule
dates. It imports legacy room names from existing class/session locations,
preserves session rows, and adds database-side shift and same-room overlap
checks. Session generation remains explicit and requires a caller-supplied
inclusive date range.

Migration `015_login_attempt_buckets.sql` adds persistent, pseudonymized login
failure counters keyed by account identity and source plus an independent
per-source request bucket. It stores HMAC digests, not email addresses or IP
addresses, and allows concurrent updates to be serialized by the application.

Migration `016_attendance_correction_history.sql` adds immutable, justified
attendance-correction history. It records only changes made after the migration;
it does not invent a history for earlier attendance records.

Migration 010 or 011 must never be re-applied directly after a partial failure.
The checksum runner records a migration only after every SQL statement succeeds.
If DDL executed without a checksum record, create a backup, inspect
`schema_migrations` and the affected tables/triggers, correct the partial state
manually, and resume using the same tested migration file. Do not edit an
already recorded migration checksum or use destructive reset commands.
