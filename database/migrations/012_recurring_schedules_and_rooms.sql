CREATE TABLE rooms (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(200) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  UNIQUE KEY uq_rooms_name (name),
  CONSTRAINT chk_rooms_is_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO rooms (name)
SELECT DISTINCT TRIM(location)
FROM (
  SELECT location FROM lessons
  UNION ALL
  SELECT location FROM classes
) legacy_locations
WHERE location IS NOT NULL AND TRIM(location) <> '';

ALTER TABLE lessons
  ADD COLUMN room_id BIGINT UNSIGNED NULL AFTER trainer_id,
  ADD COLUMN recurring_schedule_id BIGINT UNSIGNED NULL AFTER room_id,
  ADD COLUMN scheduled_on DATE NULL AFTER recurring_schedule_id,
  ADD UNIQUE KEY uq_lessons_schedule_date (recurring_schedule_id, scheduled_on),
  ADD KEY idx_lessons_room_start (room_id, starts_at),
  ADD CONSTRAINT fk_lessons_room
    FOREIGN KEY (room_id) REFERENCES rooms (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

UPDATE lessons l
JOIN rooms r ON r.name = TRIM(l.location)
SET l.room_id = r.id
WHERE l.location IS NOT NULL AND TRIM(l.location) <> '';

CREATE TABLE recurring_schedules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id BIGINT UNSIGNED NOT NULL,
  module_id BIGINT UNSIGNED NOT NULL,
  session_type ENUM('theory', 'practice') NOT NULL,
  trainer_id BIGINT UNSIGNED NOT NULL,
  room_id BIGINT UNSIGNED NOT NULL,
  starts_at TIME NOT NULL,
  ends_at TIME NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by BIGINT UNSIGNED NOT NULL,
  created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6),
  PRIMARY KEY (id),
  KEY idx_recurring_schedules_class_active (class_id, is_active),
  KEY idx_recurring_schedules_room_time (room_id, starts_at, ends_at),
  CONSTRAINT fk_recurring_schedules_class
    FOREIGN KEY (class_id) REFERENCES classes (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_recurring_schedules_module
    FOREIGN KEY (module_id) REFERENCES course_modules (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_recurring_schedules_trainer
    FOREIGN KEY (trainer_id) REFERENCES trainers (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_recurring_schedules_room
    FOREIGN KEY (room_id) REFERENCES rooms (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_recurring_schedules_creator
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_recurring_schedules_times CHECK (ends_at > starts_at),
  CONSTRAINT chk_recurring_schedules_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE recurring_schedule_days (
  schedule_id BIGINT UNSIGNED NOT NULL,
  day_of_week TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (schedule_id, day_of_week),
  CONSTRAINT fk_recurring_schedule_days_schedule
    FOREIGN KEY (schedule_id) REFERENCES recurring_schedules (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_recurring_schedule_day CHECK (day_of_week BETWEEN 1 AND 7)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE lessons
  ADD CONSTRAINT fk_lessons_recurring_schedule
    FOREIGN KEY (recurring_schedule_id) REFERENCES recurring_schedules (id)
    ON UPDATE RESTRICT ON DELETE RESTRICT;

-- Keep reservations separately so lesson triggers never read the table being written.
CREATE TABLE room_session_reservations (
  lesson_id BIGINT UNSIGNED NOT NULL,
  room_id BIGINT UNSIGNED NOT NULL,
  starts_at DATETIME(6) NOT NULL,
  ends_at DATETIME(6) NOT NULL,
  PRIMARY KEY (lesson_id),
  KEY idx_room_reservations_window (room_id, starts_at, ends_at),
  CONSTRAINT fk_room_reservations_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (id) ON DELETE CASCADE,
  CONSTRAINT fk_room_reservations_room FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE RESTRICT
) ENGINE=InnoDB;

INSERT INTO room_session_reservations (lesson_id, room_id, starts_at, ends_at)
SELECT id, room_id, starts_at, ends_at
FROM lessons
WHERE room_id IS NOT NULL AND status NOT IN ('cancelled', 'suspended');

DELIMITER $$

CREATE PROCEDURE assert_schedule_module_matches_class(
  IN p_class_id BIGINT UNSIGNED,
  IN p_module_id BIGINT UNSIGNED,
  IN p_trainer_id BIGINT UNSIGNED,
  IN p_room_id BIGINT UNSIGNED
)
BEGIN
  DECLARE v_class_course BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_module_course BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_trainer_active TINYINT(1) DEFAULT 0;
  DECLARE v_room_active TINYINT(1) DEFAULT 0;
  DECLARE v_assigned TINYINT(1) DEFAULT 0;

  SELECT c.course_id INTO v_class_course FROM classes c
    JOIN courses co ON co.id = c.course_id
    WHERE c.id = p_class_id AND c.is_archived = 0 AND co.is_active = 1 FOR UPDATE;
  SELECT course_id INTO v_module_course FROM course_modules WHERE id = p_module_id FOR UPDATE;
  IF v_class_course IS NULL OR v_module_course IS NULL OR v_class_course <> v_module_course THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'Schedule module must belong to the class course.';
  END IF;
  SELECT is_active INTO v_trainer_active FROM trainers WHERE id = p_trainer_id FOR UPDATE;
  SELECT is_active INTO v_room_active FROM rooms WHERE id = p_room_id FOR UPDATE;
  IF v_trainer_active <> 1 OR v_room_active <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Schedule trainer and room must be active.';
  END IF;
  SELECT 1 INTO v_assigned FROM trainer_assignments
    WHERE class_id = p_class_id AND trainer_id = p_trainer_id FOR UPDATE;
  IF v_assigned <> 1 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Schedule trainer must be assigned to the class.';
  END IF;
END$$

CREATE TRIGGER trg_recurring_schedules_before_insert
BEFORE INSERT ON recurring_schedules FOR EACH ROW
BEGIN
  CALL assert_schedule_module_matches_class(NEW.class_id, NEW.module_id, NEW.trainer_id, NEW.room_id);
END$$

CREATE TRIGGER trg_recurring_schedules_before_update
BEFORE UPDATE ON recurring_schedules FOR EACH ROW
BEGIN
  IF NEW.is_active = 1 THEN
    CALL assert_schedule_module_matches_class(NEW.class_id, NEW.module_id, NEW.trainer_id, NEW.room_id);
  END IF;
END$$

DROP PROCEDURE IF EXISTS assert_lesson_room_and_turn$$
CREATE PROCEDURE assert_lesson_room_and_turn(
  IN p_room_id BIGINT UNSIGNED,
  IN p_starts_at DATETIME(6),
  IN p_ends_at DATETIME(6),
  IN p_lesson_id BIGINT UNSIGNED,
  IN p_allow_legacy_roomless BOOLEAN,
  IN p_allow_legacy_window BOOLEAN
)
BEGIN
  DECLARE v_room_id BIGINT UNSIGNED DEFAULT NULL;
  DECLARE v_room_active TINYINT(1) DEFAULT 0;
  DECLARE v_conflict_id BIGINT UNSIGNED DEFAULT NULL;

  IF p_ends_at <= p_starts_at THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lesson end must be after lesson start.';
  END IF;
  IF NOT p_allow_legacy_window AND NOT (
    (TIME(p_starts_at) >= '08:00:00' AND TIME(p_ends_at) <= '12:00:00') OR
    (TIME(p_starts_at) >= '13:00:00' AND TIME(p_ends_at) <= '17:00:00') OR
    (TIME(p_starts_at) >= '18:00:00' AND TIME(p_ends_at) <= '22:00:00')
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lesson must fit within one institutional shift.';
  END IF;

  IF p_room_id IS NULL THEN
    IF NOT p_allow_legacy_roomless THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lesson room is required.';
    END IF;
  ELSE
    SELECT id, is_active INTO v_room_id, v_room_active
      FROM rooms WHERE id = p_room_id FOR UPDATE;
    IF v_room_id IS NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lesson room does not exist.';
    END IF;
    IF v_room_active <> 1 THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lesson room is inactive.';
    END IF;
    SELECT lesson_id INTO v_conflict_id FROM room_session_reservations
     WHERE room_id = p_room_id
       AND (p_lesson_id IS NULL OR lesson_id <> p_lesson_id)
       AND starts_at < p_ends_at AND ends_at > p_starts_at
     LIMIT 1 FOR UPDATE;
    IF v_conflict_id IS NOT NULL THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Room schedule conflict.';
    END IF;
  END IF;
END$$

CREATE TRIGGER trg_lessons_room_turn_before_insert
BEFORE INSERT ON lessons FOR EACH ROW
BEGIN
  CALL assert_lesson_room_and_turn(NEW.room_id, NEW.starts_at, NEW.ends_at, NULL, FALSE, FALSE);
END$$

CREATE TRIGGER trg_lessons_room_turn_before_update
BEFORE UPDATE ON lessons FOR EACH ROW
BEGIN
  CALL assert_lesson_room_and_turn(
    NEW.room_id, NEW.starts_at, NEW.ends_at, OLD.id,
    NEW.room_id IS NULL AND OLD.room_id IS NULL
      AND NEW.starts_at = OLD.starts_at AND NEW.ends_at = OLD.ends_at,
    NEW.starts_at = OLD.starts_at AND NEW.ends_at = OLD.ends_at
  );
END$$

CREATE TRIGGER trg_lessons_room_reservation_after_insert
AFTER INSERT ON lessons FOR EACH ROW
BEGIN
  IF NEW.room_id IS NOT NULL AND NEW.status NOT IN ('cancelled', 'suspended') THEN
    INSERT INTO room_session_reservations (lesson_id, room_id, starts_at, ends_at)
    VALUES (NEW.id, NEW.room_id, NEW.starts_at, NEW.ends_at);
  END IF;
END$$

CREATE TRIGGER trg_lessons_room_reservation_after_update
AFTER UPDATE ON lessons FOR EACH ROW
BEGIN
  IF NEW.room_id IS NULL OR NEW.status IN ('cancelled', 'suspended') THEN
    DELETE FROM room_session_reservations WHERE lesson_id = NEW.id;
  ELSE
    INSERT INTO room_session_reservations (lesson_id, room_id, starts_at, ends_at)
    VALUES (NEW.id, NEW.room_id, NEW.starts_at, NEW.ends_at)
    ON DUPLICATE KEY UPDATE room_id = VALUES(room_id), starts_at = VALUES(starts_at), ends_at = VALUES(ends_at);
  END IF;
END$$

DELIMITER ;
