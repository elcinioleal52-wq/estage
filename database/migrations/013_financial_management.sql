CREATE TABLE financial_settings (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  installment_rate DECIMAL(9,6) UNSIGNED NOT NULL DEFAULT 0.000000,
  maximum_installments SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  CONSTRAINT chk_financial_settings_singleton CHECK (id = 1),
  CONSTRAINT chk_financial_settings_installments CHECK (maximum_installments >= 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO financial_settings (id) VALUES (1);

ALTER TABLE courses
  ADD COLUMN default_price DECIMAL(13,2) UNSIGNED NOT NULL DEFAULT 0.00,
  ADD COLUMN installment_limit SMALLINT UNSIGNED NULL,
  ADD CONSTRAINT chk_courses_installment_limit
    CHECK (installment_limit IS NULL OR installment_limit >= 1);

ALTER TABLE classes
  ADD COLUMN price DECIMAL(13,2) UNSIGNED NULL AFTER capacity;

UPDATE classes c
JOIN courses co ON co.id = c.course_id
SET c.price = co.default_price;

ALTER TABLE classes
  MODIFY COLUMN price DECIMAL(13,2) UNSIGNED NOT NULL;

CREATE TABLE enrollment_financial_plans (
  enrollment_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  base_price DECIMAL(13,2) UNSIGNED NOT NULL,
  installment_rate DECIMAL(9,6) UNSIGNED NOT NULL,
  global_installment_limit SMALLINT UNSIGNED NOT NULL,
  course_installment_limit SMALLINT UNSIGNED NULL,
  effective_installment_limit SMALLINT UNSIGNED NOT NULL,
  installment_count SMALLINT UNSIGNED NOT NULL,
  total_amount DECIMAL(13,2) UNSIGNED NOT NULL,
  is_frozen BOOLEAN NOT NULL DEFAULT FALSE,
  is_migration_backfill BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (enrollment_id),
  UNIQUE KEY uq_enrollment_financial_plans_enrollment_class (enrollment_id, class_id),
  CONSTRAINT fk_enrollment_financial_plans_enrollment
    FOREIGN KEY (enrollment_id, class_id) REFERENCES enrollments (id, class_id)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT chk_enrollment_financial_plans_installments
    CHECK (installment_count >= 1 AND installment_count <= effective_installment_limit),
  CONSTRAINT chk_enrollment_financial_plans_amount
    CHECK (total_amount >= 0),
  CONSTRAINT chk_enrollment_financial_plans_frozen
    CHECK (is_frozen IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_installments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  installment_number SMALLINT UNSIGNED NOT NULL,
  amount DECIMAL(13,2) UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_installments_enrollment_number (enrollment_id, installment_number),
  UNIQUE KEY uq_financial_installments_id_enrollment (id, enrollment_id),
  CONSTRAINT fk_financial_installments_plan
    FOREIGN KEY (enrollment_id) REFERENCES enrollment_financial_plans (enrollment_id)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT chk_financial_installments_number CHECK (installment_number >= 1),
  CONSTRAINT chk_financial_installments_amount CHECK (amount >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  idempotency_key CHAR(36) NOT NULL,
  amount DECIMAL(13,2) UNSIGNED NOT NULL,
  paid_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  recorded_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_payments_idempotency_key (idempotency_key),
  UNIQUE KEY uq_financial_payments_id_enrollment (id, enrollment_id),
  KEY idx_financial_payments_enrollment_paid (enrollment_id, paid_at),
  CONSTRAINT fk_financial_payments_plan
    FOREIGN KEY (enrollment_id) REFERENCES enrollment_financial_plans (enrollment_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_financial_payments_recorder
    FOREIGN KEY (recorded_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_financial_payments_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_allocations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id BIGINT UNSIGNED NOT NULL,
  installment_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(13,2) UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_allocations_payment_installment (payment_id, installment_id),
  KEY idx_financial_allocations_installment (installment_id, enrollment_id),
  CONSTRAINT fk_financial_allocations_payment
    FOREIGN KEY (payment_id, enrollment_id)
    REFERENCES financial_payments (id, enrollment_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_financial_allocations_installment
    FOREIGN KEY (installment_id, enrollment_id)
    REFERENCES financial_installments (id, enrollment_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_financial_allocations_amount CHECK (amount > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_reversals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  payment_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  original_amount DECIMAL(13,2) UNSIGNED NOT NULL,
  corrected_amount DECIMAL(13,2) UNSIGNED NOT NULL DEFAULT 0.00,
  authorized_by BIGINT UNSIGNED NOT NULL,
  reversed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_reversals_payment (payment_id),
  KEY idx_financial_reversals_enrollment (enrollment_id, reversed_at),
  CONSTRAINT fk_financial_reversals_payment
    FOREIGN KEY (payment_id, enrollment_id)
    REFERENCES financial_payments (id, enrollment_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_financial_reversals_authorized_by
    FOREIGN KEY (authorized_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_financial_reversals_values
    CHECK (original_amount > 0 AND corrected_amount = 0.00)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_receipts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  receipt_number VARCHAR(50) NOT NULL,
  payment_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  student_name VARCHAR(201) NOT NULL,
  course_name VARCHAR(150) NOT NULL,
  class_name VARCHAR(150) NOT NULL,
  amount DECIMAL(13,2) UNSIGNED NOT NULL,
  paid_at DATETIME(6) NOT NULL,
  responsible_name VARCHAR(254) NOT NULL,
  issued_by BIGINT UNSIGNED NOT NULL,
  issued_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_financial_receipts_number (receipt_number),
  UNIQUE KEY uq_financial_receipts_payment (payment_id),
  KEY idx_financial_receipts_enrollment (enrollment_id, issued_at),
  CONSTRAINT fk_financial_receipts_payment
    FOREIGN KEY (payment_id, enrollment_id)
    REFERENCES financial_payments (id, enrollment_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_financial_receipts_issuer
    FOREIGN KEY (issued_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE financial_audit_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  event_type VARCHAR(80) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  reason VARCHAR(1000) NULL,
  previous_values JSON NULL,
  new_values JSON NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_financial_audit_enrollment_created (enrollment_id, created_at),
  KEY idx_financial_audit_entity_created (entity_type, entity_id, created_at),
  CONSTRAINT fk_financial_audit_actor
    FOREIGN KEY (actor_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO enrollment_financial_plans (
  enrollment_id, class_id, base_price, installment_rate,
  global_installment_limit, course_installment_limit,
  effective_installment_limit, installment_count, total_amount, is_frozen,
  is_migration_backfill
)
SELECT
  e.id,
  e.class_id,
  c.price,
  fs.installment_rate,
  fs.maximum_installments,
  co.installment_limit,
  COALESCE(co.installment_limit, fs.maximum_installments),
  1,
  ROUND(c.price * (1 + fs.installment_rate), 2),
  e.status <> 'pending',
  TRUE
FROM enrollments e
JOIN classes c ON c.id = e.class_id
JOIN courses co ON co.id = c.course_id
CROSS JOIN financial_settings fs
WHERE fs.id = 1;

INSERT INTO financial_installments (enrollment_id, installment_number, amount)
SELECT enrollment_id, 1, total_amount
FROM enrollment_financial_plans;

INSERT INTO financial_audit_log (
  event_type, entity_type, entity_id, enrollment_id, new_values
)
SELECT
  'plan_created',
  'enrollment_plan',
  plan.enrollment_id,
  plan.enrollment_id,
  JSON_OBJECT(
    'base_price', plan.base_price,
    'installment_rate', plan.installment_rate,
    'global_installment_limit', plan.global_installment_limit,
    'course_installment_limit', plan.course_installment_limit,
    'effective_installment_limit', plan.effective_installment_limit,
    'installment_count', plan.installment_count,
    'total_amount', plan.total_amount,
    'source', 'migration_backfill'
  )
FROM enrollment_financial_plans plan;

DELIMITER $$

CREATE TRIGGER trg_classes_finance_price_before_insert
BEFORE INSERT ON classes FOR EACH ROW
BEGIN
  DECLARE v_default_price DECIMAL(13,2) UNSIGNED DEFAULT NULL;
  SELECT default_price INTO v_default_price
  FROM courses
  WHERE id = NEW.course_id;
  IF v_default_price IS NOT NULL THEN
    SET NEW.price = v_default_price;
  END IF;
END$$

CREATE TRIGGER trg_classes_finance_price_after_insert
AFTER INSERT ON classes FOR EACH ROW
BEGIN
  INSERT INTO financial_audit_log (
    event_type, entity_type, entity_id, actor_user_id, new_values
  ) VALUES (
    'class_price_inherited', 'class', NEW.id, NULL,
    JSON_OBJECT('price', NEW.price, 'source', 'course_default')
  );
END$$

CREATE TRIGGER trg_enrollments_finance_plan_after_insert
AFTER INSERT ON enrollments FOR EACH ROW
BEGIN
  DECLARE v_base_price DECIMAL(13,2) UNSIGNED DEFAULT NULL;
  DECLARE v_rate DECIMAL(9,6) UNSIGNED DEFAULT 0.000000;
  DECLARE v_global_limit SMALLINT UNSIGNED DEFAULT 1;
  DECLARE v_course_limit SMALLINT UNSIGNED DEFAULT NULL;
  DECLARE v_effective_limit SMALLINT UNSIGNED DEFAULT 1;
  DECLARE v_total DECIMAL(13,2) UNSIGNED DEFAULT 0.00;

  SELECT c.price, fs.installment_rate, fs.maximum_installments, co.installment_limit
  INTO v_base_price, v_rate, v_global_limit, v_course_limit
  FROM classes c
  JOIN courses co ON co.id = c.course_id
  JOIN financial_settings fs ON fs.id = 1
  WHERE c.id = NEW.class_id;

  IF v_base_price IS NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Enrollment requires a configured class price.';
  END IF;

  IF v_base_price * (1 + v_rate) > 99999999999.99 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Calculated enrollment plan exceeds the supported financial amount.';
  END IF;

  SET v_effective_limit = COALESCE(v_course_limit, v_global_limit);
  IF v_effective_limit < 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Enrollment installment limit must be at least one.';
  END IF;

  SET v_total = ROUND(v_base_price * (1 + v_rate), 2);

  INSERT INTO enrollment_financial_plans (
    enrollment_id, class_id, base_price, installment_rate,
    global_installment_limit, course_installment_limit,
    effective_installment_limit, installment_count, total_amount, is_frozen
  ) VALUES (
    NEW.id, NEW.class_id, v_base_price, v_rate,
    v_global_limit, v_course_limit, v_effective_limit, 1, v_total,
    NEW.status <> 'pending'
  );

  INSERT INTO financial_installments (enrollment_id, installment_number, amount)
  VALUES (NEW.id, 1, v_total);

  INSERT INTO financial_audit_log (
    event_type, entity_type, entity_id, enrollment_id, new_values
  ) VALUES (
    'plan_created', 'enrollment_plan', NEW.id, NEW.id,
    JSON_OBJECT(
      'base_price', v_base_price,
      'installment_rate', v_rate,
      'global_installment_limit', v_global_limit,
      'course_installment_limit', v_course_limit,
      'effective_installment_limit', v_effective_limit,
      'installment_count', 1,
      'total_amount', v_total
    )
  );
END$$

CREATE TRIGGER trg_enrollments_finance_plan_after_update
AFTER UPDATE ON enrollments FOR EACH ROW
BEGIN
  IF NEW.status = 'confirmed' AND OLD.status <> 'confirmed' THEN
    UPDATE enrollment_financial_plans
    SET is_frozen = TRUE
    WHERE enrollment_id = NEW.id;
  END IF;
END$$

CREATE TRIGGER trg_enrollment_financial_plans_before_update
BEFORE UPDATE ON enrollment_financial_plans FOR EACH ROW
BEGIN
  DECLARE v_enrollment_status VARCHAR(20) DEFAULT NULL;
  SELECT status INTO v_enrollment_status
  FROM enrollments
  WHERE id = OLD.enrollment_id;

  IF (
    (OLD.is_frozen = TRUE AND (
      NEW.is_frozen <> OLD.is_frozen OR
      NEW.base_price <> OLD.base_price OR
      NEW.installment_rate <> OLD.installment_rate OR
      NEW.global_installment_limit <> OLD.global_installment_limit OR
      NOT (NEW.course_installment_limit <=> OLD.course_installment_limit) OR
      NEW.effective_installment_limit <> OLD.effective_installment_limit OR
      NEW.installment_count <> OLD.installment_count OR
      NEW.total_amount <> OLD.total_amount
    )) OR
    (OLD.is_frozen = FALSE AND NEW.is_frozen = FALSE AND v_enrollment_status <> 'pending') OR
    (OLD.is_frozen = FALSE AND NEW.is_frozen = TRUE AND (
      NEW.base_price <> OLD.base_price OR
      NEW.installment_rate <> OLD.installment_rate OR
      NEW.global_installment_limit <> OLD.global_installment_limit OR
      NOT (NEW.course_installment_limit <=> OLD.course_installment_limit) OR
      NEW.effective_installment_limit <> OLD.effective_installment_limit OR
      NEW.installment_count <> OLD.installment_count OR
      NEW.total_amount <> OLD.total_amount
    ))
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Confirmed enrollment financial plans are frozen.';
  END IF;
END$$

CREATE TRIGGER trg_financial_installments_before_delete
BEFORE DELETE ON financial_installments FOR EACH ROW
BEGIN
  DECLARE v_pending TINYINT UNSIGNED DEFAULT 0;
  DECLARE v_has_payments TINYINT UNSIGNED DEFAULT 0;

  SELECT e.status = 'pending' AND p.is_frozen = FALSE
  INTO v_pending
  FROM enrollments e
  JOIN enrollment_financial_plans p ON p.enrollment_id = e.id
  WHERE e.id = OLD.enrollment_id;

  SELECT EXISTS(
    SELECT 1 FROM financial_payments WHERE enrollment_id = OLD.enrollment_id
  ) INTO v_has_payments;

  IF v_pending <> 1 OR v_has_payments = 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Installments cannot be removed after enrollment confirmation or payment.';
  END IF;
END$$

CREATE TRIGGER trg_financial_payments_before_update
BEFORE UPDATE ON financial_payments FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Recorded payments are immutable; use an authorized reversal.';
END$$

CREATE TRIGGER trg_financial_payments_before_delete
BEFORE DELETE ON financial_payments FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Recorded payments cannot be deleted.';
END$$

CREATE TRIGGER trg_financial_allocations_before_update
BEFORE UPDATE ON financial_allocations FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payment allocations are immutable.';
END$$

CREATE TRIGGER trg_financial_allocations_before_delete
BEFORE DELETE ON financial_allocations FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payment allocations are immutable.';
END$$

CREATE TRIGGER trg_financial_reversals_before_update
BEFORE UPDATE ON financial_reversals FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payment reversals are immutable.';
END$$

CREATE TRIGGER trg_financial_reversals_before_delete
BEFORE DELETE ON financial_reversals FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Payment reversals are immutable.';
END$$

CREATE TRIGGER trg_financial_receipts_before_update
BEFORE UPDATE ON financial_receipts FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Issued receipts are immutable.';
END$$

CREATE TRIGGER trg_financial_receipts_before_delete
BEFORE DELETE ON financial_receipts FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Issued receipts are immutable.';
END$$

CREATE TRIGGER trg_financial_audit_before_update
BEFORE UPDATE ON financial_audit_log FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Financial audit records are immutable.';
END$$

CREATE TRIGGER trg_financial_audit_before_delete
BEFORE DELETE ON financial_audit_log FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'Financial audit records are immutable.';
END$$

DELIMITER ;
