import { ApiError } from "../utils/api-error.js";
import {
  getLifecycleColumns,
  hasLifecycleColumn,
} from "../database/lifecycle-columns.js";

const deleteDependencyQueries = Object.freeze({
  courses: [
    { singular: "turma", plural: "turmas", sql: "SELECT COUNT(*) AS total FROM classes WHERE course_id = ?" },
    { singular: "módulo curricular", plural: "módulos curriculares", sql: "SELECT COUNT(*) AS total FROM course_modules WHERE course_id = ?" },
  ],
  classes: [
    { singular: "inscrição", plural: "inscrições", sql: "SELECT COUNT(*) AS total FROM enrollments WHERE class_id = ?" },
    { singular: "atribuição", plural: "atribuições", sql: "SELECT COUNT(*) AS total FROM trainer_assignments WHERE class_id = ?" },
    { singular: "aula", plural: "aulas", sql: "SELECT COUNT(*) AS total FROM lessons WHERE class_id = ?" },
    { singular: "presença", plural: "presenças", sql: "SELECT COUNT(*) AS total FROM attendance WHERE class_id = ?" },
    { singular: "avaliação", plural: "avaliações", sql: "SELECT COUNT(*) AS total FROM assessments WHERE class_id = ?" },
    { singular: "resultado", plural: "resultados", sql: "SELECT COUNT(*) AS total FROM results WHERE class_id = ?" },
    { singular: "conclusão", plural: "conclusões", sql: "SELECT COUNT(*) AS total FROM course_conclusions WHERE class_id = ?" },
  ],
  students: [
    { singular: "inscrição", plural: "inscrições", sql: "SELECT COUNT(*) AS total FROM enrollments WHERE student_id = ?" },
    { singular: "presença", plural: "presenças", sql: "SELECT COUNT(*) AS total FROM attendance a JOIN enrollments e ON e.id = a.enrollment_id AND e.class_id = a.class_id WHERE e.student_id = ?" },
    { singular: "resultado", plural: "resultados", sql: "SELECT COUNT(*) AS total FROM results r JOIN enrollments e ON e.id = r.enrollment_id AND e.class_id = r.class_id WHERE e.student_id = ?" },
    { singular: "conclusão", plural: "conclusões", sql: "SELECT COUNT(*) AS total FROM course_conclusions WHERE student_id = ?" },
  ],
  trainers: [
    { singular: "atribuição académica", plural: "atribuições académicas", sql: "SELECT COUNT(*) AS total FROM trainer_assignments WHERE trainer_id = ?" },
    { singular: "aula", plural: "aulas", sql: "SELECT COUNT(*) AS total FROM lessons WHERE trainer_id = ?" },
    { singular: "conta associada", plural: "contas associadas", sql: "SELECT COUNT(*) AS total FROM users WHERE trainer_id = ?" },
  ],
  enrollments: [
    { singular: "presença", plural: "presenças", sql: "SELECT COUNT(*) AS total FROM attendance WHERE enrollment_id = ?" },
    { singular: "resultado", plural: "resultados", sql: "SELECT COUNT(*) AS total FROM results WHERE enrollment_id = ?" },
    { singular: "conclusão", plural: "conclusões", sql: "SELECT COUNT(*) AS total FROM course_conclusions WHERE enrollment_id = ?" },
  ],
  trainer_assignments: [
    { singular: "aula", plural: "aulas", sql: "SELECT COUNT(*) AS total FROM lessons WHERE class_id = ? AND trainer_id = ?" },
  ],
  lessons: [
    { singular: "presença", plural: "presenças", sql: "SELECT COUNT(*) AS total FROM attendance WHERE lesson_id = ?" },
  ],
  assessments: [
    { singular: "resultado", plural: "resultados", sql: "SELECT COUNT(*) AS total FROM results WHERE assessment_id = ?" },
  ],
  results: [
    { singular: "pedido de correção", plural: "pedidos de correção", sql: "SELECT COUNT(*) AS total FROM result_corrections WHERE result_id = ?" },
  ],
  course_modules: [
    { singular: "aula", plural: "aulas", sql: "SELECT COUNT(*) AS total FROM lessons WHERE module_id = ?" },
    { singular: "avaliação", plural: "avaliações", sql: "SELECT COUNT(*) AS total FROM assessments WHERE module_id = ?" },
  ],
});

