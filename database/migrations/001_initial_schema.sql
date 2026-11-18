CREATE TABLE courses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(150) NOT NULL,
  description TEXT NULL,
  duration_hours DECIMAL(7,2) UNSIGNED NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  CONSTRAINT chk_courses_duration CHECK (duration_hours IS NULL OR duration_hours > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE trainers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NULL,
  phone VARCHAR(32) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_trainers_name (last_name, first_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE students (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NULL,
  phone VARCHAR(32) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_students_name (last_name, first_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE classes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(150) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  capacity SMALLINT UNSIGNED NOT NULL,
  enrolled_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('planned', 'active', 'completed', 'cancelled') NOT NULL DEFAULT 'planned',
  location VARCHAR(200) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_classes_course_status (course_id, status),
  CONSTRAINT fk_classes_course
    FOREIGN KEY (course_id) REFERENCES courses (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_classes_capacity CHECK (capacity > 0),
  CONSTRAINT chk_classes_dates CHECK (ends_on >= starts_on),
  CONSTRAINT chk_classes_enrolled_capacity CHECK (enrolled_count <= capacity)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE enrollments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  status ENUM('enrolled', 'cancelled', 'completed') NOT NULL DEFAULT 'enrolled',
  enrolled_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_enrollments_class_student (class_id, student_id),
  UNIQUE KEY uq_enrollments_id_class (id, class_id),
  KEY idx_enrollments_student_status (student_id, status),
  CONSTRAINT fk_enrollments_class
    FOREIGN KEY (class_id) REFERENCES classes (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_enrollments_student
    FOREIGN KEY (student_id) REFERENCES students (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE trainer_assignments (
  class_id BIGINT UNSIGNED NOT NULL,
  trainer_id BIGINT UNSIGNED NOT NULL,
  assigned_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (class_id, trainer_id),
  KEY idx_trainer_assignments_trainer (trainer_id, class_id),
  CONSTRAINT fk_trainer_assignments_class
    FOREIGN KEY (class_id) REFERENCES classes (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_trainer_assignments_trainer
    FOREIGN KEY (trainer_id) REFERENCES trainers (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE lessons (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  trainer_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  starts_at DATETIME(6) NOT NULL,
  ends_at DATETIME(6) NOT NULL,
  location VARCHAR(200) NULL,
  status ENUM('scheduled', 'completed', 'cancelled') NOT NULL DEFAULT 'scheduled',
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_lessons_id_class (id, class_id),
  KEY idx_lessons_class_start (class_id, starts_at),
  CONSTRAINT fk_lessons_class
    FOREIGN KEY (class_id) REFERENCES classes (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_lessons_trainer_assignment
    FOREIGN KEY (class_id, trainer_id)
    REFERENCES trainer_assignments (class_id, trainer_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_lessons_times CHECK (ends_at > starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attendance (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  lesson_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  status ENUM('present', 'absent', 'late', 'excused') NOT NULL,
  recorded_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_attendance_lesson_enrollment (lesson_id, enrollment_id),
  KEY idx_attendance_lesson_class (lesson_id, class_id),
  KEY idx_attendance_enrollment_class (enrollment_id, class_id),
  CONSTRAINT fk_attendance_lesson_class
    FOREIGN KEY (lesson_id, class_id) REFERENCES lessons (id, class_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_enrollment_class
    FOREIGN KEY (enrollment_id, class_id) REFERENCES enrollments (id, class_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE assessments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NULL,
  max_score DECIMAL(7,2) UNSIGNED NOT NULL,
  due_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_assessments_id_class (id, class_id),
  KEY idx_assessments_class_due (class_id, due_at),
  CONSTRAINT fk_assessments_class
    FOREIGN KEY (class_id) REFERENCES classes (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_assessments_max_score CHECK (max_score > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE results (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  assessment_id BIGINT UNSIGNED NOT NULL,
  enrollment_id BIGINT UNSIGNED NOT NULL,
  score DECIMAL(7,2) UNSIGNED NOT NULL,
  recorded_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_results_assessment_enrollment (assessment_id, enrollment_id),
  KEY idx_results_assessment_class (assessment_id, class_id),
  KEY idx_results_enrollment_class (enrollment_id, class_id),
  CONSTRAINT fk_results_assessment_class
    FOREIGN KEY (assessment_id, class_id) REFERENCES assessments (id, class_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_results_enrollment_class
    FOREIGN KEY (enrollment_id, class_id) REFERENCES enrollments (id, class_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
