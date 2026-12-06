CREATE TABLE assessment_types (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_assessment_types_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO assessment_types (name) VALUES
  ('Escrito'),
  ('Prático'),
  ('Projeto'),
  ('Oral');

CREATE TABLE academic_settings (
  id TINYINT UNSIGNED NOT NULL DEFAULT 1,
  passing_score DECIMAL(7,2) UNSIGNED NOT NULL DEFAULT 12.00,
  default_assessment_max_score DECIMAL(7,2) UNSIGNED NOT NULL DEFAULT 20.00,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  CONSTRAINT chk_academic_settings_scores CHECK (
    passing_score >= 0 AND default_assessment_max_score > 0
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO academic_settings (id) VALUES (1);

ALTER TABLE lessons
  MODIFY COLUMN status ENUM('scheduled', 'completed', 'cancelled', 'suspended') NOT NULL DEFAULT 'scheduled',
  ADD COLUMN closed_at DATETIME(6) NULL AFTER status,
  ADD COLUMN closed_by BIGINT UNSIGNED NULL AFTER closed_at,
  ADD KEY idx_lessons_status_start (status, starts_at),
  ADD CONSTRAINT fk_lessons_closed_by
    FOREIGN KEY (closed_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE attendance
  MODIFY COLUMN status ENUM('present', 'absent', 'late', 'excused', 'justified') NOT NULL,
  ADD KEY idx_attendance_class_lesson (class_id, lesson_id);

ALTER TABLE assessments
  ADD COLUMN module_id BIGINT UNSIGNED NULL AFTER class_id,
  ADD COLUMN assessment_type_id BIGINT UNSIGNED NULL AFTER module_id,
  ADD KEY idx_assessments_class_module (class_id, module_id),
  ADD CONSTRAINT fk_assessments_module
    FOREIGN KEY (module_id) REFERENCES course_modules (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  ADD CONSTRAINT fk_assessments_type
    FOREIGN KEY (assessment_type_id) REFERENCES assessment_types (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE results
  ADD COLUMN status ENUM('draft', 'submitted', 'published', 'correction_requested') NOT NULL DEFAULT 'draft' AFTER score,
  ADD COLUMN submitted_at DATETIME(6) NULL AFTER status,
  ADD COLUMN published_at DATETIME(6) NULL AFTER submitted_at,
  ADD COLUMN correction_reason TEXT NULL AFTER published_at,
  ADD COLUMN correction_requested_at DATETIME(6) NULL AFTER correction_reason,
  ADD KEY idx_results_status (status);

CREATE TABLE result_corrections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  result_id BIGINT UNSIGNED NOT NULL,
  requested_by BIGINT UNSIGNED NOT NULL,
  authorized_by BIGINT UNSIGNED NULL,
  reason TEXT NOT NULL,
  old_score DECIMAL(7,2) UNSIGNED NOT NULL,
  new_score DECIMAL(7,2) UNSIGNED NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  requested_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  resolved_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY idx_result_corrections_result_status (result_id, status),
  CONSTRAINT fk_result_corrections_result
    FOREIGN KEY (result_id) REFERENCES results (id)
    ON UPDATE RESTRICT ON DELETE CASCADE,
  CONSTRAINT fk_result_corrections_requested_by
    FOREIGN KEY (requested_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_result_corrections_authorized_by
    FOREIGN KEY (authorized_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE course_conclusions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  class_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  status ENUM('not_concluded', 'concluded') NOT NULL DEFAULT 'not_concluded',
  final_percentage DECIMAL(5,2) UNSIGNED NULL,
  concluding_user_id BIGINT UNSIGNED NULL,
  concluded_at DATETIME(6) NULL,
  details JSON NULL,
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_course_conclusions_enrollment (enrollment_id),
  UNIQUE KEY uq_course_conclusions_id_class (id, class_id),
  KEY idx_course_conclusions_status (status),
  CONSTRAINT fk_course_conclusions_enrollment
    FOREIGN KEY (enrollment_id, class_id) REFERENCES enrollments (id, class_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_course_conclusions_student
    FOREIGN KEY (student_id) REFERENCES students (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_course_conclusions_user
    FOREIGN KEY (concluding_user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  type VARCHAR(80) NOT NULL,
  title VARCHAR(180) NOT NULL,
  message VARCHAR(1000) NOT NULL,
  link VARCHAR(255) NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  read_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  KEY idx_notifications_user_read_created (user_id, is_read, created_at),
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

DELIMITER $$

CREATE PROCEDURE assert_assessment_module_matches_class(
  IN p_class_id BIGINT UNSIGNED,
  IN p_module_id BIGINT UNSIGNED
)
BEGIN
  DECLARE v_course_id BIGINT UNSIGNED;
  DECLARE v_module_course_id BIGINT UNSIGNED;

  IF p_module_id IS NOT NULL THEN
    SELECT course_id INTO v_course_id FROM classes WHERE id = p_class_id;
    SELECT course_id INTO v_module_course_id FROM course_modules WHERE id = p_module_id;
    IF v_course_id IS NULL OR v_module_course_id IS NULL OR v_course_id <> v_module_course_id THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'Assessment module must belong to the class course.';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_assessments_workflow_before_insert
BEFORE INSERT ON assessments FOR EACH ROW
BEGIN
  CALL assert_assessment_module_matches_class(NEW.class_id, NEW.module_id);
END$$

CREATE TRIGGER trg_assessments_workflow_before_update
BEFORE UPDATE ON assessments FOR EACH ROW
BEGIN
  CALL assert_assessment_module_matches_class(NEW.class_id, NEW.module_id);
END$$

CREATE TRIGGER trg_attendance_closed_lesson_before_insert
BEFORE INSERT ON attendance FOR EACH ROW
BEGIN
  DECLARE v_closed_at DATETIME(6);
  DECLARE v_status VARCHAR(16);
  SELECT closed_at, status INTO v_closed_at, v_status
  FROM lessons WHERE id = NEW.lesson_id AND class_id = NEW.class_id;
  IF v_status IN ('cancelled', 'suspended') OR v_closed_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Attendance cannot be changed for a closed or excluded lesson.';
  END IF;
END$$

CREATE TRIGGER trg_attendance_closed_lesson_before_update
BEFORE UPDATE ON attendance FOR EACH ROW
BEGIN
  DECLARE v_closed_at DATETIME(6);
  DECLARE v_status VARCHAR(16);
  SELECT closed_at, status INTO v_closed_at, v_status
  FROM lessons WHERE id = OLD.lesson_id AND class_id = OLD.class_id;
  IF v_status IN ('cancelled', 'suspended') OR v_closed_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Attendance cannot be changed after the lesson is closed.';
  END IF;
END$$

CREATE TRIGGER trg_attendance_closed_lesson_before_delete
BEFORE DELETE ON attendance FOR EACH ROW
BEGIN
  DECLARE v_closed_at DATETIME(6);
  DECLARE v_status VARCHAR(16);
  SELECT closed_at, status INTO v_closed_at, v_status
  FROM lessons WHERE id = OLD.lesson_id AND class_id = OLD.class_id;
  IF v_status IN ('cancelled', 'suspended') OR v_closed_at IS NOT NULL THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Attendance cannot be deleted after the lesson is closed.';
  END IF;
END$$

CREATE TRIGGER trg_results_submission_before_update
BEFORE UPDATE ON results FOR EACH ROW
BEGIN
  IF OLD.status = 'published' AND NEW.status = 'published' THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Published results require an authorized correction request.';
  END IF;
END$$

DELIMITER ;
