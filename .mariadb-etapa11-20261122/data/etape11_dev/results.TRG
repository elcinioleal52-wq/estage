TYPE=TRIGGERS
triggers='CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_results_before_insert\nBEFORE INSERT ON results FOR EACH ROW\nBEGIN\n  CALL assert_class_open(NEW.class_id);\n  CALL assert_score_within_assessment(NEW.assessment_id, NEW.class_id, NEW.score);\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_results_before_update\nBEFORE UPDATE ON results FOR EACH ROW\nBEGIN\n  CALL assert_class_open(OLD.class_id);\n  IF NEW.class_id <> OLD.class_id THEN\n    CALL assert_class_open(NEW.class_id);\n  END IF;\n  CALL assert_score_within_assessment(NEW.assessment_id, NEW.class_id, NEW.score);\nEND' 'CREATE DEFINER=`etape11_validation`@`127.0.0.1` TRIGGER trg_results_before_delete\nBEFORE DELETE ON results FOR EACH ROW\nBEGIN\n  CALL assert_class_open(OLD.class_id);\nEND'
sql_modes=1411383304 1411383304 1411383304
definers='etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1' 'etape11_validation@127.0.0.1'
client_cs_names='utf8mb4' 'utf8mb4' 'utf8mb4'
connection_cl_names='utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci' 'utf8mb4_uca1400_ai_ci'
db_cl_names='utf8mb4_unicode_ci' 'utf8mb4_unicode_ci' 'utf8mb4_unicode_ci'
created=1795349873597861 1795349873728593 1795349873962750
