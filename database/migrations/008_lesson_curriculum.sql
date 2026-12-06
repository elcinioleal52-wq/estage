ALTER TABLE lessons
  ADD COLUMN module_id BIGINT UNSIGNED NULL AFTER class_id,
  ADD COLUMN session_type ENUM('theory', 'practice') NULL AFTER module_id,
  ADD KEY idx_lessons_class_module_type_status (class_id, module_id, session_type, status),
  ADD CONSTRAINT fk_lessons_module
    FOREIGN KEY (module_id) REFERENCES course_modules (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

DELIMITER $$

CREATE PROCEDURE assert_lesson_module_matches_class(
  IN p_class_id BIGINT UNSIGNED,
  IN p_module_id BIGINT UNSIGNED,
  IN p_session_type VARCHAR(16)
)
BEGIN
  DECLARE v_course_id BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_module_course_id BIGINT UNSIGNED DEFAULT NULL;

  IF p_module_id IS NOT NULL THEN
    SELECT course_id INTO v_course_id FROM classes WHERE id = p_class_id;
    SELECT course_id INTO v_module_course_id FROM course_modules WHERE id = p_module_id;
    IF v_course_id IS NULL OR v_module_course_id IS NULL OR v_course_id <> v_module_course_id THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Lesson module must belong to the class course.';
    END IF;
    IF p_session_type IS NULL THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Lesson session type is required when a module is selected.';
    END IF;
  ELSEIF p_session_type IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Lesson session type requires a module.';
  END IF;
END$$

CREATE TRIGGER trg_lessons_curriculum_before_insert
BEFORE INSERT ON lessons FOR EACH ROW
BEGIN
  CALL assert_lesson_module_matches_class(NEW.class_id, NEW.module_id, NEW.session_type);
END$$

CREATE TRIGGER trg_lessons_curriculum_before_update
BEFORE UPDATE ON lessons FOR EACH ROW
BEGIN
  CALL assert_lesson_module_matches_class(NEW.class_id, NEW.module_id, NEW.session_type);
END$$

DELIMITER ;
