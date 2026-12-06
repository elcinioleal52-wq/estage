DROP PROCEDURE IF EXISTS ensure_waitlist_reservation_schema;

DELIMITER $$

CREATE PROCEDURE ensure_waitlist_reservation_schema()
BEGIN
  DECLARE v_count BIGINT UNSIGNED DEFAULT 0;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'classes'
    AND COLUMN_NAME = 'reserved_waitlist_count';
  IF v_count = 0 THEN
    SET @waitlist_ddl = 'ALTER TABLE classes ADD COLUMN reserved_waitlist_count SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER enrolled_count';
    PREPARE waitlist_stmt FROM @waitlist_ddl;
    EXECUTE waitlist_stmt;
    DEALLOCATE PREPARE waitlist_stmt;
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM information_schema.TABLE_CONSTRAINTS
  WHERE CONSTRAINT_SCHEMA = DATABASE()
    AND TABLE_NAME = 'classes'
    AND CONSTRAINT_NAME = 'chk_classes_reserved_waitlist_capacity';
  IF v_count = 0 THEN
    SET @waitlist_ddl = 'ALTER TABLE classes ADD CONSTRAINT chk_classes_reserved_waitlist_capacity CHECK (reserved_waitlist_count <= capacity)';
    PREPARE waitlist_stmt FROM @waitlist_ddl;
    EXECUTE waitlist_stmt;
    DEALLOCATE PREPARE waitlist_stmt;
  END IF;
END$$

CALL ensure_waitlist_reservation_schema()$$
DROP PROCEDURE ensure_waitlist_reservation_schema$$

DELIMITER ;

