INSERT INTO course_modules (
  id, course_id, name, description, theory_hours, practice_hours, contents, position
) VALUES
  (910001, 900001, 'Fundamentos do projeto', 'Definição e planeamento de projetos.', 6.00, 6.00, 'Âmbito, objetivos, partes interessadas e planeamento.', 1),
  (910002, 900001, 'Execução e acompanhamento', 'Execução e controlo do trabalho do projeto.', 6.00, 6.00, 'Cronograma, riscos, comunicação e acompanhamento.', 2),
  (910003, 900002, 'Preparação e qualidade de dados', 'Recolha, limpeza e validação de dados.', 8.00, 8.00, 'Fontes, formatos, qualidade e preparação de dados.', 1),
  (910004, 900002, 'Análise e comunicação', 'Análise exploratória e comunicação de resultados.', 8.00, 8.00, 'Estatística descritiva, visualização e interpretação.', 2);

UPDATE lessons
SET module_id = 910001,
    session_type = 'theory',
    starts_at = '2026-10-05 09:00:00',
    ends_at = '2026-10-05 12:00:00'
WHERE id = 900001;

UPDATE lessons
SET module_id = 910003,
    session_type = 'theory',
    starts_at = '2026-11-02 09:00:00',
    ends_at = '2026-11-02 12:00:00'
WHERE id = 900002;

INSERT INTO lessons (
  id, class_id, module_id, session_type, trainer_id, room_id, title, starts_at, ends_at, location
) VALUES
  (910001, 900001, 910001, 'theory', 900001, 900001, 'Planeamento do projeto', '2026-10-06 09:00:00', '2026-10-06 12:00:00', 'Sala Demo 1'),
  (910002, 900001, 910001, 'practice', 900001, 900001, 'Oficina de planeamento', '2026-10-07 13:00:00', '2026-10-07 17:00:00', 'Sala Demo 1'),
  (910003, 900001, 910002, 'theory', 900001, 900001, 'Execução e acompanhamento', '2026-10-08 09:00:00', '2026-10-08 12:00:00', 'Sala Demo 1'),
  (910004, 900001, 910002, 'theory', 900001, 900001, 'Gestão de riscos', '2026-10-09 09:00:00', '2026-10-09 12:00:00', 'Sala Demo 1'),
  (910005, 900001, 910002, 'practice', 900001, 900001, 'Oficina de acompanhamento', '2026-10-10 13:00:00', '2026-10-10 17:00:00', 'Sala Demo 1'),
  (910006, 900002, 910003, 'theory', 900002, 900002, 'Qualidade e preparação de dados', '2026-11-03 09:00:00', '2026-11-03 12:00:00', 'Sala Demo 2'),
  (910007, 900002, 910003, 'practice', 900002, 900002, 'Oficina de preparação de dados', '2026-11-04 13:00:00', '2026-11-04 17:00:00', 'Sala Demo 2'),
  (910008, 900002, 910004, 'theory', 900002, 900002, 'Análise exploratória', '2026-11-05 13:00:00', '2026-11-05 17:00:00', 'Sala Demo 2'),
  (910009, 900002, 910004, 'practice', 900002, 900002, 'Oficina de visualização', '2026-11-06 13:00:00', '2026-11-06 17:00:00', 'Sala Demo 2');

INSERT INTO attendance (class_id, lesson_id, enrollment_id, status)
SELECT l.class_id, l.id, e.id, 'present'
FROM lessons l
JOIN enrollments e ON e.class_id = l.class_id AND e.status = 'confirmed'
WHERE l.id BETWEEN 910001 AND 910009;

UPDATE assessments
SET module_id = 910001,
    assessment_type_id = (SELECT id FROM assessment_types WHERE name = 'Projeto')
WHERE id = 900001;

UPDATE assessments
SET module_id = 910003,
    assessment_type_id = (SELECT id FROM assessment_types WHERE name = 'Prático')
WHERE id = 900002;

INSERT INTO assessments (
  id, class_id, module_id, assessment_type_id, title, description, max_score, due_at
) VALUES
  (910001, 900001, 910002, (SELECT id FROM assessment_types WHERE name = 'Projeto'), 'Acompanhamento do projeto', 'Avaliação fictícia do segundo módulo.', 20.00, '2026-12-15 17:00:00'),
  (910002, 900002, 910004, (SELECT id FROM assessment_types WHERE name = 'Prático'), 'Apresentação da análise', 'Avaliação fictícia do segundo módulo.', 100.00, '2026-12-20 17:00:00');

INSERT INTO results (class_id, assessment_id, enrollment_id, score) VALUES
  (900001, 910001, 900001, 17.00),
  (900001, 910001, 900002, 18.00),
  (900002, 910002, 900003, 84.00);
