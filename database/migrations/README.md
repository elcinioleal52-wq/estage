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
