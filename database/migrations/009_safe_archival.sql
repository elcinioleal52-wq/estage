ALTER TABLE courses
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1,
  ADD CONSTRAINT chk_courses_is_active CHECK (is_active IN (0, 1));

ALTER TABLE trainers
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1,
  ADD CONSTRAINT chk_trainers_is_active CHECK (is_active IN (0, 1));

ALTER TABLE students
  ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1,
  ADD CONSTRAINT chk_students_is_active CHECK (is_active IN (0, 1));

ALTER TABLE classes
  ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0,
  ADD CONSTRAINT chk_classes_is_archived CHECK (is_archived IN (0, 1));

ALTER TABLE result_corrections
  DROP FOREIGN KEY fk_result_corrections_result,
  ADD CONSTRAINT fk_result_corrections_result_restrict
    FOREIGN KEY (result_id) REFERENCES results (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

DROP PROCEDURE IF EXISTS assert_class_open;

DELIMITER $$

CREATE PROCEDURE assert_class_open(IN p_class_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_status VARCHAR(16) DEFAULT NULL;
  DECLARE v_is_archived TINYINT(1) DEFAULT 0;
  DECLARE v_course_active TINYINT(1) DEFAULT 0;

  SELECT c.status, c.is_archived, co.is_active
  INTO v_status, v_is_archived, v_course_active
  FROM classes c
  JOIN courses co ON co.id = c.course_id
  WHERE c.id = p_class_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class does not exist.';
  END IF;

  IF v_is_archived = 1 OR v_course_active = 0 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Academic records cannot be changed for an archived class or inactive course.';
  END IF;

  IF v_status IN ('completed', 'cancelled') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Academic records cannot be changed for a completed or cancelled class.';
  END IF;
END$$

DROP PROCEDURE IF EXISTS assert_trainer_assigned_before_lesson$$

CREATE PROCEDURE assert_trainer_assigned_before_lesson(
  IN p_class_id BIGINT UNSIGNED,
  IN p_trainer_id BIGINT UNSIGNED,
  IN p_starts_at DATETIME(6)
)
BEGIN
  DECLARE v_assigned_at DATETIME(6) DEFAULT NULL;
  DECLARE v_trainer_active TINYINT(1) DEFAULT 0;

  SELECT ta.assigned_at, t.is_active
  INTO v_assigned_at, v_trainer_active
  FROM trainer_assignments ta
  JOIN trainers t ON t.id = ta.trainer_id
  WHERE ta.class_id = p_class_id AND ta.trainer_id = p_trainer_id
  FOR UPDATE;

  IF v_assigned_at IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Trainer is not assigned to this class.';
  END IF;

  IF v_trainer_active = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Inactive trainers cannot be assigned to new lessons.';
  END IF;

  IF v_assigned_at > p_starts_at THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Trainer must be assigned before the lesson starts.';
  END IF;
END$$

CREATE TRIGGER trg_classes_active_course_before_insert
BEFORE INSERT ON classes FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM courses WHERE id = NEW.course_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New classes require an active course.';
  END IF;
END$$

CREATE TRIGGER trg_classes_active_course_before_update
BEFORE UPDATE ON classes FOR EACH ROW
BEGIN
  IF NEW.course_id <> OLD.course_id AND NOT EXISTS (
    SELECT 1 FROM courses WHERE id = NEW.course_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New classes require an active course.';
  END IF;
END$$

CREATE TRIGGER trg_enrollments_active_student_before_insert
BEFORE INSERT ON enrollments FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM students WHERE id = NEW.student_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New enrollments require an active student.';
  END IF;
END$$

CREATE TRIGGER trg_enrollments_active_student_before_update
BEFORE UPDATE ON enrollments FOR EACH ROW
BEGIN
  IF NEW.student_id <> OLD.student_id AND NOT EXISTS (
    SELECT 1 FROM students WHERE id = NEW.student_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New enrollments require an active student.';
  END IF;
END$$

CREATE TRIGGER trg_assignments_active_trainer_before_insert
BEFORE INSERT ON trainer_assignments FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM trainers WHERE id = NEW.trainer_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New assignments require an active trainer.';
  END IF;
END$$

CREATE TRIGGER trg_assignments_active_trainer_before_update
BEFORE UPDATE ON trainer_assignments FOR EACH ROW
BEGIN
  IF NEW.trainer_id <> OLD.trainer_id AND NOT EXISTS (
    SELECT 1 FROM trainers WHERE id = NEW.trainer_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'New assignments require an active trainer.';
  END IF;
END$$

CREATE TRIGGER trg_course_modules_active_course_before_insert
BEFORE INSERT ON course_modules FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM courses WHERE id = NEW.course_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Curriculum modules require an active course.';
  END IF;
END$$

CREATE TRIGGER trg_course_modules_active_course_before_update
BEFORE UPDATE ON course_modules FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM courses WHERE id = NEW.course_id AND is_active = 1
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Curriculum modules require an active course.';
  END IF;
END$$

DELIMITER ;
