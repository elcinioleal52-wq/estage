import { ApiError, mapDatabaseError } from "../utils/api-error.js";
import { createResourceRepository } from "../repositories/resource.repository.js";
import {
  getLifecycleColumns,
  hasLifecycleColumn,
} from "../database/lifecycle-columns.js";
import { dateInTimeZone } from "../utils/date.js";
import { acquireScheduleLock } from "./schedule-lock.js";
import { validateShift } from "./schedule.service.js";

function validateClassCreationDates(data, currentLuandaDate) {
  const details = [];
  if (data.starts_on < currentLuandaDate) {
    details.push({
      path: "starts_on",
      message: "A data de início não pode ser anterior à data atual em Africa/Luanda.",
    });
  }
  if (data.ends_on < currentLuandaDate) {
    details.push({
      path: "ends_on",
      message: "A data de fim não pode ser anterior à data atual em Africa/Luanda.",
    });
  }
  if (data.ends_on < data.starts_on) {
    details.push({
      path: "ends_on",
      message: "A data de fim tem de ser igual ou posterior à data de início.",
    });
  }
  if (details.length > 0) {
    throw new ApiError(400, "VALIDATION_ERROR", "The class dates are invalid.", details);
  }
}

function validateClassDateSequence(startsOn, endsOn) {
  if (endsOn < startsOn) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "The class dates are invalid.",
      [{
        path: "ends_on",
        message: "A data de fim tem de ser igual ou posterior à data de início.",
      }],
    );
  }
}

async function assertLessonScheduleAvailable(queryExecutor, data, currentId = null) {
  validateShift(String(data.starts_at).slice(11, 16), String(data.ends_at).slice(11, 16));
  let roomId = data.room_id;
  if (!roomId && typeof data.location === "string" && data.location.trim()) {
    const [matches] = await queryExecutor.execute(
      "SELECT id FROM rooms WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) LIMIT 1",
      [data.location],
    );
    roomId = matches[0]?.id;
  }
  if (!roomId) throw new ApiError(400, "INVALID_ROOM", "Selecione uma sala registada para a sessão.");
  const excludedLesson = currentId === null ? "" : "AND id <> ?";
  const overlapValues = [
    data.ends_at.replace("T", " "),
    data.starts_at.replace("T", " "),
  ];
  const [roomRows] = await queryExecutor.execute(
    "SELECT id, name, is_active FROM rooms WHERE id = ? LIMIT 1",
    [roomId],
  );
  if (!roomRows[0] || Number(roomRows[0].is_active) !== 1) {
    throw new ApiError(409, "INVALID_ROOM", "A sala selecionada não existe ou está inativa.");
  }
  data.room_id = String(roomRows[0].id);
  data.location = roomRows[0].name;
  if (["cancelled", "suspended"].includes(data.status)) return;
  const [rows] = await queryExecutor.execute(
    `SELECT id FROM lessons
     WHERE room_id = ? ${excludedLesson}
       AND status NOT IN ('cancelled', 'suspended')
       AND starts_at < ? AND ends_at > ?
     LIMIT 1`,
    [roomId, ...(currentId === null ? [] : [currentId]), ...overlapValues],
  );
  if (rows.length > 0) {
    throw new ApiError(409, "ROOM_SCHEDULE_CONFLICT", "A sala já está reservada durante este horário.");
  }
}