CREATE TABLE IF NOT EXISTS waitlist_entries (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  position_entered BIGINT UNSIGNED NOT NULL,
  status ENUM('waiting', 'offered', 'accepted', 'rejected', 'withdrawn') NOT NULL DEFAULT 'waiting',
  entered_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  offered_at DATETIME(6) NULL,
  decided_at DATETIME(6) NULL,
  decided_by BIGINT UNSIGNED NULL,
  reason TEXT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_waitlist_class_student (class_id, student_id),
  UNIQUE KEY uq_waitlist_enrollment (enrollment_id),
  KEY idx_waitlist_class_status_entered (class_id, status, entered_at, id),
  CONSTRAINT fk_waitlist_class
    FOREIGN KEY (class_id) REFERENCES classes (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_waitlist_student
    FOREIGN KEY (student_id) REFERENCES students (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_waitlist_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollments (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_waitlist_decided_by
    FOREIGN KEY (decided_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_waitlist_position CHECK (position_entered > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS waitlist_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  entry_id BIGINT UNSIGNED NOT NULL,
  previous_status ENUM('waiting', 'offered', 'accepted', 'rejected', 'withdrawn') NULL,
  new_status ENUM('waiting', 'offered', 'accepted', 'rejected', 'withdrawn') NOT NULL,
  reason TEXT NULL,
  actor_user_id BIGINT UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_waitlist_history_entry_created (entry_id, created_at),
  CONSTRAINT fk_waitlist_history_entry
    FOREIGN KEY (entry_id) REFERENCES waitlist_entries (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_waitlist_history_actor
    FOREIGN KEY (actor_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DROP TRIGGER IF EXISTS trg_waitlist_entry_before_insert;
DROP TRIGGER IF EXISTS trg_waitlist_entry_before_update;
DROP TRIGGER IF EXISTS trg_waitlist_entry_after_update;
DROP TRIGGER IF EXISTS trg_enrollments_waitlist_release_after_update;
DROP TRIGGER IF EXISTS trg_enrollments_waitlist_release_before_update;
DROP TRIGGER IF EXISTS trg_enrollments_before_insert;
DROP TRIGGER IF EXISTS trg_enrollments_before_update;
DROP TRIGGER IF EXISTS trg_enrollments_before_delete;
DROP PROCEDURE IF EXISTS offer_next_waitlist_candidate;
DROP PROCEDURE IF EXISTS assert_class_capacity_confirmed;

DELIMITER $$

CREATE PROCEDURE assert_class_capacity_confirmed(
  IN p_class_id BIGINT UNSIGNED,
  IN p_enrollment_id BIGINT UNSIGNED
)
BEGIN
  DECLARE v_capacity SMALLINT UNSIGNED DEFAULT NULL;
  DECLARE v_enrolled_count SMALLINT UNSIGNED DEFAULT NULL;
  DECLARE v_reserved_count SMALLINT UNSIGNED DEFAULT NULL;
  DECLARE v_own_offer_count INT UNSIGNED DEFAULT 0;

  SELECT capacity, enrolled_count, reserved_waitlist_count
  INTO v_capacity, v_enrolled_count, v_reserved_count
  FROM classes
  WHERE id = p_class_id
  FOR UPDATE;

  IF v_capacity IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class does not exist.';
  END IF;

  SELECT COUNT(*)
  INTO v_own_offer_count
  FROM waitlist_entries
  WHERE class_id = p_class_id
    AND enrollment_id = p_enrollment_id
    AND status = 'offered';

  IF v_own_offer_count > 0 THEN
    IF v_enrolled_count >= v_capacity THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class capacity has been reached.';
    END IF;
  ELSEIF v_enrolled_count + v_reserved_count >= v_capacity THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class capacity has been reached.';
  END IF;

  UPDATE classes
  SET enrolled_count = enrolled_count + 1
  WHERE id = p_class_id AND enrolled_count < v_capacity;

  IF ROW_COUNT() = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class capacity has been reached.';
  END IF;
END$$

CREATE TRIGGER trg_enrollments_capacity_before_insert
BEFORE INSERT ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
  IF NEW.status IS NULL THEN
    SET NEW.status = 'pending';
  ELSEIF NEW.status <> 'pending' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'A new enrollment must start pending.';
  END IF;
END$$

CREATE TRIGGER trg_enrollments_capacity_before_update
BEFORE UPDATE ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;

  IF OLD.status = 'confirmed'
     AND (NEW.status <> 'confirmed' OR NEW.class_id <> OLD.class_id)
  THEN
    UPDATE classes
    SET enrolled_count = enrolled_count - 1
    WHERE id = OLD.class_id AND enrolled_count > 0;
  END IF;

  IF NEW.status = 'confirmed'
     AND (OLD.status <> 'confirmed' OR NEW.class_id <> OLD.class_id)
  THEN
    CALL assert_class_capacity_confirmed(NEW.class_id, NEW.id);
  END IF;
END$$

CREATE TRIGGER trg_enrollments_capacity_before_delete
BEFORE DELETE ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF OLD.status = 'confirmed' THEN
    UPDATE classes
    SET enrolled_count = enrolled_count - 1
    WHERE id = OLD.class_id AND enrolled_count > 0;
  END IF;
END$$

CREATE TRIGGER trg_waitlist_entry_before_insert
BEFORE INSERT ON waitlist_entries FOR EACH ROW
BEGIN
  DECLARE v_position BIGINT UNSIGNED DEFAULT 0;
  DECLARE v_class_exists BIGINT UNSIGNED DEFAULT 0;
  SELECT id INTO v_class_exists
  FROM classes
  WHERE id = NEW.class_id
  FOR UPDATE;
  IF v_class_exists IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class does not exist.';
  END IF;
  SELECT COALESCE(MAX(position_entered), 0)
  INTO v_position
  FROM waitlist_entries
  WHERE class_id = NEW.class_id;
  SET NEW.position_entered = v_position + 1;
END$$

CREATE TRIGGER trg_waitlist_entry_before_update
BEFORE UPDATE ON waitlist_entries FOR EACH ROW
BEGIN
  DECLARE v_enrolled_count SMALLINT UNSIGNED DEFAULT 0;
  DECLARE v_reserved_count SMALLINT UNSIGNED DEFAULT 0;
  DECLARE v_capacity SMALLINT UNSIGNED DEFAULT 0;
  DECLARE v_enrollment_status VARCHAR(16) DEFAULT NULL;

  IF OLD.status = NEW.status THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Waitlist state must change.';
  END IF;

  IF OLD.status = 'waiting' AND NEW.status = 'offered' THEN
    SELECT enrolled_count, reserved_waitlist_count, capacity
    INTO v_enrolled_count, v_reserved_count, v_capacity
    FROM classes
    WHERE id = NEW.class_id
    FOR UPDATE;
    IF v_enrolled_count + v_reserved_count >= v_capacity THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'There is no available capacity for a waitlist offer.';
    END IF;
    UPDATE classes
    SET reserved_waitlist_count = reserved_waitlist_count + 1
    WHERE id = NEW.class_id;
  END IF;

  IF OLD.status = 'offered'
     AND NEW.status IN ('accepted', 'rejected', 'withdrawn')
  THEN
    UPDATE classes
    SET reserved_waitlist_count = reserved_waitlist_count - 1
    WHERE id = OLD.class_id
      AND reserved_waitlist_count > 0;
  END IF;

  IF NEW.status = 'accepted' THEN
    SELECT status INTO v_enrollment_status
    FROM enrollments
    WHERE id = NEW.enrollment_id
    FOR UPDATE;
    IF v_enrollment_status <> 'confirmed' THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Waitlist acceptance requires a confirmed enrollment.';
    END IF;
  END IF;

  IF NEW.status = 'rejected' OR NEW.status = 'withdrawn' THEN
    IF NEW.decided_at IS NULL THEN
      SET NEW.decided_at = CURRENT_TIMESTAMP(6);
    END IF;
  END IF;
END$$

CREATE PROCEDURE offer_next_waitlist_candidate(IN p_class_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_entry_id BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_enrolled_count SMALLINT UNSIGNED DEFAULT 0;
  DECLARE v_reserved_count SMALLINT UNSIGNED DEFAULT 0;
  DECLARE v_capacity SMALLINT UNSIGNED DEFAULT 0;

  SELECT capacity, enrolled_count, reserved_waitlist_count
  INTO v_capacity, v_enrolled_count, v_reserved_count
  FROM classes
  WHERE id = p_class_id
  FOR UPDATE;

  IF v_enrolled_count + v_reserved_count >= v_capacity THEN
    SET v_entry_id = NULL;
  ELSE
    SELECT id INTO v_entry_id
    FROM waitlist_entries
    WHERE class_id = p_class_id AND status = 'waiting'
    ORDER BY entered_at, id
    LIMIT 1
    FOR UPDATE;
  END IF;

  IF v_entry_id IS NOT NULL THEN
    UPDATE waitlist_entries
    SET status = 'offered',
      offered_at = CURRENT_TIMESTAMP(6),
      updated_at = CURRENT_TIMESTAMP(6)
    WHERE id = v_entry_id;

    INSERT INTO waitlist_history (
      entry_id, previous_status, new_status, reason, actor_user_id
    ) VALUES (
      v_entry_id, 'waiting', 'offered',
      'Temporary admission offer created after vacancy.',
      NULL
    );

    INSERT INTO notifications (user_id, type, title, message, link)
    SELECT id, 'waitlist_offer', 'Oferta provisória de admissão',
      'Existe uma vaga reservada para o próximo candidato da lista de espera.',
      '#/classes'
    FROM users
    WHERE role = 'institution_staff' AND is_active = TRUE;
  END IF;
END$$

CREATE TRIGGER trg_enrollments_waitlist_release_after_update
AFTER UPDATE ON enrollments FOR EACH ROW
BEGIN
  IF OLD.status = 'confirmed'
     AND NEW.status IN ('cancelled', 'deserted', 'completed')
  THEN
    CALL offer_next_waitlist_candidate(NEW.class_id);
  END IF;
END$$

DELIMITER ;
