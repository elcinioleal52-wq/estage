import { ApiError } from "../utils/api-error.js";

const trainerRole = "trainer";

function assertAffected(result, message) {
  if (result.affectedRows === 0) {
    throw new ApiError(404, "NOT_FOUND", message);
  }
}

async function transaction(pool, operation) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await operation(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      error.rollbackError = rollbackError;
    }
    throw error;
  } finally {
    connection.release();
  }
}

export function createAcademicService(pool) {
  async function requireTrainerAssignment(connection, trainerId, classId) {
    if (!trainerId) {
      throw new ApiError(403, "FORBIDDEN", "The trainer account is not associated with a trainer.");
    }
    const [rows] = await connection.execute(
      "SELECT 1 FROM trainer_assignments WHERE trainer_id = ? AND class_id = ? LIMIT 1",
      [trainerId, classId],
    );
    if (!rows.length) {
      throw new ApiError(403, "FORBIDDEN", "The class is outside the trainer's assigned classes.");
    }
  }

  async function assertClassAccess(connection, user, classId) {
    if (user.role === trainerRole) {
      await requireTrainerAssignment(connection, user.trainerId, classId);
    }
  }

  async function notifyRoles(connection, roles, type, title, message, link) {
    const placeholders = roles.map(() => "?").join(", ");
    await connection.execute(
      `INSERT INTO notifications (user_id, type, title, message, link)
       SELECT id, ?, ?, ?, ? FROM users WHERE role IN (${placeholders}) AND is_active = TRUE`,
      [type, title, message, link, ...roles],
    );
  }

  async function notifyClassTrainers(connection, classId, type, title, message, link) {
    await connection.execute(
      `INSERT INTO notifications (user_id, type, title, message, link)
       SELECT DISTINCT u.id, ?, ?, ?, ?
       FROM trainer_assignments ta
       JOIN users u ON u.trainer_id = ta.trainer_id AND u.role = 'trainer' AND u.is_active = TRUE
       WHERE ta.class_id = ?`,
      [type, title, message, link, classId],
    );
  }

  async function loadConclusion(connection, enrollmentId, user) {
    const [enrollmentRows] = await connection.execute(
      `SELECT e.id, e.class_id, e.student_id, c.course_id, c.name AS class_name,
        s.first_name, s.last_name
       FROM enrollments e
       JOIN classes c ON c.id = e.class_id
       JOIN students s ON s.id = e.student_id
       WHERE e.id = ? LIMIT 1`,
      [enrollmentId],
    );
    const enrollment = enrollmentRows[0];
    if (!enrollment) throw new ApiError(404, "NOT_FOUND", "Enrollment not found.");
    await assertClassAccess(connection, user, enrollment.class_id);

    const [[settings]] = await connection.execute(
      "SELECT passing_score FROM academic_settings WHERE id = 1",
    );
    const minimumScore = Number(settings.passing_score);
    const [modules] = await connection.execute(
      `SELECT id, name, theory_hours, practice_hours, position
       FROM course_modules WHERE course_id = ? ORDER BY position`,
      [enrollment.course_id],
    );
    const [hours] = await connection.execute(
      `SELECT l.module_id, l.session_type,
        SUM(TIMESTAMPDIFF(SECOND, l.starts_at, l.ends_at)) / 3600 AS completed_hours
       FROM lessons l
       JOIN attendance a ON a.lesson_id = l.id AND a.enrollment_id = ?
       WHERE l.class_id = ? AND l.module_id IS NOT NULL
         AND l.status = 'completed' AND l.closed_at IS NOT NULL
         AND l.starts_at <= CURRENT_TIMESTAMP(6)
         AND a.status IN ('present', 'late')
       GROUP BY l.module_id, l.session_type`,
      [enrollmentId, enrollment.class_id],
    );
    const [assessmentRows] = await connection.execute(
      `SELECT a.id, a.module_id, a.title, a.max_score, r.score, r.status
       FROM assessments a
       LEFT JOIN results r ON r.assessment_id = a.id AND r.enrollment_id = ?
       WHERE a.class_id = ? AND a.module_id IS NOT NULL
       ORDER BY a.module_id, a.id`,
      [enrollmentId, enrollment.class_id],
    );
    const [storedConclusion] = await connection.execute(
      "SELECT status, concluded_at FROM course_conclusions WHERE enrollment_id = ? LIMIT 1",
      [enrollmentId],
    );

    const moduleDetails = modules.map((module) => {
      const moduleId = String(module.id);
      const realizedTheory = Number(hours
        .filter((row) => String(row.module_id) === moduleId && row.session_type === "theory")
        .reduce((sum, row) => sum + Number(row.completed_hours), 0).toFixed(2));
      const realizedPractice = Number(hours
        .filter((row) => String(row.module_id) === moduleId && row.session_type === "practice")
        .reduce((sum, row) => sum + Number(row.completed_hours), 0).toFixed(2));
      const moduleAssessments = assessmentRows
        .filter((assessment) => String(assessment.module_id) === moduleId)
        .map((assessment) => ({
          id: String(assessment.id),
          title: assessment.title,
          score: assessment.score === null ? null : Number(assessment.score),
          status: assessment.status,
          passed: assessment.status === "published" &&
            Number(assessment.score) >= minimumScore,
        }));
      const theoryHoursMet = realizedTheory >= Number(module.theory_hours);
      const practiceHoursMet = realizedPractice >= Number(module.practice_hours);
      const assessmentScoresMet = moduleAssessments.length > 0 &&
        moduleAssessments.every((assessment) => assessment.passed);
      return {
        id: String(module.id),
        name: module.name,
        planned_theory_hours: Number(module.theory_hours),
        completed_theory_hours: realizedTheory,
        theory_hours_met: theoryHoursMet,
        planned_practice_hours: Number(module.practice_hours),
        completed_practice_hours: realizedPractice,
        practice_hours_met: practiceHoursMet,
        minimum_score: minimumScore,
        assessments: moduleAssessments,
        assessments_met: assessmentScoresMet,
        complete: theoryHoursMet && practiceHoursMet && assessmentScoresMet,
      };
    });
    const eligible = moduleDetails.length > 0 &&
      moduleDetails.every((module) => module.complete);
    return {
      enrollment_id: String(enrollment.id),
      class_id: String(enrollment.class_id),
      class_name: enrollment.class_name,
      student_name: `${enrollment.first_name} ${enrollment.last_name}`,
      status: storedConclusion[0]?.status === "concluded" ? "concluded" : "not_concluded",
      eligible,
      concluded_at: storedConclusion[0]?.concluded_at ?? null,
      minimum_score: minimumScore,
      modules: moduleDetails,
    };
  }

  return {
    async attendanceSummary({ enrollmentId, classId, from, to }, user) {
      const connection = await pool.getConnection();
      try {
        const [enrollments] = await connection.execute(
          "SELECT id FROM enrollments WHERE id = ? AND class_id = ? LIMIT 1",
          [enrollmentId, classId],
        );
        if (!enrollments.length) {
          throw new ApiError(404, "NOT_FOUND", "Enrollment not found in this class.");
        }
        await assertClassAccess(connection, user, classId);
        const clauses = [
          "l.class_id = ?",
          "l.status = 'completed'",
          "l.closed_at IS NOT NULL",
          "l.starts_at <= CURRENT_TIMESTAMP(6)",
        ];
        const values = [enrollmentId, classId];
        if (from) {
          clauses.push("DATE(l.starts_at) >= ?");
          values.push(from);
        }
        if (to) {
          clauses.push("DATE(l.starts_at) <= ?");
          values.push(to);
        }
        const [[summary]] = await connection.execute(
          `SELECT COUNT(l.id) AS sessions,
            COALESCE(SUM(CASE WHEN a.status IN ('present', 'late') THEN 1 ELSE 0 END), 0) AS attended
           FROM lessons l
           LEFT JOIN attendance a ON a.lesson_id = l.id AND a.enrollment_id = ?
           WHERE ${clauses.join(" AND ")}`,
          values,
        );
        const sessions = Number(summary.sessions);
        const attended = Number(summary.attended);
        return {
          enrollment_id: String(enrollmentId),
          class_id: String(classId),
          from: from ?? null,
          to: to ?? null,
          sessions,
          attended,
          absent: Math.max(sessions - attended, 0),
          percentage: sessions === 0 ? 0 : Number(((attended / sessions) * 100).toFixed(2)),
        };
      } finally {
        connection.release();
      }
    },

    async getAttendanceSheet(lessonId, user) {
      const connection = await pool.getConnection();
      try {
        const [lessons] = await connection.execute(
          `SELECT l.id, l.class_id, l.title, l.starts_at, l.ends_at, l.status, l.closed_at,
            c.name AS class_name, co.name AS course_name
           FROM lessons l JOIN classes c ON c.id = l.class_id
           JOIN courses co ON co.id = c.course_id WHERE l.id = ? LIMIT 1`,
          [lessonId],
        );
        const lesson = lessons[0];
        if (!lesson) throw new ApiError(404, "NOT_FOUND", "Session not found.");
        await assertClassAccess(connection, user, lesson.class_id);
        const [rows] = await connection.execute(
          `SELECT e.id AS enrollment_id, s.first_name, s.last_name,
            a.status AS attendance_status, a.updated_at AS attendance_updated_at
           FROM enrollments e JOIN students s ON s.id = e.student_id
           LEFT JOIN attendance a ON a.enrollment_id = e.id AND a.lesson_id = ?
           WHERE e.class_id = ? AND e.status = 'confirmed'
           ORDER BY s.last_name, s.first_name`,
          [lessonId, lesson.class_id],
        );
        const [history] = await connection.execute(
          `SELECT ac.id, ac.previous_status, ac.new_status, ac.reason, ac.changed_at,
            u.email AS changed_by, s.first_name, s.last_name
           FROM attendance_corrections ac
           JOIN attendance a ON a.id = ac.attendance_id
           JOIN enrollments e ON e.id = a.enrollment_id
           JOIN students s ON s.id = e.student_id
           JOIN users u ON u.id = ac.changed_by
           WHERE a.lesson_id = ?
           ORDER BY ac.changed_at DESC, ac.id DESC
           LIMIT 100`,
          [lessonId],
        );
        const sessionFinished =
          new Date(String(lesson.ends_at).replace(" ", "T")).getTime() <= Date.now();
        return {
          lesson: {
            id: String(lesson.id),
            class_id: String(lesson.class_id),
            class_name: lesson.class_name,
            course_name: lesson.course_name,
            title: lesson.title,
            starts_at: lesson.starts_at,
            ends_at: lesson.ends_at,
            status: lesson.status,
            closed_at: lesson.closed_at,
            can_edit:
              ["trainer", "institution_staff"].includes(user.role) &&
              !lesson.closed_at &&
              !["completed", "cancelled", "suspended"].includes(lesson.status) &&
              sessionFinished,
          },
          students: rows.map((row) => ({
            enrollment_id: String(row.enrollment_id),
            name: `${row.first_name} ${row.last_name}`,
            status: row.attendance_status,
            updated_at: row.attendance_updated_at,
          })),
          history: history.map((row) => ({
            id: String(row.id),
            student: `${row.first_name} ${row.last_name}`,
            previous_status: row.previous_status,
            new_status: row.new_status,
            reason: row.reason,
            changed_at: row.changed_at,
            changed_by: row.changed_by,
          })),
        };
      } finally {
        connection.release();
      }
    },

    async saveAttendanceSheet(lessonId, entries, reason, user) {
      if (!["trainer", "institution_staff"].includes(user.role)) {
        throw new ApiError(403, "FORBIDDEN", "Only trainers and the institution operator can manage attendance.");
      }
      return transaction(pool, async (connection) => {
        const [lessons] = await connection.execute(
          "SELECT id, class_id, status, closed_at, starts_at, ends_at FROM lessons WHERE id = ? LIMIT 1 FOR UPDATE",
          [lessonId],
        );
        const lesson = lessons[0];
        if (!lesson) throw new ApiError(404, "NOT_FOUND", "Session not found.");
        if (user.role === trainerRole) {
          await requireTrainerAssignment(connection, user.trainerId, lesson.class_id);
        }
        if (
          lesson.closed_at ||
          ["completed", "cancelled", "suspended"].includes(lesson.status)
        ) {
          throw new ApiError(409, "LESSON_CLOSED", "Attendance cannot be changed for this session.");
        }
        if (new Date(String(lesson.ends_at).replace(" ", "T")).getTime() > Date.now()) {
          throw new ApiError(409, "SESSION_NOT_FINISHED", "Attendance can only be recorded after the session has finished.");
        }
        const [enrollments] = await connection.execute(
          "SELECT id FROM enrollments WHERE class_id = ? AND status = 'confirmed' ORDER BY id FOR UPDATE",
          [lesson.class_id],
        );
        const expected = new Set(enrollments.map((row) => String(row.id)));
        if (entries.length !== expected.size || entries.some((entry) => !expected.has(entry.enrollment_id))) {
          throw new ApiError(400, "VALIDATION_ERROR", "The attendance sheet must include every active enrollment exactly once.");
        }
        const [attendanceRows] = await connection.execute(
          `SELECT id, enrollment_id, status, updated_at
           FROM attendance WHERE lesson_id = ? ORDER BY enrollment_id FOR UPDATE`,
          [lessonId],
        );
        const existingByEnrollment = new Map(
          attendanceRows.map((row) => [String(row.enrollment_id), row]),
        );
        for (const entry of entries) {
          const existing = existingByEnrollment.get(entry.enrollment_id);
          const versionMatches = existing
            ? String(existing.updated_at) === entry.expected_updated_at
            : entry.expected_updated_at === null;
          if (!versionMatches) {
            throw new ApiError(
              409,
              "ATTENDANCE_CONFLICT",
              "The attendance sheet changed after it was loaded. Reload it before saving.",
            );
          }
        }
        const corrections = entries.filter((entry) => {
          const existing = existingByEnrollment.get(entry.enrollment_id);
          return existing && existing.status !== entry.status;
        });
        if (corrections.length && !reason?.trim()) {
          throw new ApiError(400, "VALIDATION_ERROR", "A justification is required to correct recorded attendance.");
        }
        let corrected = 0;
        for (const entry of entries) {
          const existing = existingByEnrollment.get(entry.enrollment_id);
          if (!existing) {
            await connection.execute(
              `INSERT INTO attendance (class_id, lesson_id, enrollment_id, status)
               VALUES (?, ?, ?, ?)`,
              [lesson.class_id, lessonId, entry.enrollment_id, entry.status],
            );
            continue;
          }
          if (existing.status === entry.status) continue;
          await connection.execute(
            `INSERT INTO attendance_corrections
              (attendance_id, previous_status, new_status, changed_by, reason)
             VALUES (?, ?, ?, ?, ?)`,
            [existing.id, existing.status, entry.status, user.id, reason.trim()],
          );
          const [updateResult] = await connection.execute(
            `UPDATE attendance SET status = ?
             WHERE id = ? AND updated_at = ?`,
            [entry.status, existing.id, existing.updated_at],
          );
          if (updateResult.affectedRows !== 1) {
            throw new ApiError(
              409,
              "ATTENDANCE_CONFLICT",
              "The attendance sheet changed while it was being saved. Reload it before retrying.",
            );
          }
          corrected += 1;
        }
        return { saved: entries.length, corrected };
      });
    },

    async closeSession(lessonId, user) {
      return transaction(pool, async (connection) => {
        const [rows] = await connection.execute(
          "SELECT id, class_id, title, starts_at, ends_at, status, closed_at FROM lessons WHERE id = ? LIMIT 1 FOR UPDATE",
          [lessonId],
        );
        const lesson = rows[0];
        if (!lesson) throw new ApiError(404, "NOT_FOUND", "Session not found.");
        if (lesson.closed_at || lesson.status === "completed") {
          throw new ApiError(409, "SESSION_CLOSED", "This session is already closed.");
        }
        if (["cancelled", "suspended"].includes(lesson.status)) {
          throw new ApiError(409, "SESSION_EXCLUDED", "Cancelled or suspended sessions cannot be closed as completed.");
        }
        if (new Date(String(lesson.ends_at).replace(" ", "T")).getTime() > Date.now()) {
          throw new ApiError(409, "SESSION_NOT_FINISHED", "A session cannot be closed before it has finished.");
        }
        const [classRows] = await connection.execute(
          "SELECT id FROM classes WHERE id = ? LIMIT 1 FOR UPDATE",
          [lesson.class_id],
        );
        if (!classRows.length) {
          throw new ApiError(404, "NOT_FOUND", "Class not found.");
        }
        const [[pendingAttendance]] = await connection.execute(
          `SELECT COUNT(*) AS total
           FROM enrollments e
           LEFT JOIN attendance a
             ON a.lesson_id = ? AND a.enrollment_id = e.id
           WHERE e.class_id = ? AND e.status = 'confirmed' AND a.id IS NULL`,
          [lessonId, lesson.class_id],
        );
        const pendingCount = Number(pendingAttendance.total);
        if (pendingCount > 0) {
          throw new ApiError(
            409,
            "ATTENDANCE_INCOMPLETE",
            `The session cannot be closed while ${pendingCount} attendance record${pendingCount === 1 ? " is" : "s are"} missing.`,
            [{ type: "presenças pendentes", count: pendingCount }],
          );
        }
        await connection.execute(
          `UPDATE lessons SET status = 'completed', closed_at = CURRENT_TIMESTAMP(6), closed_by = ?
           WHERE id = ?`,
          [user.id, lessonId],
        );
        await notifyClassTrainers(
          connection,
          lesson.class_id,
          "session_closed",
          "Sessão encerrada",
          `A sessão "${lesson.title}" foi encerrada pelo operador.`,
          `#/attendance`,
        );
        return { id: String(lessonId), status: "completed" };
      });
    },

    getSettings: async () => {
      const [[settings]] = await pool.execute(
        `SELECT passing_score, default_assessment_max_score, updated_at
         FROM academic_settings WHERE id = 1`,
      );
      return settings;
    },

    updateSettings: async ({ passingScore, maximumScore }) => {
      if (passingScore > maximumScore) {
        throw new ApiError(400, "VALIDATION_ERROR", "The passing score cannot exceed the assessment maximum.");
      }
      await pool.execute(
        `UPDATE academic_settings
         SET passing_score = ?, default_assessment_max_score = ? WHERE id = 1`,
        [passingScore, maximumScore],
      );
      const [[settings]] = await pool.execute(
        `SELECT passing_score, default_assessment_max_score, updated_at
         FROM academic_settings WHERE id = 1`,
      );
      return settings;
    },

    listAssessmentTypes: async (includeInactive = false) => {
      const [rows] = await pool.execute(
        `SELECT id, name, is_active FROM assessment_types
         ${includeInactive ? "" : "WHERE is_active = TRUE"}
         ORDER BY name`,
      );
      return rows;
    },

    async createAssessmentType({ name }) {
      const [result] = await pool.execute(
        "INSERT INTO assessment_types (name) VALUES (?)",
        [name],
      );
      const [[row]] = await pool.execute(
        "SELECT id, name, is_active FROM assessment_types WHERE id = ?",
        [result.insertId],
      );
      return row;
    },

    async updateAssessmentType(id, { name, isActive }) {
      const [result] = await pool.execute(
        `UPDATE assessment_types SET name = COALESCE(?, name),
          is_active = COALESCE(?, is_active) WHERE id = ?`,
        [name ?? null, isActive ?? null, id],
      );
      assertAffected(result, "Assessment type not found.");
      const [[row]] = await pool.execute(
        "SELECT id, name, is_active FROM assessment_types WHERE id = ?",
        [id],
      );
      return row;
    },

    async getGradebook(assessmentId, user) {
      const connection = await pool.getConnection();
      try {
        const [assessments] = await connection.execute(
          `SELECT a.id, a.class_id, a.module_id, a.assessment_type_id, a.title,
            a.description, a.due_at, a.max_score, a.created_at,
            c.name AS class_name, co.name AS course_name, cm.name AS module_name,
            at.name AS assessment_type_name
           FROM assessments a
           JOIN classes c ON c.id = a.class_id
           JOIN courses co ON co.id = c.course_id
           LEFT JOIN course_modules cm ON cm.id = a.module_id
           LEFT JOIN assessment_types at ON at.id = a.assessment_type_id
           WHERE a.id = ? LIMIT 1`,
          [assessmentId],
        );
        const assessment = assessments[0];
        if (!assessment) throw new ApiError(404, "NOT_FOUND", "Assessment not found.");
        await assertClassAccess(connection, user, assessment.class_id);
        const [rows] = await connection.execute(
          `SELECT e.id AS enrollment_id, s.first_name, s.last_name,
            r.id AS result_id, r.score, r.status AS result_status
           FROM enrollments e
           JOIN students s ON s.id = e.student_id
           LEFT JOIN results r ON r.assessment_id = ? AND r.enrollment_id = e.id
           WHERE e.class_id = ? AND e.status = 'confirmed'
           ORDER BY s.last_name, s.first_name`,
          [assessmentId, assessment.class_id],
        );
        return {
          assessment: {
            ...assessment,
            id: String(assessment.id),
            class_id: String(assessment.class_id),
            module_id: assessment.module_id === null ? null : String(assessment.module_id),
            assessment_type_id: assessment.assessment_type_id === null
              ? null
              : String(assessment.assessment_type_id),
            max_score: Number(assessment.max_score),
          },
          students: rows.map((row) => ({
            enrollment_id: String(row.enrollment_id),
            name: `${row.first_name} ${row.last_name}`,
            result_id: row.result_id === null ? null : String(row.result_id),
            score: row.score === null ? null : Number(row.score),
            status: row.result_status,
          })),
        };
      } finally {
        connection.release();
      }
    },

    async classModules(classId, user) {
      const connection = await pool.getConnection();
      try {
        await assertClassAccess(connection, user, classId);
        const [rows] = await connection.execute(
          `SELECT cm.id, cm.name, cm.description, cm.theory_hours,
            cm.practice_hours, cm.position
           FROM classes c
           JOIN course_modules cm ON cm.course_id = c.course_id
           WHERE c.id = ? ORDER BY cm.position`,
          [classId],
        );
        return rows.map((row) => ({ ...row, id: String(row.id) }));
      } finally {
        connection.release();
      }
    },

    async submitGradebook(assessmentId, entries, user) {
      return transaction(pool, async (connection) => {
        const [assessmentRows] = await connection.execute(
          "SELECT id, class_id, max_score, title FROM assessments WHERE id = ? LIMIT 1 FOR UPDATE",
          [assessmentId],
        );
        const assessment = assessmentRows[0];
        if (!assessment) throw new ApiError(404, "NOT_FOUND", "Assessment not found.");
        await requireTrainerAssignment(connection, user.trainerId, assessment.class_id);
        const [enrollments] = await connection.execute(
          "SELECT id FROM enrollments WHERE class_id = ? AND status = 'confirmed' ORDER BY id FOR UPDATE",
          [assessment.class_id],
        );
        const expected = new Set(enrollments.map((row) => String(row.id)));
        if (entries.length !== expected.size || entries.some((entry) => !expected.has(entry.enrollment_id))) {
          throw new ApiError(400, "VALIDATION_ERROR", "The gradebook must include every active enrollment exactly once.");
        }
        for (const entry of entries) {
          if (entry.score > Number(assessment.max_score)) {
            throw new ApiError(400, "VALIDATION_ERROR", "A score exceeds the assessment maximum.");
          }
        }
        const [existingRows] = await connection.execute(
          "SELECT id, enrollment_id, status FROM results WHERE assessment_id = ? FOR UPDATE",
          [assessmentId],
        );
        const existing = new Map(existingRows.map((row) => [String(row.enrollment_id), row]));
        if (existingRows.some((row) => !["draft", "submitted"].includes(row.status))) {
          throw new ApiError(409, "GRADEBOOK_LOCKED", "Published or correction-pending grades cannot be changed in this gradebook.");
        }
        if (existingRows.some((row) => row.status === "submitted")) {
          throw new ApiError(409, "GRADEBOOK_SUBMITTED", "A submitted gradebook cannot be submitted again.");
        }
        for (const entry of entries) {
          const prior = existing.get(entry.enrollment_id);
          if (prior) {
            await connection.execute(
              "UPDATE results SET score = ?, status = 'submitted', submitted_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
              [entry.score, prior.id],
            );
          } else {
            await connection.execute(
              `INSERT INTO results
                (class_id, assessment_id, enrollment_id, score, status, submitted_at)
               VALUES (?, ?, ?, ?, 'submitted', CURRENT_TIMESTAMP(6))`,
              [assessment.class_id, assessmentId, entry.enrollment_id, entry.score],
            );
          }
        }
        await notifyRoles(
          connection,
          ["admin", "institution_staff"],
          "gradebook_submitted",
          "Pauta submetida",
          `A pauta "${assessment.title}" foi submetida para validação.`,
          "#/results",
        );
        return { assessment_id: String(assessmentId), submitted: entries.length };
      });
    },

    async requestCorrection(resultId, { reason }, user) {
      return transaction(pool, async (connection) => {
        const [rows] = await connection.execute(
          `SELECT r.id, r.class_id, r.score, r.status, a.title
           FROM results r JOIN assessments a ON a.id = r.assessment_id
           WHERE r.id = ? LIMIT 1 FOR UPDATE`,
          [resultId],
        );
        const result = rows[0];
        if (!result) throw new ApiError(404, "NOT_FOUND", "Result not found.");
        await requireTrainerAssignment(connection, user.trainerId, result.class_id);
        if (result.status !== "published") {
          throw new ApiError(409, "RESULT_NOT_PUBLISHED", "Only published results can be corrected.");
        }
        await connection.execute(
          `INSERT INTO result_corrections
            (result_id, requested_by, reason, old_score)
           VALUES (?, ?, ?, ?)`,
          [resultId, user.id, reason, result.score],
        );
        await connection.execute(
          `UPDATE results SET status = 'correction_requested',
            correction_reason = ?, correction_requested_at = CURRENT_TIMESTAMP(6)
           WHERE id = ?`,
          [reason, resultId],
        );
        await notifyRoles(
          connection,
          ["admin", "institution_staff"],
          "correction_requested",
          "Pedido de correção de nota",
          `Foi solicitado um ajuste justificado para "${result.title}".`,
          "#/results",
        );
        return { result_id: String(resultId), status: "correction_requested" };
      });
    },

    async pendingCorrections() {
      const [rows] = await pool.execute(
        `SELECT rc.id, rc.result_id, rc.reason, rc.old_score, rc.requested_at,
          a.title AS assessment_title, a.max_score, c.name AS class_name,
          CONCAT_WS(' ', s.first_name, s.last_name) AS student_name
         FROM result_corrections rc
         JOIN results r ON r.id = rc.result_id
         JOIN assessments a ON a.id = r.assessment_id
         JOIN classes c ON c.id = r.class_id
         JOIN enrollments e ON e.id = r.enrollment_id
         JOIN students s ON s.id = e.student_id
         WHERE rc.status = 'pending'
         ORDER BY rc.requested_at, rc.id`,
      );
      return rows.map((row) => ({
        ...row,
        id: String(row.id),
        result_id: String(row.result_id),
        old_score: Number(row.old_score),
        max_score: Number(row.max_score),
      }));
    },

    async resolveCorrection(correctionId, { approved, newScore }, user) {
      return transaction(pool, async (connection) => {
        const [rows] = await connection.execute(
          `SELECT rc.id, rc.result_id, rc.status, rc.reason, r.class_id,
            r.assessment_id, a.max_score, a.title
           FROM result_corrections rc
           JOIN results r ON r.id = rc.result_id
           JOIN assessments a ON a.id = r.assessment_id
           WHERE rc.id = ? LIMIT 1 FOR UPDATE`,
          [correctionId],
        );
        const correction = rows[0];
        if (!correction) throw new ApiError(404, "NOT_FOUND", "Correction request not found.");
        if (correction.status !== "pending") {
          throw new ApiError(409, "CORRECTION_RESOLVED", "This correction request has already been resolved.");
        }
        if (approved && (newScore === undefined || newScore > Number(correction.max_score))) {
          throw new ApiError(400, "VALIDATION_ERROR", "An approved correction requires a score within the assessment maximum.");
        }
        if (approved) {
          await connection.execute(
            `UPDATE results SET score = ?, status = 'submitted',
              submitted_at = CURRENT_TIMESTAMP(6), correction_reason = NULL,
              correction_requested_at = NULL
             WHERE id = ?`,
            [newScore, correction.result_id],
          );
        } else {
          await connection.execute(
            `UPDATE results SET status = 'published', correction_reason = NULL,
              correction_requested_at = NULL
             WHERE id = ?`,
            [correction.result_id],
          );
        }
        await connection.execute(
          `UPDATE result_corrections SET status = ?, authorized_by = ?,
            new_score = ?, resolved_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
          [approved ? "approved" : "rejected", user.id, approved ? newScore : null, correctionId],
        );
        await notifyClassTrainers(
          connection,
          correction.class_id,
          "correction_resolved",
          approved ? "Correção autorizada" : "Correção recusada",
          `O pedido de correção para "${correction.title}" foi ${approved ? "autorizado" : "recusado"}.`,
          "#/results",
        );
        return { correction_id: String(correctionId), status: approved ? "approved" : "rejected" };
      });
    },

    async publishGradebook(assessmentId, user) {
      return transaction(pool, async (connection) => {
        const [assessments] = await connection.execute(
          "SELECT id, class_id, title, max_score FROM assessments WHERE id = ? LIMIT 1 FOR UPDATE",
          [assessmentId],
        );
        const assessment = assessments[0];
        if (!assessment) throw new ApiError(404, "NOT_FOUND", "Assessment not found.");
        const [enrollments] = await connection.execute(
          "SELECT id FROM enrollments WHERE class_id = ? AND status = 'confirmed' ORDER BY id FOR UPDATE",
          [assessment.class_id],
        );
        const [results] = await connection.execute(
          "SELECT id, enrollment_id, status, score FROM results WHERE assessment_id = ? FOR UPDATE",
          [assessmentId],
        );
        const byEnrollment = new Map(results.map((row) => [String(row.enrollment_id), row]));
        if (enrollments.length === 0 || enrollments.some((enrollment) => {
          const result = byEnrollment.get(String(enrollment.id));
          return !result || result.status !== "submitted";
        })) {
          throw new ApiError(409, "GRADEBOOK_INCOMPLETE", "All active learners must have a submitted grade before publication.");
        }
        const invalidScore = results.find((result) =>
          !Number.isFinite(Number(result.score)) ||
          Number(result.score) < 0 ||
          Number(result.score) > Number(assessment.max_score)
        );
        if (invalidScore) {
          throw new ApiError(
            409,
            "INVALID_RESULT_SCORE",
            "The gradebook contains a score outside the assessment scale and cannot be published.",
          );
        }
        await connection.execute(
          `UPDATE results SET status = 'published', published_at = CURRENT_TIMESTAMP(6)
           WHERE assessment_id = ? AND status = 'submitted'`,
          [assessmentId],
        );
        await notifyClassTrainers(
          connection,
          assessment.class_id,
          "results_published",
          "Resultados publicados",
          `Os resultados de "${assessment.title}" foram publicados.`,
          "#/results",
        );
        return { assessment_id: String(assessmentId), published: enrollments.length };
      });
    },

    async getConclusion(enrollmentId, user) {
      const connection = await pool.getConnection();
      try {
        return await loadConclusion(connection, enrollmentId, user);
      } finally {
        connection.release();
      }
    },

    async confirmEnrollment(enrollmentId, user) {
      if (user.role !== "institution_staff") {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Only the institution operator can confirm enrollments.",
        );
      }
      return transaction(pool, async (connection) => {
        const [rows] = await connection.execute(
          "SELECT id, status FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
          [enrollmentId],
        );
        if (!rows.length) throw new ApiError(404, "NOT_FOUND", "Enrollment not found.");
        if (rows[0].status !== "pending") {
          throw new ApiError(
            409,
            "INVALID_ENROLLMENT_TRANSITION",
            `The enrollment cannot be confirmed from ${rows[0].status}.`,
          );
        }
        await connection.execute(
          "UPDATE enrollments SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
          [enrollmentId],
        );
        return { id: String(enrollmentId), status: "confirmed" };
      });
    },

    async conclude(enrollmentId, user) {
      return transaction(pool, async (connection) => {
        if (user.role !== "institution_staff") {
          throw new ApiError(
            403,
            "FORBIDDEN",
            "Only the institution operator can conclude enrollments.",
          );
        }
        const [enrollments] = await connection.execute(
          "SELECT status FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
          [enrollmentId],
        );
        if (!enrollments.length) {
          throw new ApiError(404, "NOT_FOUND", "Enrollment not found.");
        }
        if (enrollments[0].status !== "confirmed") {
          throw new ApiError(
            409,
            "ENROLLMENT_NOT_ELIGIBLE",
            "Only a confirmed enrollment can be concluded.",
          );
        }
        const report = await loadConclusion(connection, enrollmentId, user);
        if (!report.eligible) {
          throw new ApiError(409, "CONCLUSION_REQUIREMENTS_PENDING", "Course requirements are incomplete.");
        }
        await connection.execute(
          `INSERT INTO course_conclusions
            (enrollment_id, class_id, student_id, status, concluding_user_id, concluded_at, details)
           SELECT e.id, e.class_id, e.student_id, 'concluded', ?, CURRENT_TIMESTAMP(6), ?
           FROM enrollments e WHERE e.id = ?
           ON DUPLICATE KEY UPDATE status = 'concluded', concluding_user_id = VALUES(concluding_user_id),
             concluded_at = VALUES(concluded_at), details = VALUES(details)`,
          [user.id, JSON.stringify(report.modules), enrollmentId],
        );
        await connection.execute(
          "UPDATE enrollments SET status = 'completed', updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
          [enrollmentId],
        );
        return { ...report, status: "concluded" };
      });
    },

    async notifications(userId) {
      const [rows] = await pool.execute(
        `SELECT id, type, title, message, link, is_read, created_at, read_at
         FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`,
        [userId],
      );
      const [[count]] = await pool.execute(
        "SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = FALSE",
        [userId],
      );
      return { unread: Number(count.unread), data: rows };
    },

    async markNotificationRead(notificationId, userId) {
      const [result] = await pool.execute(
        `UPDATE notifications SET is_read = TRUE,
          read_at = COALESCE(read_at, CURRENT_TIMESTAMP(6))
         WHERE id = ? AND user_id = ?`,
        [notificationId, userId],
      );
      assertAffected(result, "Notification not found.");
    },
  };
}
