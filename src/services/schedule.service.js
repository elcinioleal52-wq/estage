import { ApiError, mapDatabaseError } from "../utils/api-error.js";
import { acquireScheduleLock } from "./schedule-lock.js";

const weekdays = [1, 2, 3, 4, 5, 6, 7];

function assertOperator(user) {
  if (user?.role !== "institution_staff") {
    throw new ApiError(403, "FORBIDDEN", "Only the institution operator can manage schedules.");
  }
}

function minutes(value) {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Indique horas válidas no formato HH:MM.");
  }
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function validateShift(start, end) {
  const startMinute = minutes(start);
  const endMinute = minutes(end);
  if (endMinute <= startMinute) {
    throw new ApiError(400, "VALIDATION_ERROR", "A hora de fim deve ser posterior à hora de início.");
  }
  const shifts = [
    { start: 8 * 60, end: 12 * 60 },
    { start: 13 * 60, end: 17 * 60 },
    { start: 18 * 60, end: 22 * 60 },
  ];
  if (!shifts.some((shift) => startMinute >= shift.start && endMinute <= shift.end)) {
    throw new ApiError(400, "INVALID_SHIFT", "A sessão tem de decorrer integralmente num turno: manhã 08:00–12:00, tarde 13:00–17:00 ou noite 18:00–22:00.");
  }
}

function validateSchedule(data) {
  validateShift(data.starts_at, data.ends_at);
  if (!Array.isArray(data.days) || data.days.length === 0 || data.days.some((day) => !weekdays.includes(Number(day))) || new Set(data.days.map(Number)).size !== data.days.length) {
    throw new ApiError(400, "VALIDATION_ERROR", "Selecione pelo menos um dia da semana, sem repetições.");
  }
}

function timeForSql(date, time) {
  return `${date} ${time}:00`;
}

async function rollbackOrDestroy(connection, lock) {
  try {
    await connection.rollback();
  } catch {
    lock.destroy();
  }
}

