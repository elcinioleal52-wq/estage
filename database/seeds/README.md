# Seeds

Run fictional development/demo data after migrations with `npm run db:seed`.
The runner stores checksums in `demo_seeds` and executes each seed file and its
ledger row in one transaction. Re-running a recorded seed is a no-op; changed
seed files are refused to avoid silently modifying existing data.

Demo rows use reserved high numeric IDs. Run seeds only in a development or
test database; a conflicting existing ID causes the transaction to fail
without overwriting the row.
