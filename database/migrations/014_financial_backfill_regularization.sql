CREATE TABLE financial_user_permissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  permission_key VARCHAR(100) NOT NULL,
  granted_by BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  granted_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_user_permissions_user_key (user_id, permission_key),
  CONSTRAINT fk_financial_user_permissions_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_financial_user_permissions_grantor
    FOREIGN KEY (granted_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_financial_user_permissions_reason CHECK (CHAR_LENGTH(TRIM(reason)) >= 3)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_plan_regularizations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  original_plan JSON NOT NULL,
  original_installment JSON NOT NULL,
  confirmed_amount DECIMAL(13,2) UNSIGNED NOT NULL,
  information_source VARCHAR(1000) NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  authorized_by BIGINT UNSIGNED NOT NULL,
  status ENUM('applying', 'applied') NOT NULL DEFAULT 'applying',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  applied_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_plan_regularizations_enrollment (enrollment_id),
  CONSTRAINT fk_financial_plan_regularizations_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollments (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_financial_plan_regularizations_authorized_by
    FOREIGN KEY (authorized_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_financial_plan_regularizations_amount CHECK (confirmed_amount >= 0),
  CONSTRAINT chk_financial_plan_regularizations_source CHECK (CHAR_LENGTH(TRIM(information_source)) >= 3),
  CONSTRAINT chk_financial_plan_regularizations_reason CHECK (CHAR_LENGTH(TRIM(reason)) >= 3),
  CONSTRAINT chk_financial_plan_regularizations_status CHECK (
    (status = 'applying' AND applied_at IS NULL) OR
    (status = 'applied' AND applied_at IS NOT NULL)
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER $$

CREATE TRIGGER trg_financial_user_permissions_before_update
BEFORE UPDATE ON financial_user_permissions FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Financial permission grants are immutable.';
END$$

CREATE TRIGGER trg_financial_user_permissions_before_delete
BEFORE DELETE ON financial_user_permissions FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Financial permission grants are immutable.';
END$$

CREATE TRIGGER trg_financial_plan_regularizations_before_update
BEFORE UPDATE ON financial_plan_regularizations FOR EACH ROW
BEGIN
  IF OLD.status <> 'applying' OR NEW.status <> 'applied' OR
     NEW.id <> OLD.id OR NEW.enrollment_id <> OLD.enrollment_id OR
     NEW.original_plan <> OLD.original_plan OR
     NEW.original_installment <> OLD.original_installment OR
     NEW.confirmed_amount <> OLD.confirmed_amount OR
     NEW.information_source <> OLD.information_source OR
     NEW.reason <> OLD.reason OR NEW.authorized_by <> OLD.authorized_by OR
     NEW.created_at <> OLD.created_at OR NEW.applied_at IS NULL
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Financial plan regularization history is immutable.';
  END IF;
END$$

CREATE TRIGGER trg_financial_plan_regularizations_before_delete
BEFORE DELETE ON financial_plan_regularizations FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Financial plan regularization history is immutable.';
END$$

DROP TRIGGER trg_enrollment_financial_plans_before_update$$

CREATE TRIGGER trg_enrollment_financial_plans_before_update
BEFORE UPDATE ON enrollment_financial_plans FOR EACH ROW
BEGIN
  DECLARE v_enrollment_status VARCHAR(20) DEFAULT NULL;
  DECLARE v_authorized_regularization TINYINT UNSIGNED DEFAULT 0;

  SELECT status INTO v_enrollment_status
  FROM enrollments
  WHERE id = OLD.enrollment_id;

  SELECT EXISTS(
    SELECT 1
    FROM financial_plan_regularizations r
    WHERE r.enrollment_id = OLD.enrollment_id
      AND r.status = 'applying'
      AND OLD.is_migration_backfill = TRUE
      AND r.confirmed_amount = NEW.base_price
      AND NEW.installment_rate = 0
      AND NEW.global_installment_limit = 1
      AND NEW.course_installment_limit IS NULL
      AND NEW.effective_installment_limit = 1
      AND NEW.installment_count = 1
      AND NEW.total_amount = r.confirmed_amount
      AND NEW.is_frozen = TRUE
      AND NEW.is_migration_backfill = TRUE
  ) INTO v_authorized_regularization;

  IF v_authorized_regularization = 0 AND (
    (OLD.is_frozen = TRUE AND (
      NEW.is_frozen <> OLD.is_frozen OR
      NEW.base_price <> OLD.base_price OR
      NEW.installment_rate <> OLD.installment_rate OR
      NEW.global_installment_limit <> OLD.global_installment_limit OR
      NOT (NEW.course_installment_limit <=> OLD.course_installment_limit) OR
      NEW.effective_installment_limit <> OLD.effective_installment_limit OR
      NEW.installment_count <> OLD.installment_count OR
      NEW.total_amount <> OLD.total_amount OR
      NEW.is_migration_backfill <> OLD.is_migration_backfill
    )) OR
    (OLD.is_frozen = FALSE AND NEW.is_frozen = FALSE AND v_enrollment_status <> 'pending') OR
    (OLD.is_frozen = FALSE AND NEW.is_frozen = TRUE AND (
      NEW.base_price <> OLD.base_price OR
      NEW.installment_rate <> OLD.installment_rate OR
      NEW.global_installment_limit <> OLD.global_installment_limit OR
      NOT (NEW.course_installment_limit <=> OLD.course_installment_limit) OR
      NEW.effective_installment_limit <> OLD.effective_installment_limit OR
      NEW.installment_count <> OLD.installment_count OR
      NEW.total_amount <> OLD.total_amount OR
      NEW.is_migration_backfill <> OLD.is_migration_backfill
    ))
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Confirmed enrollment financial plans are frozen.';
  END IF;
END$$

DROP TRIGGER trg_financial_installments_before_delete$$

CREATE TRIGGER trg_financial_installments_before_delete
BEFORE DELETE ON financial_installments FOR EACH ROW
BEGIN
  DECLARE v_pending TINYINT UNSIGNED DEFAULT 0;
  DECLARE v_has_payments TINYINT UNSIGNED DEFAULT 0;
  DECLARE v_has_receipts TINYINT UNSIGNED DEFAULT 0;
  DECLARE v_authorized_regularization TINYINT UNSIGNED DEFAULT 0;

  SELECT e.status = 'pending' AND p.is_frozen = FALSE
  INTO v_pending
  FROM enrollments e
  JOIN enrollment_financial_plans p ON p.enrollment_id = e.id
  WHERE e.id = OLD.enrollment_id;

  SELECT EXISTS(
    SELECT 1 FROM financial_payments WHERE enrollment_id = OLD.enrollment_id
  ) INTO v_has_payments;

  SELECT EXISTS(
    SELECT 1 FROM financial_receipts WHERE enrollment_id = OLD.enrollment_id
  ) INTO v_has_receipts;

  SELECT EXISTS(
    SELECT 1 FROM financial_plan_regularizations
    WHERE enrollment_id = OLD.enrollment_id AND status = 'applying'
  ) INTO v_authorized_regularization;

  IF (v_pending <> 1 AND v_authorized_regularization = 0) OR
     v_has_payments = 1 OR v_has_receipts = 1
  THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Installments cannot be removed after enrollment confirmation or financial activity.';
  END IF;
END$$

DELIMITER ;
