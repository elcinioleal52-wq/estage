INSERT INTO courses (id, name, description, duration_hours) VALUES
  (900001, 'Fundamentos de Gestão de Projetos', 'Formação fictícia para demonstração.', 24.00),
  (900002, 'Introdução à Análise de Dados', 'Formação fictícia para demonstração.', 32.00);

INSERT INTO trainers (id, first_name, last_name, email, phone) VALUES
  (900001, 'Alex', 'Formador Demo', 'alex.trainer@example.invalid', NULL),
  (900002, 'Rui', 'Formador Demo', 'rui.trainer@example.invalid', NULL);

INSERT INTO students (id, first_name, last_name, email, phone) VALUES
  (900001, 'Ana', 'Formanda Demo', 'ana.student@example.invalid', NULL),
  (900002, 'Bruno', 'Formando Demo', 'bruno.student@example.invalid', NULL),
  (900003, 'Carla', 'Formanda Demo', 'carla.student@example.invalid', NULL);

INSERT INTO classes (
  id, course_id, name, starts_on, ends_on, capacity, status, location
) VALUES
  (900001, 900001, 'Turma Demo GP-01', '2026-10-01', '2027-01-31', 12, 'active', 'Sala Demo 1'),
  (900002, 900002, 'Turma Demo AD-01', '2026-11-01', '2027-02-28', 10, 'active', 'Sala Demo 2');

INSERT INTO rooms (id, name) VALUES
  (900001, 'Sala Demo 1'),
  (900002, 'Sala Demo 2');

INSERT INTO trainer_assignments (class_id, trainer_id, assigned_at) VALUES
  (900001, 900001, '2026-09-01 09:00:00'),
  (900002, 900002, '2026-10-01 09:00:00');

INSERT INTO lessons (
  id, class_id, trainer_id, room_id, title, starts_at, ends_at, location
) VALUES
  (900001, 900001, 900001, 900001, 'Planeamento e âmbito', '2026-12-01 09:00:00', '2026-12-01 12:00:00', 'Sala Demo 1'),
  (900002, 900002, 900002, 900002, 'Preparação de dados', '2026-12-02 09:00:00', '2026-12-02 12:00:00', 'Sala Demo 2');

INSERT INTO enrollments (id, class_id, student_id, status) VALUES
  (900001, 900001, 900001, 'confirmed'),
  (900002, 900001, 900002, 'confirmed'),
  (900003, 900002, 900003, 'confirmed');

INSERT INTO attendance (class_id, lesson_id, enrollment_id, status) VALUES
  (900001, 900001, 900001, 'present'),
  (900001, 900001, 900002, 'late'),
  (900002, 900002, 900003, 'present');

INSERT INTO assessments (id, class_id, title, description, max_score, due_at) VALUES
  (900001, 900001, 'Plano de projeto', 'Avaliação fictícia de demonstração.', 20.00, '2027-01-15 17:00:00'),
  (900002, 900002, 'Exercício de exploração', 'Avaliação fictícia de demonstração.', 100.00, '2027-02-15 17:00:00');

INSERT INTO results (class_id, assessment_id, enrollment_id, score) VALUES
  (900001, 900001, 900001, 16.50),
  (900001, 900001, 900002, 18.00),
  (900002, 900002, 900003, 82.00);
