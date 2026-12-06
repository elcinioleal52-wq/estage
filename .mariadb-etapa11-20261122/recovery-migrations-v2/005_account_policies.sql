CREATE TABLE IF NOT EXISTS account_policy_lock (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  CHECK (id = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO account_policy_lock (id) VALUES (1);

ALTER TABLE users
  MODIFY COLUMN role ENUM('admin', 'institution_staff', 'trainer', 'student') NOT NULL;

DELIMITER $$

DROP PROCEDURE IF EXISTS ensure_account_policy_columns$$

CREATE PROCEDURE ensure_account_policy_columns()
BEGIN
  DECLARE v_count INT DEFAULT 0;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND column_name = 'trainer_id';
  IF v_count = 0 THEN
    SET @account_ddl = 'ALTER TABLE users ADD COLUMN trainer_id BIGINT UNSIGNED NULL AFTER role';
    PREPARE account_stmt FROM @account_ddl;
    EXECUTE account_stmt;
    DEALLOCATE PREPARE account_stmt;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND column_name = 'auth_version';
  IF v_count = 0 THEN
    SET @account_ddl = 'ALTER TABLE users ADD COLUMN auth_version BIGINT UNSIGNED NOT NULL DEFAULT 1 AFTER trainer_id';
    PREPARE account_stmt FROM @account_ddl;
    EXECUTE account_stmt;
    DEALLOCATE PREPARE account_stmt;
  ELSE
    SET @account_ddl = 'ALTER TABLE users MODIFY COLUMN auth_version BIGINT UNSIGNED NOT NULL DEFAULT 1';
    PREPARE account_stmt FROM @account_ddl;
    EXECUTE account_stmt;
    DEALLOCATE PREPARE account_stmt;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'uq_users_trainer_id';
  IF v_count = 0 THEN
    SET @account_ddl = 'ALTER TABLE users ADD UNIQUE KEY uq_users_trainer_id (trainer_id)';
    PREPARE account_stmt FROM @account_ddl;
    EXECUTE account_stmt;
    DEALLOCATE PREPARE account_stmt;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'idx_users_trainer_id';
  IF v_count = 0 THEN
    SET @account_ddl = 'ALTER TABLE users ADD KEY idx_users_trainer_id (trainer_id)';
    PREPARE account_stmt FROM @account_ddl;
    EXECUTE account_stmt;
    DEALLOCATE PREPARE account_stmt;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND column_name = 'trainer_id'
    AND data_type = 'bigint'
    AND column_type LIKE '%unsigned'
    AND is_nullable = 'YES';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'users.trainer_id has an incompatible definition.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND column_name = 'auth_version'
    AND data_type = 'bigint'
    AND column_type LIKE '%unsigned'
    AND is_nullable = 'NO'
    AND column_default = '1';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'users.auth_version has an incompatible definition.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'uq_users_trainer_id'
    AND non_unique = 0
    AND seq_in_index = 1
    AND column_name = 'trainer_id';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'uq_users_trainer_id must be unique on trainer_id.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'uq_users_trainer_id';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'uq_users_trainer_id must contain only trainer_id.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'idx_users_trainer_id'
    AND non_unique = 1
    AND seq_in_index = 1
    AND column_name = 'trainer_id';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'idx_users_trainer_id must index trainer_id.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.statistics
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND index_name = 'idx_users_trainer_id';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'idx_users_trainer_id must contain only trainer_id.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.table_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'users'
    AND constraint_name = 'fk_users_trainer'
    AND constraint_type = 'FOREIGN KEY';
  IF v_count = 0 THEN
    SET @account_ddl = 'ALTER TABLE users ADD CONSTRAINT fk_users_trainer FOREIGN KEY (trainer_id) REFERENCES trainers(id) ON UPDATE CASCADE ON DELETE RESTRICT';
    PREPARE account_stmt FROM @account_ddl;
    EXECUTE account_stmt;
    DEALLOCATE PREPARE account_stmt;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.key_column_usage
  WHERE constraint_schema = DATABASE()
    AND table_name = 'users'
    AND constraint_name = 'fk_users_trainer'
    AND column_name = 'trainer_id'
    AND referenced_table_schema = DATABASE()
    AND referenced_table_name = 'trainers'
    AND referenced_column_name = 'id';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'fk_users_trainer must reference trainers.id.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.key_column_usage
  WHERE constraint_schema = DATABASE()
    AND table_name = 'users'
    AND constraint_name = 'fk_users_trainer';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'fk_users_trainer must contain only trainer_id.';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.referential_constraints
  WHERE constraint_schema = DATABASE()
    AND table_name = 'users'
    AND constraint_name = 'fk_users_trainer'
    AND update_rule = 'CASCADE'
    AND delete_rule = 'RESTRICT';
  IF v_count <> 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'fk_users_trainer has incompatible referential actions.';
  END IF;
END$$

DELIMITER ;

CALL ensure_account_policy_columns();
DROP PROCEDURE ensure_account_policy_columns;

-- This migration deliberately does not infer trainer_id from email or any
-- other existing attribute. Existing trainer accounts remain associated only
-- after an administrator explicitly assigns an existing trainer record.

DROP TRIGGER IF EXISTS trg_users_before_insert_account_policy;
DROP TRIGGER IF EXISTS trg_users_before_update_account_policy;

DELIMITER $$

CREATE TRIGGER trg_users_before_insert_account_policy
BEFORE INSERT ON users FOR EACH ROW
BEGIN
  DECLARE v_count INT UNSIGNED DEFAULT 0;

  SELECT id INTO @account_policy_lock_id
  FROM account_policy_lock WHERE id = 1 FOR UPDATE;

  IF NEW.role = 'admin' THEN
    SELECT COUNT(*) INTO v_count FROM users WHERE role = 'admin';
    IF v_count >= 10 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The maximum of 10 administrator accounts has been reached.';
    END IF;
  END IF;

  IF NEW.role = 'institution_staff' THEN
    SELECT COUNT(*) INTO v_count FROM users WHERE role = 'institution_staff';
    IF v_count >= 1 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only one institution_staff account is allowed.';
    END IF;
  END IF;

  IF NEW.role = 'trainer' AND NEW.trainer_id IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A trainer account must be associated with one trainer.';
  END IF;

  IF NEW.role <> 'trainer' AND NEW.trainer_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only trainer accounts may be associated with a trainer.';
  END IF;
END$$

CREATE TRIGGER trg_users_before_update_account_policy
BEFORE UPDATE ON users FOR EACH ROW
BEGIN
  DECLARE v_count INT UNSIGNED DEFAULT 0;

  SELECT id INTO @account_policy_lock_id
  FROM account_policy_lock WHERE id = 1 FOR UPDATE;

  IF NEW.role = 'admin' AND OLD.role <> 'admin' THEN
    SELECT COUNT(*) INTO v_count FROM users WHERE role = 'admin';
    IF v_count >= 10 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The maximum of 10 administrator accounts has been reached.';
    END IF;
  END IF;

  IF NEW.role = 'institution_staff' AND OLD.role <> 'institution_staff' THEN
    SELECT COUNT(*) INTO v_count FROM users WHERE role = 'institution_staff';
    IF v_count >= 1 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Only one institution_staff account is allowed.';
    END IF;
  END IF;

  IF NEW.role = 'trainer'
     AND NEW.trainer_id IS NULL
     AND NOT (OLD.role = 'trainer' AND OLD.trainer_id IS NULL) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A trainer account must be associated with one trainer.';
  END IF;

  IF NEW.role <> 'trainer' AND NEW.trainer_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Only trainer accounts may be associated with a trainer.';
  END IF;

  IF OLD.role = 'admin' AND OLD.is_active = 1
     AND (NEW.role <> 'admin' OR NEW.is_active <> 1) THEN
    SELECT COUNT(*) INTO v_count
    FROM users
    WHERE role = 'admin' AND is_active = 1 AND id <> OLD.id;
    IF v_count = 0 THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'The last active administrator cannot be deactivated or changed.';
    END IF;
  END IF;
END$$

DELIMITER ;
