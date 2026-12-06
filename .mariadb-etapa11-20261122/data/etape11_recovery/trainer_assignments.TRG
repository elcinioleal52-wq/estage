TYPE=TRIGGERS
triggers='CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_trainer_assignments_before_insert\nBEFORE INSERT ON trainer_assignments FOR EACH ROW\nBEGIN\n  CALL assert_class_open(NEW.class_id);\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_trainer_assignments_before_update\nBEFORE UPDATE ON trainer_assignments FOR EACH ROW\nBEGIN\n  DECLARE v_late_lesson_id BIGINT UNSIGNED DEFAULT NULL;\n  CALL assert_class_open(OLD.class_id);\n  IF NEW.class_id <> OLD.class_id THEN\n    CALL assert_class_open(NEW.class_id);\n  END IF;\n  SELECT id INTO v_late_lesson_id\n  FROM lessons\n  WHERE class_id = OLD.class_id AND trainer_id = OLD.trainer_id\n    AND starts_at < NEW.assigned_at\n  LIMIT 1\n  FOR UPDATE;\n  IF v_late_lesson_id IS NOT NULL THEN\n    SIGNAL SQLSTATE \'45000\'\n      SET MESSAGE_TEXT = \'Assignment time cannot be later than an existing lesson.\';\n  END IF;\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_trainer_assignments_before_delete\nBEFORE DELETE ON trainer_assignments FOR EACH ROW\nBEGIN\n  CALL assert_class_open(OLD.class_id);\nEND'
sql_modes=1411383304 1411383304 1411383304
definers='etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1'
client_cs_names='utf8mb4' 'utf8mb4' 'utf8mb4'
connection_cl_names='utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci'
db_cl_names='utf8mb4_unicode_ci' 'utf8mb4_unicode_ci' 'utf8mb4_unicode_ci'
created=1795350209611313 1795350210023415 1795350210422563
