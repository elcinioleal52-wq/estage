# Account policy migration recovery

The migration runner acquires a database lock, but MariaDB DDL uses implicit
commits and migrations are not atomic. Migration 005 is therefore not retried
automatically inside a transaction.

Before applying migration 005, create a database backup and run:

```sh
npm run db:migrate
npm run db:check-account-policy
```

The check command is read-only. It reports the account counts, required columns,
triggers and foreign key.

If migration 005 fails:

1. Stop all migration and application processes.
2. Run `npm run db:migrate` again. Migration 005 checks current schema state,
   recreates both policy triggers, and only adds indexes or foreign keys that
   are absent.
3. Run `npm run db:check-account-policy`.
4. Resolve only reported `trainerAccountsWithoutRecord`,
   `duplicateTrainerAssociations`, account counts or schema differences.
   The checker verifies the exact `trainer_id` column and index definitions,
   plus the foreign-key target and referential actions. If migration 005 finds
   an object with the expected name but a different definition, it stops rather
   than treating that object as valid. Inspect the object and data, back up the
   database, and correct the conflict before retrying; do not drop or rename an
   object based only on its name.
5. Do not infer trainer associations from email addresses. Assign each trainer
   account explicitly through account management after verifying the trainer
   record.

The migration runner will not write `005_account_policies.sql` to
`schema_migrations` until every statement in the file succeeds. A partial run
can therefore be resumed with `npm run db:migrate`, provided no manual schema
changes conflict with the existing object names.
