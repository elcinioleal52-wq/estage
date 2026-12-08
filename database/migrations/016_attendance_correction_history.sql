CREATE TABLE attendance_corrections (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  attendance_id BIGINT UNSIGNED NOT NULL,
  previous_status ENUM('present', 'absent', 'late', 'excused', 'justified') NOT NULL,
  new_status ENUM('present', 'absent', 'late', 'excused', 'justified') NOT NULL,
  changed_by BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(1000) NOT NULL,
  changed_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_attendance_corrections_attendance_time (attendance_id, changed_at),
  CONSTRAINT fk_attendance_corrections_attendance
    FOREIGN KEY (attendance_id) REFERENCES attendance (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_attendance_corrections_user
    FOREIGN KEY (changed_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_attendance_corrections_reason CHECK (CHAR_LENGTH(TRIM(reason)) > 0),
  CONSTRAINT chk_attendance_corrections_changed CHECK (previous_status <> new_status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TRIGGER trg_attendance_corrections_before_update
BEFORE UPDATE ON attendance_corrections FOR EACH ROW
SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'Attendance correction history is immutable.';

CREATE TRIGGER trg_attendance_corrections_before_delete
BEFORE DELETE ON attendance_corrections FOR EACH ROW
SIGNAL SQLSTATE '45000'
  SET MESSAGE_TEXT = 'Attendance correction history is immutable.';
