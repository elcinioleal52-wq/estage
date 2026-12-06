import { ApiError, mapDatabaseError } from "../utils/api-error.js";

function assertOperator(user) {
  if (user?.role !== "institution_staff") {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Only the institution operator can manage the waiting list.",
    );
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

export function createWaitlistService(pool) {
  async function execute(operation) {
    try {
      return await operation();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  return {
    async list(classId, user) {
      assertOperator(user);
      return execute(async () => {
        const [rows] = await pool.execute(
          `SELECT w.id, w.class_id, w.student_id, w.enrollment_id,
                  w.position_entered, w.status, w.entered_at, w.offered_at,
                  w.decided_at, w.decided_by, w.reason,
                  CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
                  s.email, s.phone
           FROM waitlist_entries w
           JOIN students s ON s.id = w.student_id
           WHERE w.class_id = ?
           ORDER BY w.entered_at, w.id`,
          [classId],
        );
        return {
          data: rows.map((row) => ({
            ...row,
            id: String(row.id),
            class_id: String(row.class_id),
            student_id: String(row.student_id),
            enrollment_id: String(row.enrollment_id),
            position_entered: Number(row.position_entered),
            decided_by: row.decided_by == null ? null : String(row.decided_by),
          })),
        };
      });
    },

    async enter(classId, studentId, user) {
      assertOperator(user);
      return execute(() => transaction(pool, async (connection) => {
        const [classes] = await connection.execute(
          "SELECT id, capacity, enrolled_count, reserved_waitlist_count, status, is_archived FROM classes WHERE id = ? LIMIT 1 FOR UPDATE",
          [classId],
        );
        const classRow = classes[0];
        if (!classRow) throw new ApiError(404, "NOT_FOUND", "Class not found.");
        if (classRow.is_archived === 1 || classRow.status === "completed" || classRow.status === "cancelled") {
          throw new ApiError(409, "CLASS_NOT_AVAILABLE", "The waiting list is not available for this class.");
        }
        if (Number(classRow.enrolled_count) + Number(classRow.reserved_waitlist_count) < Number(classRow.capacity)) {
          throw new ApiError(
            409,
            "CLASS_HAS_VACANCY",
            "Use the normal enrollment flow while the class has available capacity.",
          );
        }
        const [students] = await connection.execute(
          "SELECT id FROM students WHERE id = ? AND is_active = 1 LIMIT 1 FOR UPDATE",
          [studentId],
        );
        if (!students.length) {
          throw new ApiError(409, "RELATED_RECORD_INACTIVE", "The student is not active.");
        }
        const [existingEnrollment] = await connection.execute(
          "SELECT id FROM enrollments WHERE class_id = ? AND student_id = ? LIMIT 1",
          [classId, studentId],
        );
        if (existingEnrollment.length) {
          throw new ApiError(409, "WAITLIST_DUPLICATE", "This candidate is already enrolled or on the waiting list for this class.");
        }
        const [duplicateWait] = await connection.execute(
          "SELECT id FROM waitlist_entries WHERE class_id = ? AND student_id = ? LIMIT 1",
          [classId, studentId],
        );
        if (duplicateWait.length) {
          throw new ApiError(409, "WAITLIST_DUPLICATE", "This candidate is already on the waiting list for this class.");
        }

        const [enrollment] = await connection.execute(
          "INSERT INTO enrollments (class_id, student_id, status) VALUES (?, ?, 'pending')",
          [classId, studentId],
        );
        const [entry] = await connection.execute(
          `INSERT INTO waitlist_entries
            (class_id, student_id, enrollment_id, status, entered_at)
           VALUES (?, ?, ?, 'waiting', CURRENT_TIMESTAMP(6))`,
          [classId, studentId, enrollment.insertId],
        );
        await connection.execute(
          `INSERT INTO waitlist_history
            (entry_id, previous_status, new_status, reason, actor_user_id)
           VALUES (?, NULL, 'waiting', ?, ?)`,
          [entry.insertId, "Candidate entered the waiting list.", user.id],
        );
        return {
          id: String(entry.insertId),
          class_id: String(classId),
          student_id: String(studentId),
          enrollment_id: String(enrollment.insertId),
          status: "waiting",
        };
      }));
    },

    async accept(entryId, reason, user) {
      assertOperator(user);
      return execute(() => transaction(pool, async (connection) => {
        const [entries] = await connection.execute(
          "SELECT * FROM waitlist_entries WHERE id = ? LIMIT 1 FOR UPDATE",
          [entryId],
        );
        const entry = entries[0];
        if (!entry) throw new ApiError(404, "NOT_FOUND", "Waiting-list entry not found.");
        if (entry.status !== "offered") {
          throw new ApiError(409, "WAITLIST_OFFER_NOT_PENDING", "Only a provisional offer can be accepted.");
        }
        await connection.execute(
          "SELECT id FROM classes WHERE id = ? LIMIT 1 FOR UPDATE",
          [entry.class_id],
        );
        await connection.execute(
          "UPDATE enrollments SET status = 'confirmed', updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?",
          [entry.enrollment_id],
        );
        await connection.execute(
          `UPDATE waitlist_entries
           SET status = 'accepted', decided_at = CURRENT_TIMESTAMP(6),
               decided_by = ?, reason = ?
           WHERE id = ?`,
          [user.id, reason ?? null, entryId],
        );
        await connection.execute(
          `INSERT INTO waitlist_history
            (entry_id, previous_status, new_status, reason, actor_user_id)
           VALUES (?, 'offered', 'accepted', ?, ?)`,
          [entryId, reason ?? null, user.id],
        );
        return { id: String(entryId), status: "accepted", enrollment_id: String(entry.enrollment_id) };
      }));
    },

    async reject(entryId, reason, user) {
      assertOperator(user);
      if (!reason) {
        throw new ApiError(400, "VALIDATION_ERROR", "A reason is required to reject an offer.", [
          { path: "reason", message: "Informe o motivo da rejeição." },
        ]);
      }
      return execute(() => transaction(pool, async (connection) => {
        const [entries] = await connection.execute(
          "SELECT * FROM waitlist_entries WHERE id = ? LIMIT 1 FOR UPDATE",
          [entryId],
        );
        const entry = entries[0];
        if (!entry) throw new ApiError(404, "NOT_FOUND", "Waiting-list entry not found.");
        if (entry.status !== "offered") {
          throw new ApiError(409, "WAITLIST_OFFER_NOT_PENDING", "Only a provisional offer can be rejected.");
        }
        await connection.execute(
          "SELECT id FROM classes WHERE id = ? LIMIT 1 FOR UPDATE",
          [entry.class_id],
        );
        await connection.execute(
          `UPDATE waitlist_entries
           SET status = 'rejected', decided_at = CURRENT_TIMESTAMP(6),
               decided_by = ?, reason = ?
           WHERE id = ?`,
          [user.id, reason, entryId],
        );
        await connection.execute(
          `INSERT INTO waitlist_history
            (entry_id, previous_status, new_status, reason, actor_user_id)
           VALUES (?, 'offered', 'rejected', ?, ?)`,
          [entryId, reason, user.id],
        );
        await connection.execute("CALL offer_next_waitlist_candidate(?)", [entry.class_id]);
        return { id: String(entryId), status: "rejected" };
      }));
    },

    async withdraw(entryId, reason, user) {
      assertOperator(user);
      return execute(() => transaction(pool, async (connection) => {
        const [entries] = await connection.execute(
          "SELECT * FROM waitlist_entries WHERE id = ? LIMIT 1 FOR UPDATE",
          [entryId],
        );
        const entry = entries[0];
        if (!entry) throw new ApiError(404, "NOT_FOUND", "Waiting-list entry not found.");
        if (!["waiting", "offered"].includes(entry.status)) {
          throw new ApiError(409, "WAITLIST_ENTRY_CLOSED", "This waiting-list entry can no longer be withdrawn.");
        }
        await connection.execute(
          "SELECT id FROM classes WHERE id = ? LIMIT 1 FOR UPDATE",
          [entry.class_id],
        );
        await connection.execute(
          `UPDATE waitlist_entries
           SET status = 'withdrawn', decided_at = CURRENT_TIMESTAMP(6),
               decided_by = ?, reason = ?
           WHERE id = ?`,
          [user.id, reason ?? null, entryId],
        );
        await connection.execute(
          `INSERT INTO waitlist_history
            (entry_id, previous_status, new_status, reason, actor_user_id)
           VALUES (?, ?, 'withdrawn', ?, ?)`,
          [entryId, entry.status, reason ?? null, user.id],
        );
        if (entry.status === "offered") {
          await connection.execute("CALL offer_next_waitlist_candidate(?)", [entry.class_id]);
        }
        return { id: String(entryId), status: "withdrawn" };
      }));
    },
  };
}