const deletionSubjects = Object.freeze({
  courses: {
    blocked: "Este curso possui",
    preserve: "Arquive-o para preservar o histórico.",
  },
  classes: {
    blocked: "Não é possível eliminar esta turma porque existem",
    preserve: "Arquive-a para preservar o histórico.",
  },
  students: {
    blocked: "Não é possível eliminar este formando porque existem",
    preserve: "Desative-o para preservar o histórico académico.",
  },
  trainers: {
    blocked: "Não é possível eliminar este formador porque existem",
    preserve: "Desative-o para impedir novas atribuições.",
  },
  enrollments: {
    blocked: "Não é possível eliminar esta inscrição porque existem",
    preserve: "Os registos académicos têm de ser preservados.",
  },
  trainer_assignments: {
    blocked: "Não é possível eliminar esta atribuição porque existem",
    preserve: "Transfira as aulas para outro formador elegível da turma antes de eliminar a atribuição.",
  },
  lessons: {
    blocked: "Não é possível eliminar esta aula porque existem",
    preserve: "As presenças associadas têm de ser preservadas.",
  },
  assessments: {
    blocked: "Não é possível eliminar esta avaliação porque existem",
    preserve: "Os resultados associados têm de ser preservados.",
  },
  results: {
    blocked: "Não é possível eliminar este resultado porque existem",
    preserve: "O histórico de correções tem de ser preservado.",
  },
  course_modules: {
    blocked: "Não é possível eliminar este módulo porque existem",
    preserve: "As aulas e avaliações associadas têm de ser preservadas.",
  },
});

async function findDeleteDependencies(connection, table, keyValues) {
  const checks = deleteDependencyQueries[table] ?? [];
  const values = table === "trainer_assignments"
    ? [keyValues.class_id, keyValues.trainer_id]
    : [keyValues.id];
  const dependencies = [];
  for (const check of checks) {
    const [rows] = await connection.execute(check.sql, values);
    const count = Number(rows[0]?.total ?? 0);
    if (count > 0) {
      dependencies.push({
        type: check.plural,
        count,
        label: count === 1 ? check.singular : check.plural,
      });
    }
  }
  return dependencies;
}

function deletionConflict(table, dependencies) {
  const subject = deletionSubjects[table];
  const description = dependencies
    .map(({ count, label }) => `${count} ${label}`)
    .join(", ");
  const message = subject
    ? `${subject.blocked} ${description}. ${subject.preserve}`
    : `Não é possível eliminar este registo porque existem ${description}.`;
  return new ApiError(409, "DELETE_RESTRICTED", message, dependencies);
}

function keyWhere(definition, keyValues) {
  return {
    sql: definition.keyFields
      .map((field) => `\`${definition.table}\`.\`${field}\` = ?`)
      .join(" AND "),
    values: definition.keyFields.map((field) => keyValues[field]),
  };
}

function trainerScope(definition, trainerId) {
  if (!trainerId) return { sql: "1 = 0", values: [] };
  const table = definition.table;
  if (table === "classes") {
    return {
      sql: "EXISTS (SELECT 1 FROM trainer_assignments ta WHERE ta.class_id = classes.id AND ta.trainer_id = ?)",
      values: [trainerId],
    };
  }
  if (["lessons", "attendance", "assessments", "results", "enrollments"].includes(table)) {
    return {
      sql: `EXISTS (SELECT 1 FROM trainer_assignments ta WHERE ta.class_id = \`${table}\`.class_id AND ta.trainer_id = ?)`,
      values: [trainerId],
    };
  }
  if (table === "trainer_assignments") {
    return { sql: "`trainer_id` = ?", values: [trainerId] };
  }
  if (table === "trainers") {
    return { sql: "`id` = ?", values: [trainerId] };
  }
  if (table === "students") {
    return {
      sql: "EXISTS (SELECT 1 FROM enrollments e JOIN trainer_assignments ta ON ta.class_id = e.class_id WHERE e.student_id = students.id AND ta.trainer_id = ?)",
      values: [trainerId],
    };
  }
  return { sql: "1 = 0", values: [] };
}

