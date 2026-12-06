-- Migration 010:
-- Approved enrollment lifecycle and one academic learner snapshot per enrollment.
-- It preserves all existing students and enrollments and does not delete history.

DROP TRIGGER IF EXISTS trg_enrollments_before_insert;
DROP TRIGGER IF EXISTS trg_enrollments_before_update;
DROP TRIGGER IF EXISTS trg_enrollments_before_delete;
DROP TRIGGER IF EXISTS trg_enrollments_academic_record_after_insert;

-- First add the old and approved values so legacy "enrolled" values survive DDL.
ALTER TABLE enrollments
  MODIFY COLUMN status ENUM(
    'enrolled',
    'pending',
    'confirmed',
    'cancelled',
    'completed',
    'deserted'
  ) NOT NULL DEFAULT 'pending';

-- Migrate the legacy active state to the approved confirmed state.
UPDATE enrollments
SET status = 'confirmed'
WHERE status = 'enrolled';

-- Pending is also explicit for every legacy row that has no active state.
UPDATE enrollments
SET status = 'pending'
WHERE status = '';

DROP PROCEDURE IF EXISTS validate_enrollment_statuses;

DELIMITER $$

CREATE PROCEDURE validate_enrollment_statuses()
BEGIN
  DECLARE v_invalid_count BIGINT UNSIGNED DEFAULT 0;

  SELECT COUNT(*)
  INTO v_invalid_count
  FROM enrollments
  WHERE status NOT IN (
    'pending',
    'confirmed',
    'cancelled',
    'completed',
    'deserted'
  );

  IF v_invalid_count > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Enrollment migration found invalid statuses.';
  END IF;
END$$

DELIMITER ;

CALL validate_enrollment_statuses();
DROP PROCEDURE validate_enrollment_statuses;

-- Establish the final column definition only after values have been validated.
ALTER TABLE enrollments
  MODIFY COLUMN status ENUM(
    'pending',
    'confirmed',
    'cancelled',
    'completed',
    'deserted'
  ) NOT NULL DEFAULT 'pending';

-- Rebuild the denormalized capacity counter from confirmed enrollments.
DROP PROCEDURE IF EXISTS validate_confirmed_enrollment_capacity;

DELIMITER $$

CREATE PROCEDURE validate_confirmed_enrollment_capacity()
BEGIN
  DECLARE v_overfull_count BIGINT UNSIGNED DEFAULT 0;

  SELECT COUNT(*)
  INTO v_overfull_count
  FROM classes c
  JOIN (
    SELECT class_id, COUNT(*) AS confirmed_count
    FROM enrollments
    WHERE status = 'confirmed'
    GROUP BY class_id
  ) confirmed ON confirmed.class_id = c.id
  WHERE confirmed.confirmed_count > c.capacity;

  IF v_overfull_count > 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Historical confirmed enrollments exceed class capacity.';
  END IF;
END$$

DELIMITER ;

CALL validate_confirmed_enrollment_capacity();
DROP PROCEDURE validate_confirmed_enrollment_capacity;

UPDATE classes c
SET c.enrolled_count = (
  SELECT COUNT(*)
  FROM enrollments e
  WHERE e.class_id = c.id
    AND e.status = 'confirmed'
);

CREATE TABLE student_academic_records (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  source_student_id BIGINT UNSIGNED NOT NULL,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NULL,
  phone VARCHAR(32) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_student_academic_records_enrollment (enrollment_id),
  KEY idx_student_academic_records_source (source_student_id),
  CONSTRAINT fk_student_academic_records_enrollment
    FOREIGN KEY (enrollment_id) REFERENCES enrollments (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_student_academic_records_source
    FOREIGN KEY (source_student_id) REFERENCES students (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Preserve the original student profile and create one immutable-by-linkage
-- snapshot per historical enrollment. Rows reference enrollments one-way.
INSERT INTO student_academic_records (
  enrollment_id,
  source_student_id,
  first_name,
  last_name,
  email,
  phone
)
SELECT
  e.id,
  e.student_id,
  s.first_name,
  s.last_name,
  s.email,
  s.phone
FROM enrollments e
JOIN students s ON s.id = e.student_id;

DROP PROCEDURE IF EXISTS assert_class_capacity_confirmed;

DELIMITER $$

CREATE PROCEDURE assert_class_capacity_confirmed(IN p_class_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_capacity SMALLINT UNSIGNED DEFAULT NULL;
  DECLARE v_confirmed_count SMALLINT UNSIGNED DEFAULT NULL;

  SELECT capacity, enrolled_count
  INTO v_capacity, v_confirmed_count
  FROM classes
  WHERE id = p_class_id
  FOR UPDATE;

  IF v_capacity IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class does not exist.';
  END IF;

  IF v_confirmed_count >= v_capacity THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class capacity has been reached.';
  END IF;

  UPDATE classes
  SET enrolled_count = enrolled_count + 1
  WHERE id = p_class_id AND enrolled_count < v_capacity;

  IF ROW_COUNT() = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class capacity has been reached.';
  END IF;
END$$

CREATE TRIGGER trg_enrollments_before_insert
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

CREATE TRIGGER trg_enrollments_academic_record_after_insert
AFTER INSERT ON enrollments FOR EACH ROW
BEGIN
  INSERT INTO student_academic_records (
    enrollment_id,
    source_student_id,
    first_name,
    last_name,
    email,
    phone
  )
  SELECT
    NEW.id,
    NEW.student_id,
    s.first_name,
    s.last_name,
    s.email,
    s.phone
  FROM students s
  WHERE s.id = NEW.student_id;
END$$

CREATE TRIGGER trg_enrollments_before_update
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
    CALL assert_class_capacity_confirmed(NEW.class_id);
  END IF;
END$$

CREATE TRIGGER trg_enrollments_before_delete
BEFORE DELETE ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF OLD.status = 'confirmed' THEN
    UPDATE classes
    SET enrolled_count = enrolled_count - 1
    WHERE id = OLD.class_id AND enrolled_count > 0;
  END IF;
END$$

DELIMITER ;