export function createScheduleService(pool) {
  async function execute(operation) {
    try {
      return await operation();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  async function loadSchedule(connection, id, lock = false) {
    const suffix = lock ? " FOR UPDATE" : "";
    const [rows] = await connection.execute(
      `SELECT s.id, s.class_id, s.module_id, s.session_type, s.trainer_id, s.room_id,
              TIME_FORMAT(s.starts_at, '%H:%i') AS starts_at,
              TIME_FORMAT(s.ends_at, '%H:%i') AS ends_at,
              s.is_active, c.name AS class_name, cm.name AS module_name,
              CONCAT_WS(' ', t.first_name, t.last_name) AS trainer_name,
              r.name AS room_name
       FROM recurring_schedules s
       JOIN classes c ON c.id = s.class_id
       JOIN course_modules cm ON cm.id = s.module_id
       JOIN trainers t ON t.id = s.trainer_id
       JOIN rooms r ON r.id = s.room_id
       WHERE s.id = ? LIMIT 1${suffix}`,
      [id],
    );
    if (!rows[0]) return null;
    const [dayRows] = await connection.execute(
      "SELECT day_of_week FROM recurring_schedule_days WHERE schedule_id = ? ORDER BY day_of_week",
      [id],
    );
    return { ...rows[0], id: String(rows[0].id), days: dayRows.map((row) => Number(row.day_of_week)) };
  }

  async function assertReferences(connection, data, { requireActive = true } = {}) {
    const [rows] = await connection.execute(
      `SELECT c.id AS class_id, c.course_id, c.starts_on, c.ends_on,
              COALESCE(c.is_archived, 0) AS is_archived,
              COALESCE(co.is_active, 1) AS course_is_active,
              cm.course_id AS module_course_id,
              COALESCE(t.is_active, 1) AS trainer_is_active,
              r.id AS room_id, r.name AS room_name, r.is_active AS room_is_active
       FROM classes c JOIN courses co ON co.id = c.course_id
       JOIN course_modules cm ON cm.id = ?
       JOIN trainers t ON t.id = ?
       JOIN rooms r ON r.id = ?
       WHERE c.id = ? LIMIT 1`,
      [data.module_id, data.trainer_id, data.room_id, data.class_id],
    );
    const row = rows[0];
    if (!row) throw new ApiError(404, "INVALID_SCHEDULE_REFERENCE", "A turma, módulo, formador ou sala selecionada não existe.");
    if (String(row.module_course_id) !== String(row.course_id)) {
      throw new ApiError(409, "INVALID_MODULE", "O módulo não pertence ao curso desta turma.");
    }
    if (Number(row.room_is_active) !== 1) throw new ApiError(409, "INVALID_ROOM", "A sala selecionada está inativa.");
    if (requireActive && (Number(row.is_archived) === 1 || Number(row.course_is_active) !== 1 || Number(row.trainer_is_active) !== 1)) {
      throw new ApiError(409, "RELATED_RECORD_INACTIVE", "A turma, o curso e o formador têm de estar ativos.");
    }
    const [assignmentRows] = await connection.execute(
      "SELECT class_id FROM trainer_assignments WHERE class_id = ? AND trainer_id = ? LIMIT 1",
      [data.class_id, data.trainer_id],
    );
    if (!assignmentRows.length) throw new ApiError(409, "TRAINER_NOT_ASSIGNED", "O formador tem de estar atribuído a esta turma.");
    return { ...row, room_name: row.room_name };
  }

  async function assertRoomPatternAvailable(connection, data, excludeId = null) {
    const dayMarks = data.days.map(() => "?").join(", ");
    const values = [data.room_id, ...data.days, data.ends_at, data.starts_at];
    let exclusion = "";
    if (excludeId !== null) {
      exclusion = " AND s.id <> ?";
      values.push(excludeId);
    }
    const [rows] = await connection.execute(
      `SELECT s.id FROM recurring_schedules s
       JOIN recurring_schedule_days d ON d.schedule_id = s.id
       WHERE s.room_id = ? AND s.is_active = 1
         AND d.day_of_week IN (${dayMarks})
         AND s.starts_at < ? AND s.ends_at > ?${exclusion}
       LIMIT 1`,
      values,
    );
    if (rows.length) throw new ApiError(409, "ROOM_SCHEDULE_CONFLICT", "A sala já está reservada por outro horário recorrente nesses dias e horas.");
  }

  async function replaceDays(connection, id, days) {
    await connection.execute("DELETE FROM recurring_schedule_days WHERE schedule_id = ?", [id]);
    for (const day of days.map(Number)) {
      await connection.execute(
        "INSERT INTO recurring_schedule_days (schedule_id, day_of_week) VALUES (?, ?)",
        [id, day],
      );
    }
  }

  return {
    list: (user) => execute(async () => {
      if (!["admin", "institution_staff"].includes(user?.role)) {
        throw new ApiError(403, "FORBIDDEN", "Recurring schedules are available to the operator and administrator.");
      }
      const [rows] = await pool.execute(
        `SELECT s.id, s.class_id, s.module_id, s.session_type, s.trainer_id, s.room_id,
                TIME_FORMAT(s.starts_at, '%H:%i') AS starts_at,
                TIME_FORMAT(s.ends_at, '%H:%i') AS ends_at,
                s.is_active, c.name AS class_name, cm.name AS module_name,
                CONCAT_WS(' ', t.first_name, t.last_name) AS trainer_name, r.name AS room_name
         FROM recurring_schedules s JOIN classes c ON c.id = s.class_id
         JOIN course_modules cm ON cm.id = s.module_id JOIN trainers t ON t.id = s.trainer_id
         JOIN rooms r ON r.id = s.room_id ORDER BY c.name, s.starts_at, s.id`,
      );
      const [dayRows] = await pool.execute("SELECT schedule_id, day_of_week FROM recurring_schedule_days ORDER BY day_of_week");
      const dayMap = new Map();
      for (const day of dayRows) {
        const key = String(day.schedule_id);
        if (!dayMap.has(key)) dayMap.set(key, []);
        dayMap.get(key).push(Number(day.day_of_week));
      }
      return { data: rows.map((row) => ({ ...row, id: String(row.id), days: dayMap.get(String(row.id)) ?? [] })) };
    }),

    rooms: (user, { includeInactive = false } = {}) => execute(async () => {
      if (!["admin", "institution_staff"].includes(user?.role)) throw new ApiError(403, "FORBIDDEN", "Room directory access is not allowed.");
      const [rows] = await pool.execute(
        `SELECT id, name, is_active FROM rooms ${includeInactive ? "" : "WHERE is_active = 1"} ORDER BY name`,
      );
      return { data: rows.map((row) => ({ ...row, id: String(row.id), is_active: Number(row.is_active) === 1 })) };
    }),

    createRoom: (data, user) => execute(async () => {
      assertOperator(user);
      const name = data.name.trim();
      const [result] = await pool.execute("INSERT INTO rooms (name) VALUES (?)", [name]);
      return { id: String(result.insertId), name, is_active: true };
    }),

    updateRoom: (id, data, user) => execute(async () => {
      assertOperator(user);
      const lock = await acquireScheduleLock(pool);
      try {
        const connection = lock.connection;
        if (data.is_active === false) {
          const [scheduleRows] = await connection.execute(
            "SELECT id FROM recurring_schedules WHERE room_id = ? AND is_active = 1 LIMIT 1",
            [id],
          );
          if (scheduleRows.length) throw new ApiError(409, "ROOM_IN_USE", "Desative primeiro os horários recorrentes que utilizam esta sala.");
        }
        const fields = [];
        const values = [];
        if (data.name !== undefined) { fields.push("name = ?"); values.push(data.name.trim()); }
        if (data.is_active !== undefined) { fields.push("is_active = ?"); values.push(data.is_active ? 1 : 0); }
        if (!fields.length) throw new ApiError(400, "VALIDATION_ERROR", "Indique pelo menos uma alteração.");
        const [result] = await connection.execute(`UPDATE rooms SET ${fields.join(", ")} WHERE id = ?`, [...values, id]);
        if (!result.affectedRows) throw new ApiError(404, "NOT_FOUND", "Sala não encontrada.");
        const [rows] = await connection.execute("SELECT id, name, is_active FROM rooms WHERE id = ?", [id]);
        return { ...rows[0], id: String(rows[0].id), is_active: Number(rows[0].is_active) === 1 };
      } finally { await lock.release(); }
    }),

    create: (data, user) => execute(async () => {
      assertOperator(user);
      validateSchedule(data);
      const lock = await acquireScheduleLock(pool);
      const connection = lock.connection;
      try {
        await connection.beginTransaction();
        const refs = await assertReferences(connection, data);
        await assertRoomPatternAvailable(connection, data);
        const [result] = await connection.execute(
          `INSERT INTO recurring_schedules
             (class_id, module_id, session_type, trainer_id, room_id, starts_at, ends_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [data.class_id, data.module_id, data.session_type, data.trainer_id, data.room_id, data.starts_at, data.ends_at, user.id],
        );
        await replaceDays(connection, result.insertId, data.days);
        await connection.commit();
        return { ...(await loadSchedule(connection, result.insertId)), room_name: refs.room_name };
      } catch (error) {
        await rollbackOrDestroy(connection, lock);
        throw error;
      } finally {
        await lock.release();
      }
    }),

    update: (id, data, user) => execute(async () => {
      assertOperator(user);
      const lock = await acquireScheduleLock(pool);
      const connection = lock.connection;
      try {
        await connection.beginTransaction();
        const current = await loadSchedule(connection, id, true);
        if (!current) throw new ApiError(404, "NOT_FOUND", "Horário não encontrado.");
        const merged = { ...current, ...data, days: data.days ?? current.days };
        validateSchedule(merged);
        if (merged.is_active !== false) await assertReferences(connection, merged);
        await assertRoomPatternAvailable(connection, merged, id);
        await connection.execute(
          `UPDATE recurring_schedules
           SET class_id = ?, module_id = ?, session_type = ?, trainer_id = ?, room_id = ?,
               starts_at = ?, ends_at = ?, is_active = ? WHERE id = ?`,
          [merged.class_id, merged.module_id, merged.session_type, merged.trainer_id, merged.room_id,
            merged.starts_at, merged.ends_at, merged.is_active === false ? 0 : 1, id],
        );
        if (data.days !== undefined) await replaceDays(connection, id, data.days);
        await connection.commit();
        return await loadSchedule(connection, id);
      } catch (error) {
        await rollbackOrDestroy(connection, lock);
        throw error;
      } finally {
        await lock.release();
      }
    }),

    generate: (id, { from, to }, user) => execute(async () => {
      assertOperator(user);
      const lock = await acquireScheduleLock(pool);
      const connection = lock.connection;
      try {
        await connection.beginTransaction();
        const schedule = await loadSchedule(connection, id, true);
        if (!schedule) throw new ApiError(404, "NOT_FOUND", "Horário não encontrado.");
        if (!Number(schedule.is_active)) throw new ApiError(409, "SCHEDULE_INACTIVE", "Ative o horário antes de gerar sessões.");
        await assertReferences(connection, schedule);
        const [classRows] = await connection.execute(
          `SELECT c.starts_on, c.ends_on, c.name AS class_name, cm.name AS module_name,
                  r.name AS room_name
           FROM classes c JOIN course_modules cm ON cm.id = ? JOIN rooms r ON r.id = ?
           WHERE c.id = ? LIMIT 1`,
          [schedule.module_id, schedule.room_id, schedule.class_id],
        );
        const classRow = classRows[0];
        if (!classRow || from < classRow.starts_on || to > classRow.ends_on || from > to) {
          throw new ApiError(400, "INVALID_GENERATION_RANGE", "O período indicado tem de estar dentro das datas da turma e a data inicial não pode ultrapassar a final.");
        }
        const selectedDays = new Set(schedule.days);
        const generated = [];
        let duplicates = 0;
        for (let cursor = new Date(`${from}T00:00:00.000Z`), finish = new Date(`${to}T00:00:00.000Z`); cursor <= finish; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
          const isoDay = cursor.getUTCDay() === 0 ? 7 : cursor.getUTCDay();
          if (!selectedDays.has(isoDay)) continue;
          const date = cursor.toISOString().slice(0, 10);
          const [existingRows] = await connection.execute(
            "SELECT id FROM lessons WHERE recurring_schedule_id = ? AND scheduled_on = ? LIMIT 1 FOR UPDATE",
            [id, date],
          );
          if (existingRows.length) { duplicates += 1; continue; }
          const startAt = timeForSql(date, schedule.starts_at);
          const endAt = timeForSql(date, schedule.ends_at);
          const [assignmentRows] = await connection.execute(
            `SELECT 1 FROM trainer_assignments WHERE class_id = ? AND trainer_id = ?
             AND assigned_at <= ? LIMIT 1`,
            [schedule.class_id, schedule.trainer_id, startAt],
          );
          if (!assignmentRows.length) throw new ApiError(409, "TRAINER_NOT_ASSIGNED", `O formador não estava atribuído à turma em ${date}.`);
          const [conflicts] = await connection.execute(
            `SELECT id FROM lessons WHERE room_id = ? AND status NOT IN ('cancelled', 'suspended')
             AND starts_at < ? AND ends_at > ? LIMIT 1 FOR UPDATE`,
            [schedule.room_id, endAt, startAt],
          );
          if (conflicts.length) throw new ApiError(409, "ROOM_SCHEDULE_CONFLICT", `A sala já está reservada em ${date}.`);
          const title = `${classRow.module_name} · ${classRow.class_name}`.slice(0, 180);
          const [inserted] = await connection.execute(
            `INSERT INTO lessons
               (class_id, module_id, session_type, trainer_id, room_id, recurring_schedule_id,
                scheduled_on, title, starts_at, ends_at, location, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled')`,
            [schedule.class_id, schedule.module_id, schedule.session_type, schedule.trainer_id,
              schedule.room_id, id, date, title, startAt, endAt, classRow.room_name],
          );
          generated.push(String(inserted.insertId));
        }
        await connection.commit();
        return { schedule_id: String(id), generated: generated.length, duplicates, session_ids: generated };
      } catch (error) {
        await rollbackOrDestroy(connection, lock);
        throw error;
      } finally {
        await lock.release();
      }
    }),
  };
}

export { validateSchedule, validateShift };
