TYPE=TRIGGERS
triggers='CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_assessments_before_insert\nBEFORE INSERT ON assessments FOR EACH ROW\nBEGIN\n  CALL assert_class_open(NEW.class_id);\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_assessments_before_update\nBEFORE UPDATE ON assessments FOR EACH ROW\nBEGIN\n  DECLARE v_result_id BIGINT UNSIGNED DEFAULT NULL;\n  CALL assert_class_open(OLD.class_id);\n  IF NEW.class_id <> OLD.class_id THEN\n    CALL assert_class_open(NEW.class_id);\n  END IF;\n  SELECT id INTO v_result_id\n  FROM results\n  WHERE assessment_id = OLD.id AND score > NEW.max_score\n  LIMIT 1\n  FOR UPDATE;\n  IF v_result_id IS NOT NULL THEN\n    SIGNAL SQLSTATE \'45000\'\n      SET MESSAGE_TEXT = \'Assessment maximum cannot be lower than an existing result.\';\n  END IF;\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_assessments_before_delete\nBEFORE DELETE ON assessments FOR EACH ROW\nBEGIN\n  CALL assert_class_open(OLD.class_id);\nEND'
sql_modes=1411383304 1411383304 1411383304
definers='etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1'
client_cs_names='utf8mb4' 'utf8mb4' 'utf8mb4'
connection_cl_names='utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci'
db_cl_names='utf8mb4_unicode_ci' 'utf8mb4_unicode_ci' 'utf8mb4_unicode_ci'
created=1795349888540034 1795349888654441 1795349888853734
