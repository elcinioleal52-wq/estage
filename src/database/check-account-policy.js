import { createDatabasePool } from "./pool.js";

const pool = createDatabasePool();

try {
  const checks = {};
  const [adminRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'admin'",
  );
  const [activeAdminRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'admin' AND is_active = 1",
  );
  const [staffRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'institution_staff'",
  );
  const [trainerWithoutRecord] = await pool.execute(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'trainer' AND trainer_id IS NULL",
  );
  const [duplicateTrainerRows] = await pool.execute(
    "SELECT COUNT(*) AS total FROM (SELECT trainer_id FROM users WHERE trainer_id IS NOT NULL GROUP BY trainer_id HAVING COUNT(*) > 1) duplicates",
  );
  const [columns] = await pool.execute(
    `SELECT column_name, data_type, column_type, is_nullable, column_default
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND table_name = 'users'
       AND column_name IN ('trainer_id', 'auth_version')`,
  );
  const [triggers] = await pool.execute(
    `SELECT trigger_name FROM information_schema.triggers
     WHERE trigger_schema = DATABASE()
       AND trigger_name IN ('trg_users_before_insert_account_policy', 'trg_users_before_update_account_policy')`,
  );
  const [foreignKeys] = await pool.execute(
    `SELECT constraint_name FROM information_schema.table_constraints
     WHERE constraint_schema = DATABASE()
       AND table_name = 'users'
       AND constraint_name = 'fk_users_trainer'
       AND constraint_type = 'FOREIGN KEY'`,
  );
  const [trainerUniqueIndex] = await pool.execute(
    `SELECT COUNT(*) AS parts,
            SUM(CASE WHEN seq_in_index = 1 AND column_name = 'trainer_id'
                          AND non_unique = 0 THEN 1 ELSE 0 END) AS expected_parts
     FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = 'users'
       AND index_name = 'uq_users_trainer_id'`,
  );
  const [trainerLookupIndex] = await pool.execute(
    `SELECT COUNT(*) AS parts,
            SUM(CASE WHEN seq_in_index = 1 AND column_name = 'trainer_id'
                          AND non_unique = 1 THEN 1 ELSE 0 END) AS expected_parts
     FROM information_schema.statistics
     WHERE table_schema = DATABASE() AND table_name = 'users'
       AND index_name = 'idx_users_trainer_id'`,
  );
  const [trainerForeignKey] = await pool.execute(
    `SELECT COUNT(*) AS parts,
            SUM(CASE WHEN column_name = 'trainer_id'
                          AND referenced_table_schema = DATABASE()
                          AND referenced_table_name = 'trainers'
                          AND referenced_column_name = 'id'
                     THEN 1 ELSE 0 END) AS expected_parts
     FROM information_schema.key_column_usage
     WHERE constraint_schema = DATABASE() AND table_name = 'users'
       AND constraint_name = 'fk_users_trainer'`,
  );
  const [foreignKeyActions] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM information_schema.referential_constraints
     WHERE constraint_schema = DATABASE() AND table_name = 'users'
       AND constraint_name = 'fk_users_trainer'
       AND update_rule = 'CASCADE' AND delete_rule = 'RESTRICT'`,
  );

  checks.adminCount = Number(adminRows[0].total);
  checks.activeAdminCount = Number(activeAdminRows[0].total);
  checks.institutionStaffCount = Number(staffRows[0].total);
  checks.trainerAccountsWithoutRecord = Number(trainerWithoutRecord[0].total);
  checks.duplicateTrainerAssociations = Number(duplicateTrainerRows[0].total);
  const trainerIdColumn = columns.find((row) => row.column_name === "trainer_id");
  const authVersionColumn = columns.find(
    (row) => row.column_name === "auth_version",
  );
  checks.requiredColumns =
    trainerIdColumn?.data_type === "bigint" &&
    trainerIdColumn.column_type.endsWith("unsigned") &&
    trainerIdColumn.is_nullable === "YES" &&
    authVersionColumn?.data_type === "bigint" &&
    authVersionColumn.column_type.endsWith("unsigned") &&
    authVersionColumn.is_nullable === "NO" &&
    String(authVersionColumn.column_default) === "1";
  checks.requiredTriggers = ["trg_users_before_insert_account_policy", "trg_users_before_update_account_policy"].every(
    (name) => triggers.some((row) => row.trigger_name === name),
  );
  checks.foreignKeyPresent = foreignKeys.length === 1;
  checks.trainerUniqueIndexValid =
    Number(trainerUniqueIndex[0].parts) === 1 &&
    Number(trainerUniqueIndex[0].expected_parts) === 1;
  checks.trainerLookupIndexValid =
    Number(trainerLookupIndex[0].parts) === 1 &&
    Number(trainerLookupIndex[0].expected_parts) === 1;
  checks.trainerForeignKeyValid =
    Number(trainerForeignKey[0].parts) === 1 &&
    Number(trainerForeignKey[0].expected_parts) === 1 &&
    foreignKeyActions.length === 1;
  checks.adminLimitValid = checks.adminCount <= 10;
  checks.activeAdminPresent = checks.activeAdminCount >= 1;
  checks.staffLimitValid = checks.institutionStaffCount <= 1;
  checks.associationsValid =
    checks.trainerAccountsWithoutRecord === 0 &&
    checks.duplicateTrainerAssociations === 0;

  console.info(JSON.stringify(checks));
  if (
    !checks.requiredColumns ||
    !checks.requiredTriggers ||
    !checks.foreignKeyPresent ||
    !checks.trainerUniqueIndexValid ||
    !checks.trainerLookupIndexValid ||
    !checks.trainerForeignKeyValid ||
    !checks.adminLimitValid ||
    !checks.activeAdminPresent ||
    !checks.staffLimitValid ||
    !checks.associationsValid
  ) {
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
