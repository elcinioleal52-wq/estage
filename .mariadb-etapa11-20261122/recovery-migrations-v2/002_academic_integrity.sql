DELIMITER $$

CREATE PROCEDURE assert_class_open(IN p_class_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_status VARCHAR(16) DEFAULT NULL;

  SELECT status INTO v_status
  FROM classes
  WHERE id = p_class_id
  FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class does not exist.';
  END IF;

  IF v_status IN ('completed', 'cancelled') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Academic records cannot be changed for a completed or cancelled class.';
  END IF;
END$$

CREATE PROCEDURE assert_class_capacity(IN p_class_id BIGINT UNSIGNED)
BEGIN
  DECLARE v_capacity SMALLINT UNSIGNED DEFAULT NULL;
  DECLARE v_status VARCHAR(16) DEFAULT NULL;

  SELECT capacity, status INTO v_capacity, v_status
  FROM classes
  WHERE id = p_class_id
  FOR UPDATE;

  IF v_capacity IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class does not exist.';
  END IF;

  IF v_status IN ('completed', 'cancelled') THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Academic records cannot be changed for a completed or cancelled class.';
  END IF;

  UPDATE classes
  SET enrolled_count = enrolled_count + 1
  WHERE id = p_class_id AND enrolled_count < v_capacity;

  IF ROW_COUNT() = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Class capacity has been reached.';
  END IF;
END$$

CREATE PROCEDURE assert_score_within_assessment(
  IN p_assessment_id BIGINT UNSIGNED,
  IN p_class_id BIGINT UNSIGNED,
  IN p_score DECIMAL(7,2) UNSIGNED
)
BEGIN
  DECLARE v_max_score DECIMAL(7,2) UNSIGNED DEFAULT NULL;

  SELECT max_score INTO v_max_score
  FROM assessments
  WHERE id = p_assessment_id AND class_id = p_class_id
  FOR UPDATE;

  IF v_max_score IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Assessment does not exist in this class.';
  END IF;

  IF p_score > v_max_score THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Result score exceeds the assessment maximum.';
  END IF;
END$$

CREATE PROCEDURE assert_trainer_assigned_before_lesson(
  IN p_class_id BIGINT UNSIGNED,
  IN p_trainer_id BIGINT UNSIGNED,
  IN p_starts_at DATETIME(6)
)
BEGIN
  DECLARE v_assigned_at DATETIME(6) DEFAULT NULL;

  SELECT assigned_at INTO v_assigned_at
  FROM trainer_assignments
  WHERE class_id = p_class_id AND trainer_id = p_trainer_id
  FOR UPDATE;

  IF v_assigned_at IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Trainer is not assigned to this class.';
  END IF;

  IF v_assigned_at > p_starts_at THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Trainer must be assigned before the lesson starts.';
  END IF;
END$$

CREATE TRIGGER trg_enrollments_before_insert
BEFORE INSERT ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
  IF NEW.status = 'enrolled' THEN
    CALL assert_class_capacity(NEW.class_id);
  END IF;
END$$

CREATE TRIGGER trg_enrollments_before_update
BEFORE UPDATE ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;

  IF OLD.status = 'enrolled' AND
     (NEW.status <> 'enrolled' OR NEW.class_id <> OLD.class_id) THEN
    UPDATE classes SET enrolled_count = enrolled_count - 1
    WHERE id = OLD.class_id AND enrolled_count > 0;
  END IF;

  IF NEW.status = 'enrolled' AND
     (OLD.status <> 'enrolled' OR NEW.class_id <> OLD.class_id) THEN
    CALL assert_class_capacity(NEW.class_id);
  END IF;
END$$

CREATE TRIGGER trg_enrollments_before_delete
BEFORE DELETE ON enrollments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF OLD.status = 'enrolled' THEN
    UPDATE classes SET enrolled_count = enrolled_count - 1
    WHERE id = OLD.class_id AND enrolled_count > 0;
  END IF;
END$$

CREATE TRIGGER trg_trainer_assignments_before_insert
BEFORE INSERT ON trainer_assignments FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
END$$

CREATE TRIGGER trg_trainer_assignments_before_update
BEFORE UPDATE ON trainer_assignments FOR EACH ROW
BEGIN
  DECLARE v_late_lesson_id BIGINT UNSIGNED DEFAULT NULL;
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;

  SELECT id INTO v_late_lesson_id
  FROM lessons
  WHERE class_id = OLD.class_id AND trainer_id = OLD.trainer_id
    AND starts_at < NEW.assigned_at
  LIMIT 1
  FOR UPDATE;

  IF v_late_lesson_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Assignment time cannot be later than an existing lesson.';
  END IF;
END$$

CREATE TRIGGER trg_trainer_assignments_before_delete
BEFORE DELETE ON trainer_assignments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
END$$

CREATE TRIGGER trg_lessons_before_insert
BEFORE INSERT ON lessons FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
  CALL assert_trainer_assigned_before_lesson(NEW.class_id, NEW.trainer_id, NEW.starts_at);
END$$

CREATE TRIGGER trg_lessons_before_update
BEFORE UPDATE ON lessons FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;
  CALL assert_trainer_assigned_before_lesson(NEW.class_id, NEW.trainer_id, NEW.starts_at);
END$$

CREATE TRIGGER trg_lessons_before_delete
BEFORE DELETE ON lessons FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
END$$

CREATE TRIGGER trg_attendance_before_insert
BEFORE INSERT ON attendance FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
END$$

CREATE TRIGGER trg_attendance_before_update
BEFORE UPDATE ON attendance FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;
END$$

CREATE TRIGGER trg_attendance_before_delete
BEFORE DELETE ON attendance FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
END$$

CREATE TRIGGER trg_assessments_before_insert
BEFORE INSERT ON assessments FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
END$$

CREATE TRIGGER trg_assessments_before_update
BEFORE UPDATE ON assessments FOR EACH ROW
BEGIN
  DECLARE v_result_id BIGINT UNSIGNED DEFAULT NULL;
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;

  SELECT id INTO v_result_id
  FROM results
  WHERE assessment_id = OLD.id AND score > NEW.max_score
  LIMIT 1
  FOR UPDATE;

  IF v_result_id IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Assessment maximum cannot be lower than an existing result.';
  END IF;
END$$

CREATE TRIGGER trg_assessments_before_delete
BEFORE DELETE ON assessments FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
END$$

CREATE TRIGGER trg_results_before_insert
BEFORE INSERT ON results FOR EACH ROW
BEGIN
  CALL assert_class_open(NEW.class_id);
  CALL assert_score_within_assessment(NEW.assessment_id, NEW.class_id, NEW.score);
END$$

CREATE TRIGGER trg_results_before_update
BEFORE UPDATE ON results FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
  IF NEW.class_id <> OLD.class_id THEN
    CALL assert_class_open(NEW.class_id);
  END IF;
  CALL assert_score_within_assessment(NEW.assessment_id, NEW.class_id, NEW.score);
END$$

CREATE TRIGGER trg_results_before_delete
BEFORE DELETE ON results FOR EACH ROW
BEGIN
  CALL assert_class_open(OLD.class_id);
END$$

DELIMITER ;
