CREATE TABLE course_modules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  theory_hours DECIMAL(7,2) UNSIGNED NOT NULL,
  practice_hours DECIMAL(7,2) UNSIGNED NOT NULL,
  contents MEDIUMTEXT NOT NULL,
  position BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_course_modules_course_position (course_id, position),
  CONSTRAINT fk_course_modules_course
    FOREIGN KEY (course_id) REFERENCES courses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_course_modules_theory_hours CHECK (theory_hours >= 0),
  CONSTRAINT chk_course_modules_practice_hours CHECK (practice_hours >= 0),
  CONSTRAINT chk_course_modules_position CHECK (position > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
