TYPE=TRIGGERS
triggers='CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_attendance_before_insert\nBEFORE INSERT ON attendance FOR EACH ROW\nBEGIN\n  CALL assert_class_open(NEW.class_id);\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_attendance_before_update\nBEFORE UPDATE ON attendance FOR EACH ROW\nBEGIN\n  CALL assert_class_open(OLD.class_id);\n  IF NEW.class_id <> OLD.class_id THEN\n    CALL assert_class_open(NEW.class_id);\n  END IF;\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_attendance_before_delete\nBEFORE DELETE ON attendance FOR EACH ROW\nBEGIN\n  CALL assert_class_open(OLD.class_id);\nEND'
sql_modes=1411383304 1411383304 1411383304
definers='etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1'
client_cs_names='utf8mb4' 'utf8mb4' 'utf8mb4'
connection_cl_names='utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci'
db_cl_names='utf8mb4_unicode_ci' 'utf8mb4_unicode_ci' 'utf8mb4_unicode_ci'
created=1795350818384572 1795350818637209 1795350819278576