export function createResourceRepository(pool, definition) {
  const table = `\`${definition.table}\``;
  const presentationFields = definition.presentation?.fields ?? [];
  const joins = definition.presentation?.joins?.join("\n") ?? "";
  async function selectedFields() {
    const fields = [`${table}.*`, ...presentationFields];
    if (["courses", "trainers", "students", "classes"].includes(definition.table)) {
      const lifecycleColumns = await getLifecycleColumns(pool);
      if (["courses", "trainers", "students"].includes(definition.table)) {
        const supportsLifecycle = hasLifecycleColumn(
          lifecycleColumns,
          definition.table,
          "is_active",
        );
        if (!supportsLifecycle) fields.push("1 AS is_active");
        fields.push(`${supportsLifecycle ? "1" : "0"} AS lifecycle_supported`);
      } else {
        const supportsLifecycle = hasLifecycleColumn(
          lifecycleColumns,
          "classes",
          "is_archived",
        );
        if (!supportsLifecycle) fields.push("0 AS is_archived");
        fields.push(`${supportsLifecycle ? "1" : "0"} AS lifecycle_supported`);
      }
    }
    return fields.join(", ");
  }

  return {
    async list({ limit, offset, search, active_only: activeOnly, ...filters }, authUser = null) {
      const clauses = [];
      const values = [];
      const selected = await selectedFields();
      if (activeOnly !== undefined) {
        const lifecycleColumns = await getLifecycleColumns(pool);
        if (["courses", "trainers", "students"].includes(definition.table)) {
          if (hasLifecycleColumn(lifecycleColumns, definition.table, "is_active")) {
            clauses.push(`${table}.\`is_active\` = ?`);
            values.push(activeOnly ? 1 : 0);
          }
        } else if (definition.table === "classes") {
          const conditions = [];
          if (hasLifecycleColumn(lifecycleColumns, "classes", "is_archived")) {
            conditions.push(activeOnly
              ? `${table}.\`is_archived\` = 0`
              : `${table}.\`is_archived\` = 1`);
          }
          if (activeOnly) {
            conditions.push(`${table}.\`status\` IN ('planned', 'active')`);
            if (hasLifecycleColumn(lifecycleColumns, "courses", "is_active")) {
              conditions.push("courses.is_active = 1");
            }
          }
          if (conditions.length > 0) clauses.push(conditions.join(" AND "));
        }
      }
      if (authUser?.role === "trainer") {
        const scope = trainerScope(definition, authUser.trainerId);
        clauses.push(scope.sql);
        values.push(...scope.values);
      }

      for (const [field, value] of Object.entries(filters)) {
        if (value !== undefined) {
          clauses.push(`${table}.\`${field}\` = ?`);
          values.push(value);
        }
      }

      if (search && definition.searchFields.length > 0) {
        const searchFields = [...definition.searchFields];
        const fullNameSearch = ["students", "trainers"].includes(
          definition.table,
        );
        const searchConditions = searchFields.map(
          (field) => `${table}.\`${field}\` LIKE ?`,
        );
        if (fullNameSearch) {
          searchConditions.push(
            `CONCAT_WS(' ', ${table}.\`first_name\`, ${table}.\`last_name\`) LIKE ?`,
          );
        }
        clauses.push(
          `(${searchConditions.join(" OR ")})`,
        );
        values.push(...Array(searchConditions.length).fill(`%${search}%`));
      } else if (search && definition.table === "enrollments") {
        clauses.push(`(
          students.first_name LIKE ? OR
          students.last_name LIKE ? OR
          classes.name LIKE ? OR
          courses.name LIKE ?
        )`);
        values.push(...Array(4).fill(`%${search}%`));
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const [rows, countRows] = await Promise.all([
        pool.execute(
          `SELECT ${selected} FROM ${table}
           ${joins} ${where}
           ORDER BY ${definition.orderBy.map((field) => `${table}.\`${field}\``).join(", ")}
           LIMIT ? OFFSET ?`,
          [...values, limit, offset],
        ),
        pool.execute(
          `SELECT COUNT(*) AS total FROM ${table}
           ${joins} ${where}`,
          values,
        ),
      ]);

      return {
        data: rows[0],
        pagination: {
          limit,
          offset,
          total: Number(countRows[0][0].total),
        },
      };
    },

    async get(keyValues, authUser = null, queryExecutor = pool) {
      const where = keyWhere(definition, keyValues);
      if (authUser?.role === "trainer") {
        const scope = trainerScope(definition, authUser.trainerId);
        const [rows] = await queryExecutor.execute(
          `SELECT ${await selectedFields()} FROM ${table} ${joins}
           WHERE ${where.sql} AND ${scope.sql} LIMIT 1`,
          [...where.values, ...scope.values],
        );
        return rows[0] ?? null;
      }
      const [rows] = await queryExecutor.execute(
        `SELECT ${await selectedFields()} FROM ${table} ${joins}
         WHERE ${where.sql} LIMIT 1`,
        where.values,
      );
      return rows[0] ?? null;
    },

    async create(data, authUser = null, queryExecutor = pool) {
      if (authUser?.role === "trainer") {
        if (!authUser.trainerId || !data.class_id) {
          throw new ApiError(403, "FORBIDDEN", "Trainer class authorization is incomplete.");
        }
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const [assignmentRows] = await connection.execute(
            `SELECT class_id FROM trainer_assignments
             WHERE class_id = ? AND trainer_id = ?
             LIMIT 1 FOR UPDATE`,
            [data.class_id, authUser.trainerId],
          );
          if (assignmentRows.length === 0) {
            throw new ApiError(403, "FORBIDDEN", "The resource is outside the trainer's assigned classes.");
          }

          if (definition.table === "attendance") {
            const [lessonRows] = await connection.execute(
              "SELECT class_id FROM lessons WHERE id = ? LIMIT 1 FOR UPDATE",
              [data.lesson_id],
            );
            const [enrollmentRows] = await connection.execute(
              "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
              [data.enrollment_id],
            );
            if (
              !lessonRows[0] ||
              !enrollmentRows[0] ||
              String(lessonRows[0].class_id) !== String(data.class_id) ||
              String(enrollmentRows[0].class_id) !== String(data.class_id)
            ) {
              throw new ApiError(403, "FORBIDDEN", "The lesson or enrollment is outside the requested class.");
            }
          }
          if (definition.table === "results") {
            const [assessmentRows] = await connection.execute(
              "SELECT class_id FROM assessments WHERE id = ? LIMIT 1 FOR UPDATE",
              [data.assessment_id],
            );
            const [enrollmentRows] = await connection.execute(
              "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
              [data.enrollment_id],
            );
            if (
              !assessmentRows[0] ||
              !enrollmentRows[0] ||
              String(assessmentRows[0].class_id) !== String(data.class_id) ||
              String(enrollmentRows[0].class_id) !== String(data.class_id)
            ) {
              throw new ApiError(403, "FORBIDDEN", "The assessment or enrollment is outside the requested class.");
            }
          }

          const fields = Object.keys(data);
          const [result] = await connection.execute(
            `INSERT INTO \`${definition.table}\`
             (${fields.map((field) => `\`${field}\``).join(", ")})
             VALUES (${fields.map(() => "?").join(", ")})`,
            fields.map((field) => data[field]),
          );
          await connection.commit();
          const keyValues = Object.fromEntries(
            definition.keyFields.map((field) => [
              field,
              data[field] ?? result.insertId,
            ]),
          );
          return this.get(keyValues);
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }
      if (definition.table === "enrollments") {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const enrollmentData = { ...data, status: "pending" };
          const fields = Object.keys(enrollmentData);
          const [result] = await connection.execute(
            `INSERT INTO \`${definition.table}\`
             (${fields.map((field) => `\`${field}\``).join(", ")})
             VALUES (${fields.map(() => "?").join(", ")})`,
             fields.map((field) => enrollmentData[field]),
          );
          await connection.commit();
          return this.get(
            { id: String(result.insertId) },
            authUser,
          );
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }
      const fields = Object.keys(data);
      const placeholders = fields.map(() => "?").join(", ");
      const [result] = await queryExecutor.execute(
        `INSERT INTO \`${definition.table}\`
          (${fields.map((field) => `\`${field}\``).join(", ")})
         VALUES (${placeholders})`,
        fields.map((field) => data[field]),
      );

      const keyValues = Object.fromEntries(
        definition.keyFields.map((field) => [
          field,
          data[field] ?? result.insertId,
        ]),
      );
      return this.get(keyValues, authUser, queryExecutor);
    },

    async update(keyValues, data, authUser = null, queryExecutor = pool) {
      if (authUser?.role === "trainer") {
        if (!authUser.trainerId) {
          throw new ApiError(403, "FORBIDDEN", "Trainer class authorization is incomplete.");
        }
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const where = keyWhere(definition, keyValues);
          const [recordRows] = await connection.execute(
            `SELECT * FROM \`${definition.table}\`
             WHERE ${where.sql} LIMIT 1 FOR UPDATE`,
            where.values,
          );
          const current = recordRows[0];
          if (!current) {
            await connection.rollback();
            return null;
          }
          if (definition.table === "assessments") {
            const [submittedRows] = await connection.execute(
              `SELECT id FROM results
               WHERE assessment_id = ?
                 AND status IN ('submitted', 'published', 'correction_requested')
               LIMIT 1 FOR UPDATE`,
              [keyValues.id],
            );
            if (submittedRows.length > 0) {
              throw new ApiError(
                409,
                "ASSESSMENT_LOCKED",
                "An assessment with submitted results can only be changed through an authorized workflow.",
              );
            }
          }
          const currentClassId = String(current.class_id);
          const targetClassId = String(data.class_id ?? current.class_id);
          const authorizedClassIds = [
            ...new Set([currentClassId, targetClassId]),
          ].sort();
          const [assignmentRows] = await connection.execute(
            `SELECT class_id FROM trainer_assignments
             WHERE trainer_id = ?
               AND class_id IN (${authorizedClassIds.map(() => "?").join(", ")})
             ORDER BY class_id FOR UPDATE`,
            [authUser.trainerId, ...authorizedClassIds],
          );
          const assignedClassIds = new Set(
            assignmentRows.map((row) => String(row.class_id)),
          );
          if (
            !assignedClassIds.has(currentClassId) ||
            !assignedClassIds.has(targetClassId)
          ) {
            throw new ApiError(403, "FORBIDDEN", "The resource is outside the trainer's assigned classes.");
          }

          if (definition.table === "attendance") {
            const lessonId = data.lesson_id ?? current.lesson_id;
            const enrollmentId = data.enrollment_id ?? current.enrollment_id;
            const [lessonRows] = await connection.execute(
              "SELECT class_id FROM lessons WHERE id = ? LIMIT 1 FOR UPDATE",
              [lessonId],
            );
            const [enrollmentRows] = await connection.execute(
              "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
              [enrollmentId],
            );
            if (
              !lessonRows[0] ||
              !enrollmentRows[0] ||
              String(lessonRows[0].class_id) !== targetClassId ||
              String(enrollmentRows[0].class_id) !== targetClassId
            ) {
              throw new ApiError(403, "FORBIDDEN", "The lesson or enrollment is outside the requested class.");
            }
          }
          if (definition.table === "results") {
            const assessmentId = data.assessment_id ?? current.assessment_id;
            const enrollmentId = data.enrollment_id ?? current.enrollment_id;
            const [assessmentRows] = await connection.execute(
              "SELECT class_id FROM assessments WHERE id = ? LIMIT 1 FOR UPDATE",
              [assessmentId],
            );
            const [enrollmentRows] = await connection.execute(
              "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
              [enrollmentId],
            );
            if (
              !assessmentRows[0] ||
              !enrollmentRows[0] ||
              String(assessmentRows[0].class_id) !== targetClassId ||
              String(enrollmentRows[0].class_id) !== targetClassId
            ) {
              throw new ApiError(403, "FORBIDDEN", "The assessment or enrollment is outside the requested class.");
            }
          }

          const fields = Object.keys(data).filter(
            (field) => !definition.keyFields.includes(field),
          );
          if (fields.length > 0) {
            await connection.execute(
              `UPDATE \`${definition.table}\`
               SET ${fields.map((field) => `\`${field}\` = ?`).join(", ")}
               WHERE ${where.sql}`,
              [...fields.map((field) => data[field]), ...where.values],
            );
          }
          await connection.commit();
          return this.get(keyValues);
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }
      if (definition.table === "assessments") {
        const connection = await pool.getConnection();
        try {
          await connection.beginTransaction();
          const where = keyWhere(definition, keyValues);
          const [assessmentRows] = await connection.execute(
            `SELECT id FROM ${table} WHERE ${where.sql} LIMIT 1 FOR UPDATE`,
            where.values,
          );
          if (assessmentRows.length === 0) {
            await connection.rollback();
            return null;
          }
          const [submittedRows] = await connection.execute(
            `SELECT id FROM results
             WHERE assessment_id = ?
               AND status IN ('submitted', 'published', 'correction_requested')
             LIMIT 1 FOR UPDATE`,
            [keyValues.id],
          );
          if (submittedRows.length > 0) {
            throw new ApiError(
              409,
              "ASSESSMENT_LOCKED",
              "An assessment with submitted results can only be changed through an authorized workflow.",
            );
          }
          const fields = Object.keys(data).filter(
            (field) => !definition.keyFields.includes(field),
          );
          if (fields.length > 0) {
            await connection.execute(
              `UPDATE ${table}
               SET ${fields.map((field) => `\`${field}\` = ?`).join(", ")}
               WHERE ${where.sql}`,
              [...fields.map((field) => data[field]), ...where.values],
            );
          }
          await connection.commit();
          return this.get(keyValues);
        } catch (error) {
          await connection.rollback();
          throw error;
        } finally {
          connection.release();
        }
      }
      const fields = Object.keys(data).filter(
        (field) => !definition.keyFields.includes(field),
      );
      if (fields.length > 0) {
        const where = keyWhere(definition, keyValues);
        await queryExecutor.execute(
          `UPDATE \`${definition.table}\`
           SET ${fields.map((field) => `\`${field}\` = ?`).join(", ")}
           WHERE ${where.sql}`,
          [...fields.map((field) => data[field]), ...where.values],
        );
      }
      return this.get(keyValues, authUser, queryExecutor);
    },

    async getTrainerAssignmentTransferOptions(keyValues) {
      if (definition.table !== "trainer_assignments") {
        throw new ApiError(400, "INVALID_OPERATION", "This resource does not support lesson transfer.");
      }
      const [assignmentRows] = await pool.execute(
        `SELECT ta.class_id, ta.trainer_id, ta.assigned_at,
                c.name AS class_name,
                CONCAT_WS(' ', source.first_name, source.last_name) AS trainer_name
         FROM trainer_assignments ta
         JOIN classes c ON c.id = ta.class_id
         JOIN trainers source ON source.id = ta.trainer_id
         WHERE ta.class_id = ? AND ta.trainer_id = ? LIMIT 1`,
        [keyValues.class_id, keyValues.trainer_id],
      );
      const assignment = assignmentRows[0];
      if (!assignment) {
        throw new ApiError(404, "NOT_FOUND", "The trainer assignment was not found.");
      }

      const [lessons] = await pool.execute(
        `SELECT l.id, l.title, l.starts_at, l.ends_at, l.location, l.status,
                cm.name AS module_name
         FROM lessons l
         LEFT JOIN course_modules cm ON cm.id = l.module_id
         WHERE l.class_id = ? AND l.trainer_id = ?
         ORDER BY l.starts_at, l.id`,
        [keyValues.class_id, keyValues.trainer_id],
      );

      let candidates = [];
      if (lessons.length > 0) {
        const lifecycleColumns = await getLifecycleColumns(pool);
        const activeTrainerClause = hasLifecycleColumn(
          lifecycleColumns,
          "trainers",
          "is_active",
        ) ? "AND target.is_active = 1" : "";
        const [candidateRows] = await pool.execute(
          `SELECT ta.trainer_id AS id, ta.assigned_at,
                  CONCAT_WS(' ', target.first_name, target.last_name) AS name
           FROM trainer_assignments ta
           JOIN trainers target ON target.id = ta.trainer_id
           WHERE ta.class_id = ? AND ta.trainer_id <> ?
             AND ta.assigned_at <= (
               SELECT MIN(lesson_start.starts_at)
               FROM lessons lesson_start
               WHERE lesson_start.class_id = ta.class_id
                 AND lesson_start.trainer_id = ?
             ) ${activeTrainerClause}
             AND NOT EXISTS (
               SELECT 1
               FROM lessons source
               JOIN lessons existing
                 ON existing.trainer_id = ta.trainer_id
                AND existing.id <> source.id
                AND existing.status NOT IN ('cancelled', 'suspended')
                AND existing.starts_at < source.ends_at
                AND existing.ends_at > source.starts_at
               WHERE source.class_id = ta.class_id
                 AND source.trainer_id = ?
                 AND source.status NOT IN ('cancelled', 'suspended')
             )
           ORDER BY target.last_name, target.first_name, target.id`,
          [
            keyValues.class_id,
            keyValues.trainer_id,
            keyValues.trainer_id,
            keyValues.trainer_id,
          ],
        );
        candidates = candidateRows.map((candidate) => ({
          ...candidate,
          id: String(candidate.id),
        }));
      }

      return {
        assignment: {
          class_id: String(assignment.class_id),
          trainer_id: String(assignment.trainer_id),
          class_name: assignment.class_name,
          trainer_name: assignment.trainer_name,
          assigned_at: assignment.assigned_at,
        },
        lessons: lessons.map((lesson) => ({
          ...lesson,
          id: String(lesson.id),
        })),
        candidates,
      };
    },

    async transferAndDeleteTrainerAssignment(keyValues, newTrainerId) {
      if (definition.table !== "trainer_assignments") {
        throw new ApiError(400, "INVALID_OPERATION", "This resource does not support lesson transfer.");
      }
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [classRows] = await connection.execute(
          "SELECT id FROM classes WHERE id = ? LIMIT 1 FOR UPDATE",
          [keyValues.class_id],
        );
        if (!classRows.length) {
          throw new ApiError(404, "NOT_FOUND", "The class was not found.");
        }

        const [sourceAssignments] = await connection.execute(
          `SELECT class_id, trainer_id FROM trainer_assignments
           WHERE class_id = ? AND trainer_id = ? LIMIT 1 FOR UPDATE`,
          [keyValues.class_id, keyValues.trainer_id],
        );
        if (!sourceAssignments.length) {
          throw new ApiError(404, "NOT_FOUND", "The trainer assignment was not found.");
        }
        if (String(newTrainerId) === String(keyValues.trainer_id)) {
          throw new ApiError(400, "INVALID_TRANSFER", "Choose a different trainer for the transfer.");
        }

        const [lessons] = await connection.execute(
          `SELECT id, starts_at, ends_at, status FROM lessons
           WHERE class_id = ? AND trainer_id = ?
           ORDER BY starts_at, id FOR UPDATE`,
          [keyValues.class_id, keyValues.trainer_id],
        );

        if (lessons.length > 0) {
          const [targetAssignments] = await connection.execute(
            `SELECT ta.assigned_at,
                    ta.assigned_at <= (
                      SELECT MIN(lesson_start.starts_at)
                      FROM lessons lesson_start
                      WHERE lesson_start.class_id = ta.class_id
                        AND lesson_start.trainer_id = ?
                    ) AS assigned_in_time
             FROM trainer_assignments ta
             WHERE ta.class_id = ? AND ta.trainer_id = ? LIMIT 1 FOR UPDATE`,
            [keyValues.trainer_id, keyValues.class_id, newTrainerId],
          );
          if (!targetAssignments.length) {
            throw new ApiError(
              409,
              "TRAINER_NOT_ASSIGNED",
              "The receiving trainer must already be assigned to this class.",
            );
          }
          if (!targetAssignments[0].assigned_in_time) {
            throw new ApiError(
              409,
              "TRAINER_ASSIGNMENT_TOO_LATE",
              "The receiving trainer was assigned after one or more lessons begin.",
            );
          }

          const lifecycleColumns = await getLifecycleColumns(pool);
          if (hasLifecycleColumn(lifecycleColumns, "trainers", "is_active")) {
            const [trainerRows] = await connection.execute(
              "SELECT is_active FROM trainers WHERE id = ? LIMIT 1 FOR UPDATE",
              [newTrainerId],
            );
            if (!trainerRows[0] || Number(trainerRows[0].is_active) !== 1) {
              throw new ApiError(
                409,
                "RELATED_RECORD_INACTIVE",
                "The receiving trainer is inactive.",
              );
            }
          }

          const [conflicts] = await connection.execute(
            `SELECT existing.id
             FROM lessons source
             JOIN lessons existing
               ON existing.trainer_id = ?
              AND existing.id <> source.id
              AND existing.status NOT IN ('cancelled', 'suspended')
              AND existing.starts_at < source.ends_at
              AND existing.ends_at > source.starts_at
             WHERE source.class_id = ? AND source.trainer_id = ?
               AND source.status NOT IN ('cancelled', 'suspended')
             LIMIT 1 FOR UPDATE`,
            [newTrainerId, keyValues.class_id, keyValues.trainer_id],
          );
          if (conflicts.length > 0) {
            throw new ApiError(
              409,
              "TRAINER_SCHEDULE_CONFLICT",
              "The receiving trainer has another lesson during one of the affected time slots.",
            );
          }

          for (const lesson of lessons) {
            const [result] = await connection.execute(
              `UPDATE lessons SET trainer_id = ?
               WHERE id = ? AND class_id = ? AND trainer_id = ?`,
              [newTrainerId, lesson.id, keyValues.class_id, keyValues.trainer_id],
            );
            if (result.affectedRows !== 1) {
              throw new ApiError(
                409,
                "TRANSFER_INCOMPLETE",
                "Not all affected lessons could be transferred.",
              );
            }
          }
        }

        const [deleted] = await connection.execute(
          "DELETE FROM trainer_assignments WHERE class_id = ? AND trainer_id = ?",
          [keyValues.class_id, keyValues.trainer_id],
        );
        if (deleted.affectedRows !== 1) {
          throw new ApiError(409, "TRANSFER_INCOMPLETE", "The original assignment could not be removed.");
        }

        await connection.commit();
        return { deleted: true, transferred: lessons.length };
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
    },

    async delete(keyValues) {
      const where = keyWhere(definition, keyValues);
      const connection = await pool.getConnection();
      try {
        await connection.beginTransaction();
        const [rows] = await connection.execute(
          `SELECT 1 FROM \`${definition.table}\`
           WHERE ${where.sql} LIMIT 1 FOR UPDATE`,
          where.values,
        );
        if (rows.length === 0) {
          await connection.rollback();
          return false;
        }

        const dependencies = await findDeleteDependencies(
          connection,
          definition.table,
          keyValues,
        );
        if (dependencies.length > 0) {
          throw deletionConflict(definition.table, dependencies);
        }

        const [result] = await connection.execute(
          `DELETE FROM \`${definition.table}\` WHERE ${where.sql}`,
          where.values,
        );
        await connection.commit();
        return result.affectedRows > 0;
      } catch (error) {
        await connection.rollback();
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}