export function createResourceService(pool, definition, { now = () => new Date() } = {}) {
  const repository = createResourceRepository(pool, definition);

  async function execute(operation) {
    try {
      return await operation();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async function trainerOwnsClass(trainerId, classId) {
    const [rows] = await pool.execute(
      `SELECT 1 FROM trainer_assignments
       WHERE class_id = ? AND trainer_id = ? LIMIT 1`,
      [classId, trainerId],
    );
    return rows.length > 0;
  }

  async function assertTrainerCreateScope(authUser, data) {
    if (!authUser || authUser.role !== "trainer") return;
    if (!authUser.trainerId) {
      throw new ApiError(403, "FORBIDDEN", "The trainer account is not associated with a trainer.");
    }
    if (!await trainerOwnsClass(authUser.trainerId, data.class_id)) {
      throw new ApiError(403, "FORBIDDEN", "The resource is outside the trainer's assigned classes.");
    }
  }

  async function assertActiveLinks(table, data, current = null, queryExecutor = pool) {
    const lifecycleColumns = await getLifecycleColumns(pool, queryExecutor);
    const changed = (field) =>
      !current || String(data[field] ?? "") !== String(current[field] ?? "");
    const assertActive = async (targetTable, id, label, action, field) => {
      if (
        !hasLifecycleColumn(lifecycleColumns, targetTable, "is_active") ||
        id === undefined ||
        id === null ||
        (current && (!Object.hasOwn(data, field) || !changed(field)))
      ) {
        return;
      }
      const [rows] = await queryExecutor.execute(
        `SELECT is_active FROM \`${targetTable}\` WHERE id = ? LIMIT 1`,
        [id],
      );
      if (rows[0] && Number(rows[0].is_active) === 0) {
        throw new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          `Não é possível ${action}: ${label} está desativado.`,
        );
      }
    };
    if (
      table === "classes" &&
      !current &&
      data.is_archived &&
      !hasLifecycleColumn(lifecycleColumns, "classes", "is_archived")
    ) {
      throw new ApiError(
        409,
        "SCHEMA_MIGRATION_REQUIRED",
        "A migration 009 é necessária para arquivar turmas.",
      );
    }
    if (table === "classes" && !current && data.is_archived) {
      throw new ApiError(
        409,
        "RELATED_RECORD_INACTIVE",
        "Não é possível criar uma turma já arquivada.",
      );
    }
    if (table === "classes") {
      await assertActive(
        "courses",
        data.course_id ?? current?.course_id,
        "o curso",
        "criar a turma",
        "course_id",
      );
    }

    const classId = data.class_id ?? current?.class_id;
    if (
      classId &&
      ["enrollments", "trainer_assignments", "lessons", "attendance", "assessments", "results"].includes(table) &&
      (
        hasLifecycleColumn(lifecycleColumns, "classes", "is_archived") ||
        hasLifecycleColumn(lifecycleColumns, "courses", "is_active")
      )
    ) {
      const [rows] = await queryExecutor.execute(
        `SELECT ${hasLifecycleColumn(lifecycleColumns, "classes", "is_archived") ? "c.is_archived" : "0 AS is_archived"},
                ${hasLifecycleColumn(lifecycleColumns, "courses", "is_active") ? "co.is_active" : "1 AS course_is_active"}
         FROM classes c
         JOIN courses co ON co.id = c.course_id
         WHERE c.id = ? LIMIT 1`,
        [classId],
      );
      if (
        rows[0] &&
        (Number(rows[0].is_archived) === 1 ||
          Number(rows[0].course_is_active) === 0)
      ) {
        throw new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          "Não é possível criar ou alterar registos académicos numa turma arquivada ou de um curso desativado.",
        );
      }
    }

    if (table === "enrollments") {
      await assertActive("students", data.student_id ?? current?.student_id, "o formando", "criar a inscrição", "student_id");
    }
    if (table === "trainer_assignments" || table === "lessons") {
      await assertActive("trainers", data.trainer_id ?? current?.trainer_id, "o formador", "criar uma atribuição académica", "trainer_id");
    }
  }

  async function assertAssessmentEditable(assessmentId) {
    const [rows] = await pool.execute(
      `SELECT id FROM results
       WHERE assessment_id = ?
         AND status IN ('submitted', 'published', 'correction_requested')
       LIMIT 1`,
      [assessmentId],
    );
    if (rows.length > 0) {
      throw new ApiError(
        409,
        "ASSESSMENT_LOCKED",
        "An assessment with submitted results can only be changed through an authorized workflow.",
      );
    }
  }

  async function validateEnrollmentCreate(data, authUser) {
    if (authUser?.role !== "institution_staff") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only the institution operator can manage enrollments.",
      );
    }
    if (data.status !== undefined && data.status !== "pending") {
      throw new ApiError(
        409,
        "INVALID_ENROLLMENT_TRANSITION",
        "A new enrollment must start as pending.",
      );
    }
  }

  async function validateEnrollmentUpdate(current, data, authUser) {
    if (authUser?.role !== "institution_staff") {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Only the institution operator can manage enrollments.",
      );
    }
    if (
      (data.class_id !== undefined && String(data.class_id) !== String(current.class_id)) ||
      (data.student_id !== undefined && String(data.student_id) !== String(current.student_id))
    ) {
      throw new ApiError(
        409,
        "ENROLLMENT_LINK_IMMUTABLE",
        "An enrollment cannot be reassigned to another class or learner.",
      );
    }

    if (data.status === undefined || data.status === current.status) return;
    const allowedTransitions = {
      pending: ["confirmed", "cancelled", "deserted"],
      confirmed: ["cancelled", "deserted"],
      cancelled: [],
      completed: [],
      deserted: [],
    };
    if (allowedTransitions[current.status]?.includes(data.status)) return;
    throw new ApiError(
      409,
      "INVALID_ENROLLMENT_TRANSITION",
      `The enrollment cannot transition from ${current.status} to ${data.status}.`,
    );
  }

  return {
    repository,
    getTrainerAssignmentTransferOptions: (keyValues) =>
      execute(() => repository.getTrainerAssignmentTransferOptions(keyValues)),
    transferAndDeleteTrainerAssignment: (keyValues, newTrainerId) =>
      execute(() => repository.transferAndDeleteTrainerAssignment(keyValues, newTrainerId)),
    list: (query, authUser = null) => execute(() => repository.list(query, authUser)),
    get: async (keyValues, authUser = null) =>
      execute(async () => {
        const record = await repository.get(keyValues, authUser);
        if (!record) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
        return record;
      }),
    create: (data, authUser = null) => execute(async () => {
      let scheduleLock;
      let lessonTransaction = false;
      let queryExecutor = pool;
      try {
      if (definition.table === "classes") {
        validateClassCreationDates(data, dateInTimeZone(now(), "Africa/Luanda"));
      }
      if (definition.table === "enrollments") {
        await validateEnrollmentCreate(data, authUser);
      }
      if (definition.table === "lessons" && data.status === "completed") {
        throw new ApiError(403, "FORBIDDEN", "Only the operator can close a session using the dedicated close action.");
      }
      await assertLifecycleFieldsAvailable(definition.table, data);
      if (definition.table === "lessons") {
        scheduleLock = await acquireScheduleLock(pool);
        queryExecutor = scheduleLock.connection;
        await queryExecutor.beginTransaction();
        lessonTransaction = true;
        await assertLessonCurriculumAndTrainer(data, queryExecutor);
        await assertLessonScheduleAvailable(queryExecutor, data);
      }
      if (authUser?.role === "trainer") {
        await assertTrainerCreateScope(authUser, data);
        if (definition.table === "attendance") {
          const [lessonRows] = await pool.execute(
            "SELECT class_id, status, closed_at, starts_at FROM lessons WHERE id = ? LIMIT 1",
            [data.lesson_id],
          );
          if (!lessonRows[0] || String(lessonRows[0].class_id) !== String(data.class_id)) {
            throw new ApiError(403, "FORBIDDEN", "The lesson is outside the requested class.");
          }
          if (
            lessonRows[0].closed_at ||
            ["cancelled", "suspended"].includes(lessonRows[0].status)
          ) {
            throw new ApiError(409, "LESSON_CLOSED", "Attendance cannot be changed for this lesson.");
          }
          if (new Date(lessonRows[0].starts_at).getTime() > Date.now()) {
            throw new ApiError(409, "SESSION_NOT_STARTED", "Attendance cannot be recorded before the session starts.");
          }
        }
        if (definition.table === "assessments") {
          if (data.module_id) {
            const [moduleRows] = await pool.execute(
              `SELECT cm.course_id
               FROM course_modules cm
               JOIN classes c ON c.id = ?
               WHERE cm.id = ? AND cm.course_id = c.course_id
               LIMIT 1`,
              [data.class_id, data.module_id],
            );
            if (moduleRows.length === 0) {
              throw new ApiError(403, "FORBIDDEN", "The module is outside the requested class course.");
            }
          }
          if (data.assessment_type_id) {
            const [typeRows] = await pool.execute(
              "SELECT id FROM assessment_types WHERE id = ? AND is_active = TRUE LIMIT 1",
              [data.assessment_type_id],
            );
            if (typeRows.length === 0) {
              throw new ApiError(400, "VALIDATION_ERROR", "The assessment type is invalid or inactive.");
            }
          }
          const [settingsRows] = await pool.execute(
            "SELECT default_assessment_max_score FROM academic_settings WHERE id = 1",
          );
          if (
            settingsRows[0] &&
            Number(data.max_score) > Number(settingsRows[0].default_assessment_max_score)
          ) {
            throw new ApiError(400, "VALIDATION_ERROR", "The assessment maximum exceeds the configured scale.");
          }
        }
        if (definition.table === "attendance") {
          const [enrollmentRows] = await pool.execute(
            "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1",
            [data.enrollment_id],
          );
          if (!enrollmentRows[0] || String(enrollmentRows[0].class_id) !== String(data.class_id)) {
            throw new ApiError(403, "FORBIDDEN", "The enrollment is outside the requested class.");
          }
        }
        if (definition.table === "results") {
          const [assessmentRows] = await pool.execute(
            "SELECT class_id, max_score FROM assessments WHERE id = ? LIMIT 1",
            [data.assessment_id],
          );
          const [enrollmentRows] = await pool.execute(
            "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1",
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
          if (
            Number.isFinite(Number(data.score)) &&
            (Number(data.score) < 0 || Number(data.score) > Number(assessmentRows[0].max_score))
          ) {
            throw new ApiError(400, "VALIDATION_ERROR", "The score must be between zero and the assessment maximum.");
          }
          if (data.status && data.status !== "draft") {
            throw new ApiError(403, "FORBIDDEN", "Trainers can only create draft results.");
          }
        }
      }
      await assertActiveLinks(definition.table, data, null, queryExecutor);
      const record = await repository.create(data, authUser, queryExecutor);
      if (lessonTransaction) {
        await queryExecutor.commit();
        lessonTransaction = false;
      }
      return record;
      } catch (error) {
        if (lessonTransaction) {
          try {
            await scheduleLock.connection.rollback();
          } catch {
            scheduleLock.destroy();
          }
        }
        throw error;
      } finally {
        await scheduleLock?.release();
      }
    }),
    update: async (keyValues, data, authUser = null) => {
      let scheduleLock;
      let lessonTransaction = false;
      let queryExecutor = pool;
      try {
        if (definition.table === "lessons") {
          scheduleLock = await acquireScheduleLock(pool);
          queryExecutor = scheduleLock.connection;
          await queryExecutor.beginTransaction();
          lessonTransaction = true;
        }
        return await execute(async () => {
        if (
          definition.table === "lessons" &&
          data.status === "completed"
        ) {
          throw new ApiError(403, "FORBIDDEN", "Only the operator can close a session using the dedicated close action.");
        }
        const current = await repository.get(keyValues, authUser, queryExecutor);
        if (!current) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
        if (definition.table === "classes") {
          validateClassDateSequence(
            data.starts_on ?? current.starts_on,
            data.ends_on ?? current.ends_on,
          );
        }
        if (definition.table === "enrollments") {
          await validateEnrollmentUpdate(current, data, authUser);
        }
        if (definition.table === "assessments") {
          await assertAssessmentEditable(keyValues.id);
        }
        if (definition.table === "results" && current.status !== "draft") {
          throw new ApiError(
            409,
            "RESULT_LOCKED",
            "Submitted, published, or correction-pending results can only be changed through an authorized workflow.",
          );
        }
        await assertLifecycleFieldsAvailable(definition.table, data, current);
        if (authUser?.role === "trainer") {
          if (definition.table === "lessons") {
            throw new ApiError(403, "FORBIDDEN", "Trainers cannot update lessons.");
          }
          const classId = data.class_id ?? current.class_id;
          await assertTrainerCreateScope(authUser, { class_id: classId });
          if (definition.table === "results") {
            if (current.status !== "draft" || Object.keys(data).some((field) => field !== "score")) {
              throw new ApiError(403, "FORBIDDEN", "Trainers may only edit the score of a draft result.");
            }
          }
          if (definition.table === "attendance") {
            const lessonId = data.lesson_id ?? current.lesson_id;
            const enrollmentId = data.enrollment_id ?? current.enrollment_id;
            const [lessonRows] = await pool.execute(
              "SELECT class_id, status, closed_at, starts_at FROM lessons WHERE id = ? LIMIT 1",
              [lessonId],
            );
            const [enrollmentRows] = await pool.execute(
              "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1",
              [enrollmentId],
            );
            if (
              !lessonRows[0] ||
              !enrollmentRows[0] ||
              String(lessonRows[0].class_id) !== String(classId) ||
              String(enrollmentRows[0].class_id) !== String(classId)
            ) {
              throw new ApiError(403, "FORBIDDEN", "The lesson or enrollment is outside the requested class.");
            }
            if (
              lessonRows[0].closed_at ||
              ["cancelled", "suspended"].includes(lessonRows[0].status)
            ) {
              throw new ApiError(409, "LESSON_CLOSED", "Attendance cannot be changed after the lesson is closed.");
            }
            if (new Date(lessonRows[0].starts_at).getTime() > Date.now()) {
              throw new ApiError(409, "SESSION_NOT_STARTED", "Attendance cannot be recorded before the session starts.");
            }
          }
          if (definition.table === "assessments") {
            const moduleId = data.module_id ?? current.module_id;
            if (moduleId) {
              const [moduleRows] = await pool.execute(
                `SELECT cm.course_id
                 FROM course_modules cm JOIN classes c ON c.id = ?
                 WHERE cm.id = ? AND cm.course_id = c.course_id LIMIT 1`,
                [classId, moduleId],
              );
              if (moduleRows.length === 0) {
                throw new ApiError(403, "FORBIDDEN", "The module is outside the requested class course.");
              }
            }
            const typeId = data.assessment_type_id ?? current.assessment_type_id;
            if (typeId) {
              const [typeRows] = await pool.execute(
                "SELECT id FROM assessment_types WHERE id = ? AND is_active = TRUE LIMIT 1",
                [typeId],
              );
              if (typeRows.length === 0) {
                throw new ApiError(400, "VALIDATION_ERROR", "The assessment type is invalid or inactive.");
              }
            }
            const [settingsRows] = await pool.execute(
              "SELECT default_assessment_max_score FROM academic_settings WHERE id = 1",
            );
            if (
              settingsRows[0] &&
              Number(data.max_score ?? current.max_score) > Number(settingsRows[0].default_assessment_max_score)
            ) {
              throw new ApiError(400, "VALIDATION_ERROR", "The assessment maximum exceeds the configured scale.");
            }
          }
          if (definition.table === "results") {
            if (current.status === "published") {
              throw new ApiError(409, "RESULT_PUBLISHED", "Published results require an authorized correction request.");
            }
            if (data.status && data.status !== "draft") {
              throw new ApiError(403, "FORBIDDEN", "Trainers can only edit draft results.");
            }
            const assessmentId = data.assessment_id ?? current.assessment_id;
            const enrollmentId = data.enrollment_id ?? current.enrollment_id;
            const [assessmentRows] = await pool.execute(
              "SELECT class_id, max_score FROM assessments WHERE id = ? LIMIT 1",
              [assessmentId],
            );
            const [enrollmentRows] = await pool.execute(
              "SELECT class_id FROM enrollments WHERE id = ? LIMIT 1",
              [enrollmentId],
            );
            if (
              !assessmentRows[0] ||
              !enrollmentRows[0] ||
              String(assessmentRows[0].class_id) !== String(classId) ||
              String(enrollmentRows[0].class_id) !== String(classId)
            ) {
              throw new ApiError(403, "FORBIDDEN", "The assessment or enrollment is outside the requested class.");
            }
            const score = data.score ?? current.score;
            if (
              Number.isFinite(Number(score)) &&
              (Number(score) < 0 || Number(score) > Number(assessmentRows[0].max_score))
            ) {
              throw new ApiError(400, "VALIDATION_ERROR", "The score must be between zero and the assessment maximum.");
            }
          }
        }
        if (
          definition.table === "lessons" &&
          ["class_id", "trainer_id", "room_id", "starts_at", "ends_at", "location", "status"]
            .some((field) => Object.hasOwn(data, field))
        ) {
          const lessonChanges = { ...current, ...data };
          await assertLessonScheduleAvailable(
            queryExecutor,
            lessonChanges,
            keyValues.id,
          );
          data.room_id = lessonChanges.room_id;
          data.location = lessonChanges.location;
        }
        await assertActiveLinks(definition.table, data, current, queryExecutor);
        const record = await repository.update(keyValues, data, authUser, queryExecutor);
        if (!record) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
        if (lessonTransaction) {
          await queryExecutor.commit();
          lessonTransaction = false;
        }
        return record;
        });
      } catch (error) {
        if (lessonTransaction) {
          try {
            await scheduleLock.connection.rollback();
          } catch {
            scheduleLock.destroy();
          }
        }
        throw error;
      } finally {
        await scheduleLock?.release();
      }
    },
    delete: async (keyValues, authUser = null) =>
      execute(async () => {
        if (authUser?.role === "trainer") {
          const record = await repository.get(keyValues, authUser);
          if (!record) {
            throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
          }
          throw new ApiError(403, "FORBIDDEN", "Trainers cannot delete pedagogical records.");
        }
        if (!(await repository.delete(keyValues))) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
      }),
  };

  async function assertLifecycleFieldsAvailable(table, data, current = null) {
    const requestedLifecycleField = ["courses", "trainers", "students"].includes(table)
      ? "is_active"
      : table === "classes"
        ? "is_archived"
        : null;
    if (
      requestedLifecycleField &&
      Object.hasOwn(data, requestedLifecycleField) &&
      (!current || !Object.hasOwn(current, requestedLifecycleField))
    ) {
      throw new ApiError(
        409,
        "SCHEMA_MIGRATION_REQUIRED",
        "A migration 009 é necessária para arquivar ou desativar este registo.",
      );
    }
  }

  async function assertLessonCurriculumAndTrainer(data, queryExecutor = pool) {
    if (!data.module_id) {
      throw new ApiError(
        400,
        "CURRICULUM_MODULE_REQUIRED",
        "A sessão tem de estar associada a um módulo curricular. Configure o plano do curso antes de criar sessões.",
      );
    }
    const [moduleRows] = await queryExecutor.execute(
      `SELECT cm.id
       FROM classes c
       JOIN course_modules cm ON cm.course_id = c.course_id AND cm.id = ?
       WHERE c.id = ? LIMIT 1`,
      [data.module_id, data.class_id],
    );
    if (moduleRows.length === 0) {
      throw new ApiError(
        409,
        "INVALID_MODULE",
        "O módulo selecionado não existe ou não pertence ao curso desta turma.",
      );
    }
    const [assignmentRows] = await queryExecutor.execute(
      `SELECT assigned_at <= ? AS assigned_in_time
       FROM trainer_assignments
       WHERE class_id = ? AND trainer_id = ? LIMIT 1`,
      [data.starts_at.replace("T", " "), data.class_id, data.trainer_id],
    );
    if (assignmentRows.length === 0) {
      throw new ApiError(
        409,
        "TRAINER_NOT_ASSIGNED",
        "O formador tem de estar atribuído a esta turma antes de criar uma sessão.",
      );
    }
    if (!assignmentRows[0].assigned_in_time) {
      throw new ApiError(
        409,
        "TRAINER_ASSIGNMENT_TOO_LATE",
        "A atribuição do formador tem de anteceder o início da sessão.",
      );
    }
  }
}
