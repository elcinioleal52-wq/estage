import { ApiError } from "../utils/api-error.js";

const moduleColumns = [
  "name",
  "description",
  "theory_hours",
  "practice_hours",
  "contents",
];

function mapModule(row) {
  return {
    ...row,
    id: String(row.id),
    course_id: String(row.course_id),
    position: Number(row.position),
  };
}

function moduleValues(module) {
  return moduleColumns.map((column) => module[column]);
}

async function assertModulesHaveNoAcademicRecords(connection, moduleIds) {
  if (moduleIds.length === 0) return;

  const placeholders = moduleIds.map(() => "?").join(", ");
  const [lessonRows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM lessons WHERE module_id IN (${placeholders})`,
    moduleIds,
  );
  const [assessmentRows] = await connection.execute(
    `SELECT COUNT(*) AS total FROM assessments WHERE module_id IN (${placeholders})`,
    moduleIds,
  );
  const dependencies = [
    {
      singular: "aula",
      plural: "aulas",
      count: Number(lessonRows[0].total),
    },
    {
      singular: "avaliação",
      plural: "avaliações",
      count: Number(assessmentRows[0].total),
    },
  ].filter(({ count }) => count > 0);

  if (dependencies.length === 0) return;

  const description = dependencies
    .map(({ singular, plural, count }) => `${count} ${count === 1 ? singular : plural}`)
    .join(", ");
  throw new ApiError(
    409,
    "MODULE_HAS_DEPENDENCIES",
    `Não é possível remover ${moduleIds.length === 1 ? "este módulo" : "estes módulos"} porque existem ${description}. Os registos académicos têm de ser preservados.`,
    dependencies.map(({ plural: type, count }) => ({ type, count })),
  );
}

async function assertCurriculumChangesPreserveHistory(
  connection,
  courseId,
  currentModules,
  requestedModules,
) {
  const moduleIds = currentModules.map((module) => module.id);
  const historyIds = new Set();
  if (moduleIds.length > 0) {
    const placeholders = moduleIds.map(() => "?").join(", ");
    const [lessonRows] = await connection.execute(
      `SELECT DISTINCT module_id FROM lessons WHERE module_id IN (${placeholders})`,
      moduleIds,
    );
    const [assessmentRows] = await connection.execute(
      `SELECT DISTINCT module_id FROM assessments WHERE module_id IN (${placeholders})`,
      moduleIds,
    );
    for (const row of [...lessonRows, ...assessmentRows]) {
      historyIds.add(String(row.module_id));
    }
  }

  const [enrollmentRows] = await connection.execute(
    `SELECT COUNT(*) AS total
     FROM enrollments e JOIN classes c ON c.id = e.class_id
     WHERE c.course_id = ?`,
    [courseId],
  );
  const [conclusionRows] = await connection.execute(
    `SELECT COUNT(*) AS total
     FROM course_conclusions cc JOIN classes c ON c.id = cc.class_id
     WHERE c.course_id = ?`,
    [courseId],
  );
  const hasAcademicHistory = historyIds.size > 0 ||
    Number(enrollmentRows[0]?.total ?? 0) > 0 ||
    Number(conclusionRows[0]?.total ?? 0) > 0;
  if (!hasAcademicHistory) return;

  const currentIds = currentModules.map((module) => module.id);
  const requestedIds = requestedModules.map((module) => module.id ?? null);
  const structureChanged = currentIds.length !== requestedIds.length ||
    currentIds.some((id, index) => id !== requestedIds[index]);
  const currentById = new Map(currentModules.map((module) => [module.id, module]));
  const hoursChanged = requestedModules.some((module) => {
    if (!module.id) return true;
    const current = currentById.get(module.id);
    return current && (
      Number(current.theory_hours) !== Number(module.theory_hours) ||
      Number(current.practice_hours) !== Number(module.practice_hours)
    );
  });

  if (structureChanged || hoursChanged) {
    throw new ApiError(
      409,
      "CURRICULUM_HISTORY_LOCKED",
      "A curriculum with academic records cannot change its module structure, order, or planned hours.",
    );
  }
}

export function createCourseCurriculumRepository(pool) {
  async function inTransaction(operation) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await operation(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async function lockCourse(connection, courseId) {
    const [rows] = await connection.execute(
      "SELECT * FROM courses WHERE id = ? LIMIT 1 FOR UPDATE",
      [courseId],
    );
    if (!rows[0]) {
      throw new ApiError(404, "NOT_FOUND", "The requested course was not found.");
    }
    return rows[0];
  }

  async function lockActiveCourse(connection, courseId) {
    const course = await lockCourse(connection, courseId);
    if (Number(course.is_active) === 0) {
      throw new ApiError(
        409,
        "RELATED_RECORD_INACTIVE",
        "Não é possível alterar o plano curricular de um curso arquivado.",
      );
    }
  }

  async function listModules(connection, courseId) {
    const [rows] = await connection.execute(
      `SELECT id, course_id, name, description, theory_hours, practice_hours,
              contents, position, created_at, updated_at
       FROM course_modules
       WHERE course_id = ?
      ORDER BY position, id
      FOR UPDATE`,
      [courseId],
    );
    return rows.map(mapModule);
  }

  async function replaceModules(connection, courseId, requestedModules) {
    const currentModules = await listModules(connection, courseId);
    const currentById = new Map(currentModules.map((module) => [module.id, module]));
    const retainedIds = requestedModules.flatMap((module) =>
      module.id ? [module.id] : [],
    );

    for (const id of retainedIds) {
      if (!currentById.has(id)) {
        throw new ApiError(404, "NOT_FOUND", "A curriculum module was not found in this course.");
      }
    }

    const retainedSet = new Set(retainedIds);
    const removedIds = currentModules
      .filter((module) => !retainedSet.has(module.id))
      .map((module) => module.id);
    if (removedIds.length > 0) {
      await assertModulesHaveNoAcademicRecords(connection, removedIds);
    }
    await assertCurriculumChangesPreserveHistory(
      connection,
      courseId,
      currentModules,
      requestedModules,
    );
    if (removedIds.length > 0) {
      await connection.execute(
        `DELETE FROM course_modules
         WHERE course_id = ? AND id IN (${removedIds.map(() => "?").join(", ")})`,
        [courseId, ...removedIds],
      );
    }

    const remaining = currentModules.filter((module) => retainedSet.has(module.id));
    const maximumPosition = currentModules.reduce(
      (maximum, module) => Math.max(maximum, module.position),
      0,
    );
    const offset = maximumPosition + requestedModules.length + 1;
    if (remaining.length > 0) {
      await connection.execute(
        "UPDATE course_modules SET position = position + ? WHERE course_id = ?",
        [offset, courseId],
      );
    }

    let temporaryPosition = maximumPosition + offset + 1;
    const resolved = [];
    for (const [index, module] of requestedModules.entries()) {
      const position = index + 1;
      if (module.id) {
        await connection.execute(
          `UPDATE course_modules
           SET name = ?, description = ?, theory_hours = ?, practice_hours = ?,
               contents = ?, position = ?
           WHERE course_id = ? AND id = ?`,
          [
            ...moduleValues(module),
            temporaryPosition++,
            courseId,
            module.id,
          ],
        );
        resolved.push({ id: module.id, position });
      } else {
        const [result] = await connection.execute(
          `INSERT INTO course_modules
             (course_id, name, description, theory_hours, practice_hours, contents, position)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [courseId, ...moduleValues(module), temporaryPosition++],
        );
        resolved.push({ id: String(result.insertId), position });
      }
    }

    for (const module of resolved) {
      await connection.execute(
        "UPDATE course_modules SET position = ? WHERE course_id = ? AND id = ?",
        [module.position, courseId, module.id],
      );
    }

    return listModules(connection, courseId);
  }

  async function findModule(connection, courseId, moduleId) {
    const [rows] = await connection.execute(
      `SELECT id, course_id, name, description, theory_hours, practice_hours,
              contents, position, created_at, updated_at
       FROM course_modules
       WHERE course_id = ? AND id = ? LIMIT 1`,
      [courseId, moduleId],
    );
    return rows[0] ? mapModule(rows[0]) : null;
  }

  return {
    list: async (courseId) => {
      const [rows] = await pool.execute(
        `SELECT c.id AS course_exists, cm.id, cm.course_id, cm.name,
                cm.description, cm.theory_hours, cm.practice_hours,
                cm.contents, cm.position, cm.created_at, cm.updated_at
         FROM courses c
         LEFT JOIN course_modules cm ON cm.course_id = c.id
         WHERE c.id = ?
         ORDER BY cm.position, cm.id`,
        [courseId],
      );
      if (rows.length === 0) {
        throw new ApiError(404, "NOT_FOUND", "The requested course was not found.");
      }
      return rows
        .filter((row) => row.id !== null)
        .map(({ course_exists, ...module }) => mapModule(module));
    },

    get: async (courseId, moduleId) => {
      const [rows] = await pool.execute(
        `SELECT cm.id, cm.course_id, cm.name, cm.description, cm.theory_hours,
                cm.practice_hours, cm.contents, cm.position, cm.created_at,
                cm.updated_at
         FROM course_modules cm
         JOIN courses c ON c.id = cm.course_id
         WHERE cm.course_id = ? AND cm.id = ? LIMIT 1`,
        [courseId, moduleId],
      );
      if (!rows[0]) {
        throw new ApiError(404, "NOT_FOUND", "The requested curriculum module was not found.");
      }
      return mapModule(rows[0]);
    },

    createCourseWithCurriculum: ({ course, modules }) =>
      inTransaction(async (connection) => {
        const fields = Object.keys(course);
        const [result] = await connection.execute(
          `INSERT INTO courses (${fields.map((field) => `\`${field}\``).join(", ")})
           VALUES (${fields.map(() => "?").join(", ")})`,
          fields.map((field) => course[field]),
        );
        const courseId = String(result.insertId);
        for (const [index, module] of modules.entries()) {
          await connection.execute(
            `INSERT INTO course_modules
               (course_id, name, description, theory_hours, practice_hours, contents, position)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [courseId, ...moduleValues(module), index + 1],
          );
        }
        const [courseRows] = await connection.execute(
          "SELECT * FROM courses WHERE id = ? LIMIT 1",
          [courseId],
        );
        return {
          ...courseRows[0],
          id: String(courseRows[0].id),
          modules: await listModules(connection, courseId),
        };
      }),

    deleteCourse: async (courseId) => {
      try {
        return await inTransaction(async (connection) => {
          await lockCourse(connection, courseId);
          const [classRows] = await connection.execute(
            "SELECT COUNT(*) AS total FROM classes WHERE course_id = ?",
            [courseId],
          );
          const [moduleRows] = await connection.execute(
            "SELECT COUNT(*) AS total FROM course_modules WHERE course_id = ?",
            [courseId],
          );
          const dependencies = [
            {
              singular: "turma",
              type: "turmas",
              count: Number(classRows[0].total),
            },
            {
              singular: "módulo curricular",
              type: "módulos curriculares",
              count: Number(moduleRows[0].total),
            },
          ].filter(({ count }) => count > 0);
          if (dependencies.length > 0) {
            const description = dependencies
              .map(({ singular, type, count }) => `${count} ${count === 1 ? singular : type}`)
              .join(", ");
            throw new ApiError(
              409,
              "COURSE_HAS_DEPENDENCIES",
              `Este curso possui ${description}. Arquive-o para preservar o histórico.`,
              dependencies.map(({ type, count }) => ({ type, count })),
            );
          }
          await connection.execute("DELETE FROM courses WHERE id = ?", [courseId]);
        });
      } catch (error) {
        if (error.code === "ER_ROW_IS_REFERENCED_2") {
          throw new ApiError(
            409,
            "COURSE_HAS_DEPENDENCIES",
            "Não é possível eliminar este curso porque existem módulos ou turmas associados. Arquive-o para preservar o histórico.",
          );
        }
        throw error;
      }
    },

    replaceCourseCurriculum: (courseId, { course = {}, modules }) =>
      inTransaction(async (connection) => {
        const currentCourse = await lockCourse(connection, courseId);
        if (
          Object.hasOwn(course, "is_active") &&
          !Object.hasOwn(currentCourse, "is_active")
        ) {
          throw new ApiError(
            409,
            "SCHEMA_MIGRATION_REQUIRED",
            "A migration 009 é necessária para arquivar ou reativar cursos.",
          );
        }
        if (modules !== undefined && Number(currentCourse.is_active) === 0) {
          throw new ApiError(
            409,
            "RELATED_RECORD_INACTIVE",
            "Não é possível alterar o plano curricular de um curso arquivado.",
          );
        }
        const fields = Object.keys(course);
        if (fields.length > 0) {
          await connection.execute(
            `UPDATE courses SET ${fields.map((field) => `\`${field}\` = ?`).join(", ")}
             WHERE id = ?`,
            [...fields.map((field) => course[field]), courseId],
          );
        }
        return modules === undefined
          ? listModules(connection, courseId)
          : replaceModules(connection, courseId, modules);
      }),

    append: (courseId, modules) =>
      inTransaction(async (connection) => {
        await lockActiveCourse(connection, courseId);
        const current = await listModules(connection, courseId);
        const finalCount = current.length + modules.length;
        if (finalCount < 1) {
          throw new ApiError(
            409,
            "BUSINESS_RULE_VIOLATION",
            "A course curriculum must contain at least one module.",
          );
        }
        return replaceModules(connection, courseId, [
          ...current.map(({ id, ...module }) => ({ id, ...module })),
          ...modules,
        ]);
      }),

    update: (courseId, moduleId, changes) =>
      inTransaction(async (connection) => {
        await lockActiveCourse(connection, courseId);
        const current = await listModules(connection, courseId);
        const target = current.find((module) => module.id === String(moduleId));
        if (!target) {
          throw new ApiError(404, "NOT_FOUND", "The requested curriculum module was not found.");
        }
        await replaceModules(
          connection,
          courseId,
          current.map((module) =>
            module.id === String(moduleId)
              ? { ...module, ...changes }
              : { ...module },
          ),
        );
        return findModule(connection, courseId, moduleId);
      }),

    delete: (courseId, moduleId) =>
      inTransaction(async (connection) => {
        await lockActiveCourse(connection, courseId);
        const current = await listModules(connection, courseId);
        if (!current.some((module) => module.id === String(moduleId))) {
          throw new ApiError(404, "NOT_FOUND", "The requested curriculum module was not found.");
        }
        if (current.length <= 1) {
          throw new ApiError(
            409,
            "BUSINESS_RULE_VIOLATION",
            "A course curriculum must contain at least one module.",
          );
        }
        return replaceModules(
          connection,
          courseId,
          current
            .filter((module) => module.id !== String(moduleId))
            .map((module) => ({ ...module })),
        );
      }),

    reorder: (courseId, moduleIds) =>
      inTransaction(async (connection) => {
        await lockActiveCourse(connection, courseId);
        const current = await listModules(connection, courseId);
        const currentIds = new Set(current.map((module) => module.id));
        if (
          current.length !== moduleIds.length ||
          moduleIds.some((id) => !currentIds.has(id))
        ) {
          throw new ApiError(
            400,
            "VALIDATION_ERROR",
            "The order must contain every module in this course exactly once.",
          );
        }
        const modulesById = new Map(current.map((module) => [module.id, module]));
        return replaceModules(
          connection,
          courseId,
          moduleIds.map((id) => ({ ...modulesById.get(id) })),
        );
      }),
  };
}
