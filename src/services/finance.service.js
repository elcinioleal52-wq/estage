import { randomUUID } from "node:crypto";
import { ApiError } from "../utils/api-error.js";
import {
  calculateTotalCents,
  distributeCents,
  fromCents,
  percentageToRateMicros,
  rateMicrosToPercentage,
  toCents,
} from "./finance-math.js";

const MAX_AMOUNT_CENTS = 9_999_999_999_999n;
const BACKFILL_REGULARIZATION_PERMISSION = "financial.backfill.regularize";

function assertOperator(user) {
  if (user?.role !== "institution_staff") {
    throw new ApiError(403, "FORBIDDEN", "Only the institution operator can access operational financial data.");
  }
}

function assertAdministrator(user) {
  if (user?.role !== "admin") {
    throw new ApiError(403, "FORBIDDEN", "Only the administrator can change financial configuration.");
  }
}

function parseRate(value) {
  try {
    return percentageToRateMicros(value);
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "The installment rate is invalid.");
  }
}

function moneyCents(value) {
  try {
    return toCents(value);
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "The amount is invalid.");
  }
}

export function createFinanceService(pool) {
  async function transaction(operation) {
    const connection = await pool.getConnection();
    let release = true;
    let started = false;
    try {
      await connection.beginTransaction();
      started = true;
      const result = await operation(connection);
      await connection.commit();
      started = false;
      return result;
    } catch (error) {
      if (started) {
        try {
          await connection.rollback();
        } catch (rollbackError) {
          release = false;
          connection.destroy();
          error.rollbackError = rollbackError;
        }
      }
      throw error;
    } finally {
      if (release) connection.release();
    }
  }

  async function audit(connection, {
    eventType,
    entityType,
    entityId,
    enrollmentId = null,
    actorId = null,
    reason = null,
    previousValues = null,
    newValues = null,
  }) {
    await connection.execute(
      `INSERT INTO financial_audit_log
       (event_type, entity_type, entity_id, enrollment_id, actor_user_id,
        reason, previous_values, new_values)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        eventType,
        entityType,
        entityId,
        enrollmentId,
        actorId,
        reason,
        previousValues === null ? null : JSON.stringify(previousValues),
        newValues === null ? null : JSON.stringify(newValues),
      ],
    );
  }

  async function selectInstallments(connection, enrollmentId, { lock = false } = {}) {
    const [rows] = await connection.execute(
      `SELECT i.id, i.installment_number, i.amount,
              COALESCE(paid.paid_amount, 0.00) AS paid_amount,
              GREATEST(i.amount - COALESCE(paid.paid_amount, 0.00), 0.00) AS balance
       FROM financial_installments i
       LEFT JOIN (
         SELECT a.installment_id, SUM(a.amount) AS paid_amount
         FROM financial_allocations a
         JOIN financial_payments p ON p.id = a.payment_id
         LEFT JOIN financial_reversals r ON r.payment_id = p.id
         WHERE a.enrollment_id = ? AND r.id IS NULL
         GROUP BY a.installment_id
       ) paid ON paid.installment_id = i.id
       WHERE i.enrollment_id = ?
       ORDER BY i.installment_number${lock ? " FOR UPDATE" : ""}`,
      [enrollmentId, enrollmentId],
    );
    return rows.map((row) => ({
      id: String(row.id),
      installment_number: Number(row.installment_number),
      amount: String(row.amount),
      paid_amount: String(row.paid_amount),
      balance: String(row.balance),
      due_at: null,
      status: moneyCents(row.balance) === 0n
        ? "settled"
        : moneyCents(row.paid_amount) > 0n
          ? "partially_paid"
          : "pending",
    }));
  }

  async function selectPayment(connection, paymentId) {
    const [rows] = await connection.execute(
      `SELECT p.id, p.enrollment_id, p.idempotency_key, p.amount, p.paid_at,
              p.recorded_by, u.email AS recorded_by_name,
              r.id AS reversal_id, r.reason AS reversal_reason,
              r.original_amount AS reversed_original_amount,
              r.corrected_amount AS reversed_corrected_amount,
              r.authorized_by AS reversal_authorized_by,
              r.reversed_at,
              receipt.id AS receipt_id, receipt.receipt_number
       FROM financial_payments p
       JOIN users u ON u.id = p.recorded_by
       LEFT JOIN financial_reversals r ON r.payment_id = p.id
       LEFT JOIN financial_receipts receipt ON receipt.payment_id = p.id
       WHERE p.id = ? LIMIT 1`,
      [paymentId],
    );
    if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "Payment not found.");
    const [allocations] = await connection.execute(
      `SELECT a.installment_id, i.installment_number, a.amount
       FROM financial_allocations a
       JOIN financial_installments i ON i.id = a.installment_id
       WHERE a.payment_id = ? ORDER BY i.installment_number`,
      [paymentId],
    );
    const payment = rows[0];
    return {
      id: String(payment.id),
      enrollment_id: String(payment.enrollment_id),
      amount: String(payment.amount),
      paid_at: payment.paid_at,
      recorded_by: payment.recorded_by_name,
      status: payment.reversal_id ? "reversed" : "allocated",
      allocations: allocations.map((allocation) => ({
        installment_id: String(allocation.installment_id),
        installment_number: Number(allocation.installment_number),
        amount: String(allocation.amount),
      })),
      reversal: payment.reversal_id ? {
        id: String(payment.reversal_id),
        reason: payment.reversal_reason,
        original_amount: String(payment.reversed_original_amount),
        corrected_amount: String(payment.reversed_corrected_amount),
        authorized_by: String(payment.reversal_authorized_by),
        reversed_at: payment.reversed_at,
      } : null,
      receipt: payment.receipt_id ? {
        id: String(payment.receipt_id),
        receipt_number: payment.receipt_number,
      } : null,
    };
  }

  async function loadEnrollment(connection, enrollmentId) {
    const [rows] = await connection.execute(
      `SELECT e.id, e.class_id, e.student_id, e.status AS enrollment_status,
              e.enrolled_at, s.first_name, s.last_name, c.name AS class_name,
              c.course_id, co.name AS course_name,
              plan.base_price, plan.installment_rate,
              plan.global_installment_limit, plan.course_installment_limit,
              plan.effective_installment_limit, plan.installment_count,
              plan.total_amount, plan.is_frozen, plan.is_migration_backfill,
              plan.created_at AS plan_created_at,
              regularization.id AS regularization_id,
              regularization.confirmed_amount AS regularized_amount,
              regularization.information_source AS regularization_source,
              regularization.reason AS regularization_reason,
              regularization.authorized_by AS regularized_by,
              regularization.applied_at AS regularized_at
       FROM enrollments e
       JOIN students s ON s.id = e.student_id
       JOIN classes c ON c.id = e.class_id
       JOIN courses co ON co.id = c.course_id
       JOIN enrollment_financial_plans plan ON plan.enrollment_id = e.id
       LEFT JOIN financial_plan_regularizations regularization
         ON regularization.enrollment_id = e.id AND regularization.status = 'applied'
       WHERE e.id = ? LIMIT 1`,
      [enrollmentId],
    );
    if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "Enrollment financial plan not found.");
    return rows[0];
  }

  async function loadEnrollmentDetails(connection, enrollmentId) {
    const enrollment = await loadEnrollment(connection, enrollmentId);
    const isUnregularizedBackfill =
      Boolean(enrollment.is_migration_backfill) && enrollment.regularization_id === null;
    const storedInstallments = await selectInstallments(connection, enrollmentId);
    const installments = isUnregularizedBackfill
      ? storedInstallments.map((installment) => ({
          ...installment,
          amount: null,
          paid_amount: null,
          balance: null,
          status: "unregularized_placeholder",
        }))
      : storedInstallments;
    const [paymentRows] = await connection.execute(
      "SELECT id FROM financial_payments WHERE enrollment_id = ? ORDER BY paid_at, id",
      [enrollmentId],
    );
    const payments = [];
    for (const payment of paymentRows) payments.push(await selectPayment(connection, payment.id));
    const [receipts] = await connection.execute(
      `SELECT id, receipt_number, payment_id, amount, paid_at, responsible_name, issued_at
       FROM financial_receipts WHERE enrollment_id = ? ORDER BY issued_at, id`,
      [enrollmentId],
    );
    const [history] = await connection.execute(
      `SELECT id, event_type, entity_type, entity_id, actor_user_id, reason,
              previous_values, new_values, created_at
       FROM financial_audit_log WHERE enrollment_id = ?
       ORDER BY created_at DESC, id DESC`,
      [enrollmentId],
    );
    const paidCents = isUnregularizedBackfill
      ? null
      : installments.reduce(
          (total, installment) => total + moneyCents(installment.paid_amount),
          0n,
        );
    const plan = {
      base_price: isUnregularizedBackfill ? null : String(enrollment.base_price),
      installment_rate: String(enrollment.installment_rate),
      installment_rate_percentage: rateMicrosToPercentage(
        BigInt(Math.round(Number(enrollment.installment_rate) * 1_000_000)),
      ),
      global_installment_limit: Number(enrollment.global_installment_limit),
      course_installment_limit: enrollment.course_installment_limit === null
        ? null
        : Number(enrollment.course_installment_limit),
      effective_installment_limit: Number(enrollment.effective_installment_limit),
      installment_count: Number(enrollment.installment_count),
      total_amount: isUnregularizedBackfill ? null : String(enrollment.total_amount),
      total_received: paidCents === null ? null : fromCents(paidCents),
      balance: paidCents === null
        ? null
        : fromCents(moneyCents(enrollment.total_amount) - paidCents),
      frozen: Boolean(enrollment.is_frozen),
      is_migration_backfill: Boolean(enrollment.is_migration_backfill),
      is_unregularized_backfill: isUnregularizedBackfill,
      regularization: enrollment.regularization_id === null
        ? null
        : {
            id: String(enrollment.regularization_id),
            confirmed_amount: String(enrollment.regularized_amount),
            information_source: enrollment.regularization_source,
            reason: enrollment.regularization_reason,
            authorized_by: String(enrollment.regularized_by),
            applied_at: enrollment.regularized_at,
          },
      created_at: enrollment.plan_created_at,
      installments,
    };
    return {
      enrollment: {
        id: String(enrollment.id),
        class_id: String(enrollment.class_id),
        student_id: String(enrollment.student_id),
        status: enrollment.enrollment_status,
        enrolled_at: enrollment.enrolled_at,
        student_name: `${enrollment.first_name} ${enrollment.last_name}`,
        class_name: enrollment.class_name,
        course_id: String(enrollment.course_id),
        course_name: enrollment.course_name,
      },
      plan,
      payments,
      receipts: receipts.map((receipt) => ({
        ...receipt,
        id: String(receipt.id),
        payment_id: String(receipt.payment_id),
      })),
      history: history.map((entry) => ({
        ...entry,
        id: String(entry.id),
        entity_id: String(entry.entity_id),
        actor_user_id: entry.actor_user_id === null ? null : String(entry.actor_user_id),
      })),
      overdue_installments: null,
      automatic_allocation: null,
      allocation_note: "A agenda não define datas de vencimento; confirme manualmente a distribuição por prestação.",
    };
  }

  async function loadReport(connection, query, exportLimit = null) {
    const clauses = [
      `(plan.is_migration_backfill = FALSE OR EXISTS (
        SELECT 1 FROM financial_plan_regularizations regularization
        WHERE regularization.enrollment_id = e.id
          AND regularization.status = 'applied'
      ))`,
    ];
    const values = [];
    if (query.course_id) {
      clauses.push("c.course_id = ?");
      values.push(query.course_id);
    }
    if (query.class_id) {
      clauses.push("e.class_id = ?");
      values.push(query.class_id);
    }
    if (query.enrollment_id) {
      clauses.push("e.id = ?");
      values.push(query.enrollment_id);
    }
    if (query.from || query.to) {
      const dateClauses = [];
      const dateValues = [];
      if (query.from) {
        dateClauses.push("p.paid_at >= ?");
        dateValues.push(`${query.from} 00:00:00`);
      }
      if (query.to) {
        dateClauses.push("p.paid_at < DATE_ADD(?, INTERVAL 1 DAY)");
        dateValues.push(query.to);
      }
      clauses.push(
        `EXISTS (SELECT 1 FROM financial_payments p
          WHERE p.enrollment_id = e.id AND ${dateClauses.join(" AND ")})`,
      );
      values.push(...dateValues);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const allReceived = `(SELECT COALESCE(SUM(a.amount), 0.00)
      FROM financial_allocations a
      JOIN financial_payments p ON p.id = a.payment_id
      WHERE p.enrollment_id = e.id
        AND NOT EXISTS (SELECT 1 FROM financial_reversals r WHERE r.payment_id = p.id))`;
    const periodDateClauses = [];
    const periodDateValues = [];
    if (query.from) {
      periodDateClauses.push("p.paid_at >= ?");
      periodDateValues.push(`${query.from} 00:00:00`);
    }
    if (query.to) {
      periodDateClauses.push("p.paid_at < DATE_ADD(?, INTERVAL 1 DAY)");
      periodDateValues.push(query.to);
    }
    const periodReceived = `(SELECT COALESCE(SUM(a.amount), 0.00)
      FROM financial_allocations a
      JOIN financial_payments p ON p.id = a.payment_id
      WHERE p.enrollment_id = e.id
        ${periodDateClauses.length ? `AND ${periodDateClauses.join(" AND ")}` : ""}
        AND NOT EXISTS (SELECT 1 FROM financial_reversals r WHERE r.payment_id = p.id))`;
    const receivedValues = [...periodDateValues];
    const installmentPaid = `(SELECT COALESCE(SUM(a.amount), 0.00)
      FROM financial_allocations a
      JOIN financial_payments p ON p.id = a.payment_id
      WHERE a.installment_id = i.id
        AND NOT EXISTS (SELECT 1 FROM financial_reversals r WHERE r.payment_id = p.id))`;
    const select = `SELECT e.id AS enrollment_id, e.status AS enrollment_status,
      e.enrolled_at, c.id AS class_id, c.name AS class_name,
      co.id AS course_id, co.name AS course_name,
      CONCAT_WS(' ', s.first_name, s.last_name) AS student_name,
      plan.installment_count, plan.is_migration_backfill,
      plan.total_amount AS total_planned,
      ${allReceived} AS total_received,
      ${periodReceived} AS received_in_period,
      (SELECT COUNT(*) FROM financial_installments i
       WHERE i.enrollment_id = e.id AND i.amount <= ${installmentPaid}) AS settled_installments,
      (SELECT COUNT(*) FROM financial_installments i
       WHERE i.enrollment_id = e.id AND ${installmentPaid} > 0 AND i.amount > ${installmentPaid}) AS partial_installments,
      (SELECT COUNT(*) FROM financial_installments i
       WHERE i.enrollment_id = e.id AND ${installmentPaid} = 0) AS pending_installments
      FROM enrollments e
      JOIN classes c ON c.id = e.class_id
      JOIN courses co ON co.id = c.course_id
      JOIN students s ON s.id = e.student_id
      JOIN enrollment_financial_plans plan ON plan.enrollment_id = e.id
      LEFT JOIN financial_plan_regularizations regularization
        ON regularization.enrollment_id = e.id AND regularization.status = 'applied'
      ${where}`;
    const [rows] = await connection.execute(
      `${select} ORDER BY co.name, c.name, s.last_name, s.first_name, e.id
       LIMIT ? OFFSET ?`,
      [...receivedValues, ...values, query.limit, query.offset],
    );
    const [[summary]] = await connection.execute(
      `SELECT COUNT(*) AS total_enrollments,
        COALESCE(SUM(plan.total_amount), 0.00) AS total_planned,
        COALESCE(SUM(${allReceived}), 0.00) AS total_received,
        COALESCE(SUM(${periodReceived}), 0.00) AS received_in_period
       FROM enrollments e
       JOIN classes c ON c.id = e.class_id
       JOIN enrollment_financial_plans plan ON plan.enrollment_id = e.id
       ${where}`,
      [...receivedValues, ...values],
    );
    const total = Number(summary.total_enrollments);
    const limit = exportLimit ?? query.limit;
    const offset = exportLimit ? 0 : query.offset;
    if (exportLimit && total > exportLimit) {
      throw new ApiError(
        413,
        "EXPORT_LIMIT_EXCEEDED",
        `The export contains ${total} enrollments; narrow the filters to ${exportLimit} or fewer.`,
      );
    }
    return {
      data: rows.map((row) => ({
        ...row,
        enrollment_id: String(row.enrollment_id),
        class_id: String(row.class_id),
        course_id: String(row.course_id),
        installment_count: Number(row.installment_count),
        is_migration_backfill: Boolean(row.is_migration_backfill),
        settled_installments: Number(row.settled_installments),
        partial_installments: Number(row.partial_installments),
        pending_installments: Number(row.pending_installments),
        balance: fromCents(moneyCents(row.total_planned) - moneyCents(row.total_received)),
      })),
      pagination: {
        limit,
        offset,
        total,
      },
      summary: {
        total_enrollments: total,
        total_planned: String(summary.total_planned),
        total_received: String(summary.total_received),
        received_in_period: String(summary.received_in_period),
        balance: fromCents(moneyCents(summary.total_planned) - moneyCents(summary.total_received)),
      },
      filters: {
        course_id: query.course_id ?? null,
        class_id: query.class_id ?? null,
        enrollment_id: query.enrollment_id ?? null,
        from: query.from ?? null,
        to: query.to ?? null,
      },
    };
  }

  return {
    getSettings(user) {
      assertAdministrator(user);
      return pool.execute(
        `SELECT installment_rate, maximum_installments, updated_at
         FROM financial_settings WHERE id = 1`,
      ).then(([rows]) => {
        if (!rows[0]) throw new ApiError(500, "FINANCIAL_SETTINGS_MISSING", "Financial settings are not initialized.");
        return {
          installment_rate: String(rows[0].installment_rate),
          installment_rate_percentage: rateMicrosToPercentage(
            BigInt(Math.round(Number(rows[0].installment_rate) * 1_000_000)),
          ),
          maximum_installments: Number(rows[0].maximum_installments),
          updated_at: rows[0].updated_at,
        };
      });
    },

    updateSettings(data, user) {
      assertAdministrator(user);
      const rateMicros = parseRate(data.installment_rate_percentage);
      return transaction(async (connection) => {
        const [rows] = await connection.execute(
          "SELECT installment_rate, maximum_installments FROM financial_settings WHERE id = 1 FOR UPDATE",
        );
        if (!rows[0]) throw new ApiError(500, "FINANCIAL_SETTINGS_MISSING", "Financial settings are not initialized.");
        const previous = {
          installment_rate_percentage: rateMicrosToPercentage(
            BigInt(Math.round(Number(rows[0].installment_rate) * 1_000_000)),
          ),
          maximum_installments: Number(rows[0].maximum_installments),
        };
        await connection.execute(
          `UPDATE financial_settings
           SET installment_rate = ?, maximum_installments = ? WHERE id = 1`,
          [Number(rateMicros) / 1_000_000, data.maximum_installments],
        );
        const next = {
          installment_rate_percentage: String(data.installment_rate_percentage),
          maximum_installments: data.maximum_installments,
        };
        await audit(connection, {
          eventType: "financial_settings_updated",
          entityType: "settings",
          entityId: 1,
          actorId: user.id,
          reason: data.reason,
          previousValues: previous,
          newValues: next,
        });
        return {
          installment_rate_percentage: String(data.installment_rate_percentage),
          maximum_installments: data.maximum_installments,
        };
      });
    },

    listCourses(user) {
      assertAdministrator(user);
      return pool.execute(
        `SELECT id, name, default_price, installment_limit
         FROM courses ORDER BY name, id`,
      ).then(([rows]) => ({
        data: rows.map((row) => ({
          id: String(row.id),
          name: row.name,
          default_price: String(row.default_price),
          installment_limit: row.installment_limit === null
            ? null
            : Number(row.installment_limit),
        })),
      }));
    },

    updateCourseSettings(courseId, data, user) {
      assertAdministrator(user);
      return transaction(async (connection) => {
        const [rows] = await connection.execute(
          `SELECT id, default_price, installment_limit FROM courses
           WHERE id = ? LIMIT 1 FOR UPDATE`,
          [courseId],
        );
        if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "Course not found.");
        const previous = {
          default_price: String(rows[0].default_price),
          installment_limit: rows[0].installment_limit === null
            ? null
            : Number(rows[0].installment_limit),
        };
        const defaultPrice = data.default_price ?? previous.default_price;
        const installmentLimit = data.installment_limit === undefined
          ? previous.installment_limit
          : data.installment_limit;
        await connection.execute(
          `UPDATE courses SET default_price = ?, installment_limit = ?
           WHERE id = ?`,
          [defaultPrice, installmentLimit, courseId],
        );
        await audit(connection, {
          eventType: "course_financial_settings_updated",
          entityType: "course",
          entityId: courseId,
          actorId: user.id,
          reason: data.reason,
          previousValues: previous,
          newValues: {
            default_price: defaultPrice,
            installment_limit: installmentLimit,
          },
        });
        return {
          id: String(courseId),
          default_price: String(defaultPrice),
          installment_limit: installmentLimit,
        };
      });
    },

    listClasses(user) {
      assertOperator(user);
      return pool.execute(
        `SELECT c.id, c.name, c.course_id, co.name AS course_name,
                c.price, c.starts_on, c.ends_on, c.status
         FROM classes c JOIN courses co ON co.id = c.course_id
         ORDER BY co.name, c.name, c.id`,
      ).then(([rows]) => ({
        data: rows.map((row) => ({
          ...row,
          id: String(row.id),
          course_id: String(row.course_id),
          price: String(row.price),
        })),
      }));
    },

    async listHistoricalPlans(user) {
      assertOperator(user);
      const [rows] = await pool.execute(
        `SELECT e.id AS enrollment_id, e.status AS enrollment_status,
                s.first_name, s.last_name, c.name AS class_name,
                co.name AS course_name, p.is_frozen,
                regularization.id AS regularization_id,
                regularization.confirmed_amount,
                regularization.information_source,
                regularization.reason AS regularization_reason,
                regularization.authorized_by,
                regularization.applied_at,
                EXISTS (
                  SELECT 1 FROM financial_payments payment
                  WHERE payment.enrollment_id = e.id
                ) AS has_payments,
                EXISTS (
                  SELECT 1 FROM financial_receipts receipt
                  WHERE receipt.enrollment_id = e.id
                ) AS has_receipts,
                EXISTS (
                  SELECT 1 FROM financial_user_permissions permission
                  WHERE permission.user_id = ?
                    AND permission.permission_key = ?
                ) AS can_regularize
         FROM enrollment_financial_plans p
         JOIN enrollments e ON e.id = p.enrollment_id
         JOIN students s ON s.id = e.student_id
         JOIN classes c ON c.id = e.class_id
         JOIN courses co ON co.id = c.course_id
         LEFT JOIN financial_plan_regularizations regularization
           ON regularization.enrollment_id = e.id
         WHERE p.is_migration_backfill = TRUE
         ORDER BY regularization.applied_at DESC, e.id`,
        [user.id, BACKFILL_REGULARIZATION_PERMISSION],
      );
      return {
        data: rows.map((row) => {
          const regularized = row.regularization_id !== null;
          const blockedByActivity = Boolean(row.has_payments) || Boolean(row.has_receipts);
          return {
            enrollment_id: String(row.enrollment_id),
            enrollment_status: row.enrollment_status,
            student_name: `${row.first_name} ${row.last_name}`,
            course_name: row.course_name,
            class_name: row.class_name,
            placeholder: "Valor legado desconhecido; 0,00 Kz não é preço confirmado nem dívida.",
            frozen: Boolean(row.is_frozen),
            status: regularized
              ? "regularized"
              : blockedByActivity
                ? "blocked_existing_activity"
                : "pending",
            has_payments: Boolean(row.has_payments),
            has_receipts: Boolean(row.has_receipts),
            can_regularize: Boolean(row.can_regularize) && !regularized && !blockedByActivity,
            regularization: regularized
              ? {
                  id: String(row.regularization_id),
                  confirmed_amount: String(row.confirmed_amount),
                  information_source: row.information_source,
                  reason: row.regularization_reason,
                  authorized_by: String(row.authorized_by),
                  applied_at: row.applied_at,
                }
              : null,
          };
        }),
      };
    },

    regularizeHistoricalPlan(enrollmentId, data, user) {
      assertOperator(user);
      const confirmedAmount = data.confirmed_amount;
      const confirmedCents = moneyCents(confirmedAmount);
      if (confirmedCents > MAX_AMOUNT_CENTS) {
        throw new ApiError(
          400,
          "FINANCIAL_AMOUNT_EXCEEDS_LIMIT",
          "The confirmed amount exceeds the maximum supported financial amount.",
        );
      }

      return transaction(async (connection) => {
        const [enrollments] = await connection.execute(
          `SELECT e.id, e.class_id, e.status, s.first_name, s.last_name,
                  c.name AS class_name, co.name AS course_name
           FROM enrollments e
           JOIN students s ON s.id = e.student_id
           JOIN classes c ON c.id = e.class_id
           JOIN courses co ON co.id = c.course_id
           WHERE e.id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        if (!enrollments[0]) {
          throw new ApiError(404, "NOT_FOUND", "Enrollment not found.");
        }
        const [permissions] = await connection.execute(
          `SELECT id FROM financial_user_permissions
           WHERE user_id = ? AND permission_key = ? LIMIT 1`,
          [user.id, BACKFILL_REGULARIZATION_PERMISSION],
        );
        if (!permissions.length) {
          throw new ApiError(
            403,
            "FINANCIAL_BACKFILL_REGULARIZATION_NOT_AUTHORIZED",
            "This account has not been explicitly granted permission to regularize historical financial plans.",
          );
        }

        const [plans] = await connection.execute(
          `SELECT * FROM enrollment_financial_plans
           WHERE enrollment_id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        const plan = plans[0];
        if (!plan || !Boolean(plan.is_migration_backfill)) {
          throw new ApiError(
            409,
            "NOT_A_FINANCIAL_BACKFILL",
            "Only historical financial backfill plans can be regularized.",
          );
        }
        const [existingRegularizations] = await connection.execute(
          `SELECT id FROM financial_plan_regularizations
           WHERE enrollment_id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        if (existingRegularizations.length) {
          throw new ApiError(
            409,
            "FINANCIAL_BACKFILL_ALREADY_REGULARIZED",
            "This historical financial plan has already been regularized.",
          );
        }
        const [payments] = await connection.execute(
          `SELECT id FROM financial_payments
           WHERE enrollment_id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        const [receipts] = await connection.execute(
          `SELECT id FROM financial_receipts
           WHERE enrollment_id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        if (payments.length || receipts.length) {
          throw new ApiError(
            409,
            "FINANCIAL_BACKFILL_HAS_ACTIVITY",
            "This plan has payments or receipts. Resolve the historical financial activity without deleting or transferring it before regularization.",
          );
        }

        const [installments] = await connection.execute(
          `SELECT id, installment_number, amount
           FROM financial_installments
           WHERE enrollment_id = ? ORDER BY installment_number FOR UPDATE`,
          [enrollmentId],
        );
        if (installments.length !== 1 || Number(plan.installment_count) !== 1) {
          throw new ApiError(
            409,
            "FINANCIAL_BACKFILL_SHAPE_UNSUPPORTED",
            "The historical plan does not have the expected single placeholder installment.",
          );
        }

        const enrollment = enrollments[0];
        const originalPlan = {
          enrollment_id: String(plan.enrollment_id),
          class_id: String(plan.class_id),
          base_price: String(plan.base_price),
          installment_rate: String(plan.installment_rate),
          global_installment_limit: Number(plan.global_installment_limit),
          course_installment_limit: plan.course_installment_limit === null
            ? null
            : Number(plan.course_installment_limit),
          effective_installment_limit: Number(plan.effective_installment_limit),
          installment_count: Number(plan.installment_count),
          total_amount: String(plan.total_amount),
          is_frozen: Boolean(plan.is_frozen),
          is_migration_backfill: Boolean(plan.is_migration_backfill),
          enrollment_status: enrollment.status,
        };
        const originalInstallment = {
          id: String(installments[0].id),
          installment_number: Number(installments[0].installment_number),
          amount: String(installments[0].amount),
        };
        const [regularization] = await connection.execute(
          `INSERT INTO financial_plan_regularizations
           (enrollment_id, original_plan, original_installment,
            confirmed_amount, information_source, reason, authorized_by)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            enrollmentId,
            JSON.stringify(originalPlan),
            JSON.stringify(originalInstallment),
            confirmedAmount,
            data.information_source,
            data.reason,
            user.id,
          ],
        );
        await connection.execute(
          `DELETE FROM financial_installments
           WHERE enrollment_id = ?`,
          [enrollmentId],
        );
        await connection.execute(
          `UPDATE enrollment_financial_plans
           SET base_price = ?, installment_rate = 0.000000,
               global_installment_limit = 1, course_installment_limit = NULL,
               effective_installment_limit = 1, installment_count = 1,
               total_amount = ?, is_frozen = TRUE
           WHERE enrollment_id = ?`,
          [confirmedAmount, confirmedAmount, enrollmentId],
        );
        await connection.execute(
          `INSERT INTO financial_installments
           (enrollment_id, installment_number, amount)
           VALUES (?, 1, ?)`,
          [enrollmentId, confirmedAmount],
        );
        await connection.execute(
          `UPDATE financial_plan_regularizations
           SET status = 'applied', applied_at = CURRENT_TIMESTAMP(6)
           WHERE id = ?`,
          [regularization.insertId],
        );
        await audit(connection, {
          eventType: "historical_plan_regularized",
          entityType: "enrollment_plan",
          entityId: enrollmentId,
          enrollmentId,
          actorId: user.id,
          reason: data.reason,
          previousValues: {
            plan: originalPlan,
            installment: originalInstallment,
          },
          newValues: {
            regularization_id: String(regularization.insertId),
            base_price: confirmedAmount,
            installment_rate: "0.000000",
            installment_count: 1,
            total_amount: confirmedAmount,
            information_source: data.information_source,
            permission_key: BACKFILL_REGULARIZATION_PERMISSION,
          },
        });
        return loadEnrollmentDetails(connection, enrollmentId);
      });
    },

    updateClassPrice(classId, data, user) {
      assertOperator(user);
      return transaction(async (connection) => {
        const [rows] = await connection.execute(
          `SELECT id, price FROM classes WHERE id = ? LIMIT 1 FOR UPDATE`,
          [classId],
        );
        if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "Class not found.");
        const previous = { price: String(rows[0].price) };
        await connection.execute(
          "UPDATE classes SET price = ? WHERE id = ?",
          [data.price, classId],
        );
        await audit(connection, {
          eventType: "class_price_updated",
          entityType: "class",
          entityId: classId,
          actorId: user.id,
          reason: data.reason,
          previousValues: previous,
          newValues: { price: data.price },
        });
        return { id: String(classId), price: String(data.price) };
      });
    },

    async report(query, user, exportLimit = null) {
      assertOperator(user);
      const connection = await pool.getConnection();
      try {
        return await loadReport(
          connection,
          exportLimit ? { ...query, limit: exportLimit, offset: 0 } : query,
          exportLimit,
        );
      } finally {
        connection.release();
      }
    },

    async getEnrollment(enrollmentId, user) {
      assertOperator(user);
      const connection = await pool.getConnection();
      try {
        return await loadEnrollmentDetails(connection, enrollmentId);
      } finally {
        connection.release();
      }
    },

    updatePlan(enrollmentId, { installmentCount, reason }, user) {
      assertOperator(user);
      return transaction(async (connection) => {
        const [enrollments] = await connection.execute(
          `SELECT e.id, e.status, plan.*
           FROM enrollments e
           JOIN enrollment_financial_plans plan ON plan.enrollment_id = e.id
           WHERE e.id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        const current = enrollments[0];
        if (!current) throw new ApiError(404, "NOT_FOUND", "Enrollment financial plan not found.");
        if (current.status !== "pending" || Number(current.is_frozen)) {
          throw new ApiError(409, "FINANCIAL_PLAN_FROZEN", "The financial plan is frozen after enrollment confirmation.");
        }
        const [payments] = await connection.execute(
          "SELECT id FROM financial_payments WHERE enrollment_id = ? LIMIT 1 FOR UPDATE",
          [enrollmentId],
        );
        if (payments.length) {
          throw new ApiError(409, "FINANCIAL_PLAN_HAS_PAYMENTS", "A plan with recorded payments cannot be changed.");
        }
        if (installmentCount > Number(current.effective_installment_limit)) {
          throw new ApiError(400, "INSTALLMENT_LIMIT_EXCEEDED", "The installment count exceeds the limit captured by this plan.");
        }
        const oldCount = Number(current.installment_count);
        const oldTotal = String(current.total_amount);
        const baseCents = moneyCents(current.base_price);
        const rateMicros = BigInt(Math.round(Number(current.installment_rate) * 1_000_000));
        const totalCents = calculateTotalCents(baseCents, rateMicros, installmentCount);
        if (totalCents > MAX_AMOUNT_CENTS) {
          throw new ApiError(
            400,
            "FINANCIAL_AMOUNT_EXCEEDS_LIMIT",
            "The calculated plan exceeds the maximum amount supported by the financial ledger.",
          );
        }
        const installmentAmounts = distributeCents(totalCents, installmentCount);
        await connection.execute(
          `UPDATE enrollment_financial_plans
           SET installment_count = ?, total_amount = ? WHERE enrollment_id = ?`,
          [installmentCount, fromCents(totalCents), enrollmentId],
        );
        await connection.execute(
          "DELETE FROM financial_installments WHERE enrollment_id = ?",
          [enrollmentId],
        );
        for (const [index, amount] of installmentAmounts.entries()) {
          await connection.execute(
            `INSERT INTO financial_installments
             (enrollment_id, installment_number, amount) VALUES (?, ?, ?)`,
            [enrollmentId, index + 1, amount],
          );
        }
        await audit(connection, {
          eventType: "plan_updated",
          entityType: "enrollment_plan",
          entityId: enrollmentId,
          enrollmentId,
          actorId: user.id,
          reason,
          previousValues: {
            installment_count: oldCount,
            total_amount: oldTotal,
          },
          newValues: {
            installment_count: installmentCount,
            total_amount: fromCents(totalCents),
          },
        });
        return loadEnrollmentDetails(connection, enrollmentId);
      });
    },

    recordPayment(enrollmentId, data, user) {
      assertOperator(user);
      return transaction(async (connection) => {
        const amountCents = moneyCents(data.amount);
        const allocations = data.allocations.map((allocation) => ({
          installmentId: allocation.installment_id,
          amount: String(allocation.amount),
          cents: moneyCents(allocation.amount),
        }));
        if (allocations.some((allocation) => allocation.cents <= 0n)) {
          throw new ApiError(400, "INVALID_ALLOCATION", "Every allocation must be greater than zero.");
        }
        if (new Set(allocations.map(({ installmentId }) => installmentId)).size !== allocations.length) {
          throw new ApiError(400, "INVALID_ALLOCATION", "An installment may only appear once per payment.");
        }
        if (allocations.reduce((sum, allocation) => sum + allocation.cents, 0n) !== amountCents) {
          throw new ApiError(400, "INVALID_ALLOCATION", "The allocation total must equal the payment amount.");
        }

        const [enrollmentRows] = await connection.execute(
          `SELECT e.id, e.status, plan.total_amount
           FROM enrollments e
           JOIN enrollment_financial_plans plan ON plan.enrollment_id = e.id
           WHERE e.id = ? LIMIT 1 FOR UPDATE`,
          [enrollmentId],
        );
        const enrollment = enrollmentRows[0];
        if (!enrollment) throw new ApiError(404, "NOT_FOUND", "Enrollment financial plan not found.");

        const [existingRows] = await connection.execute(
          `SELECT id, enrollment_id, amount FROM financial_payments
           WHERE idempotency_key = ? LIMIT 1 FOR UPDATE`,
          [data.idempotency_key],
        );
        if (existingRows[0]) {
          const existing = existingRows[0];
          if (
            String(existing.enrollment_id) !== String(enrollmentId) ||
            moneyCents(existing.amount) !== amountCents
          ) {
            throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This payment request identifier was already used for different data.");
          }
          const payment = await selectPayment(connection, existing.id);
          const requestedAllocations = allocations
            .map(({ installmentId, amount }) => ({ installment_id: installmentId, amount }))
            .sort((left, right) => left.installment_id.localeCompare(right.installment_id));
          const storedAllocations = payment.allocations
            .map(({ installment_id, amount }) => ({ installment_id, amount }))
            .sort((left, right) => left.installment_id.localeCompare(right.installment_id));
          if (JSON.stringify(requestedAllocations) !== JSON.stringify(storedAllocations)) {
            throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This payment request identifier was already used for different allocations.");
          }
          return { ...payment, idempotent_replay: true };
        }

        if (["cancelled", "deserted"].includes(enrollment.status)) {
          throw new ApiError(409, "ENROLLMENT_NOT_PAYABLE", "Payments cannot be registered for a cancelled or deserted enrollment.");
        }
        const installments = await selectInstallments(connection, enrollmentId, { lock: true });
        const installmentById = new Map(installments.map((installment) => [installment.id, installment]));
        for (const allocation of allocations) {
          const installment = installmentById.get(allocation.installmentId);
          if (!installment) {
            throw new ApiError(400, "INVALID_ALLOCATION", "Every allocated installment must belong to this enrollment.");
          }
          if (allocation.cents > moneyCents(installment.balance)) {
            throw new ApiError(409, "INSTALLMENT_OVERPAID", `The allocation exceeds the balance of installment ${installment.installment_number}.`);
          }
        }
        const outstandingCents = installments.reduce(
          (sum, installment) => sum + moneyCents(installment.balance),
          0n,
        );
        if (amountCents > outstandingCents) {
          throw new ApiError(409, "PAYMENT_EXCEEDS_BALANCE", "The payment exceeds the outstanding enrollment balance.");
        }

        const paidAt = data.paid_at?.replace("T", " ") ?? null;
        const [inserted] = await connection.execute(
          `INSERT INTO financial_payments
           (enrollment_id, idempotency_key, amount, paid_at, recorded_by)
           VALUES (?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP(6)), ?)`,
          [enrollmentId, data.idempotency_key, data.amount, paidAt, user.id],
        );
        for (const allocation of allocations) {
          await connection.execute(
            `INSERT INTO financial_allocations
             (payment_id, installment_id, enrollment_id, amount)
             VALUES (?, ?, ?, ?)`,
            [inserted.insertId, allocation.installmentId, enrollmentId, allocation.amount],
          );
        }
        await audit(connection, {
          eventType: "payment_registered",
          entityType: "payment",
          entityId: inserted.insertId,
          enrollmentId,
          actorId: user.id,
          newValues: {
            amount: data.amount,
            paid_at: paidAt,
            allocations: allocations.map(({ installmentId, amount }) => ({
              installment_id: installmentId,
              amount,
            })),
          },
        });
        return selectPayment(connection, inserted.insertId);
      });
    },

    reversePayment(paymentId, { reason }, user) {
      assertOperator(user);
      return transaction(async (connection) => {
        const [references] = await connection.execute(
          "SELECT enrollment_id FROM financial_payments WHERE id = ? LIMIT 1",
          [paymentId],
        );
        if (!references[0]) throw new ApiError(404, "NOT_FOUND", "Payment not found.");
        const enrollmentId = String(references[0].enrollment_id);
        const [enrollmentRows] = await connection.execute(
          "SELECT id FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
          [enrollmentId],
        );
        if (!enrollmentRows.length) throw new ApiError(404, "NOT_FOUND", "Enrollment not found.");
        const [paymentRows] = await connection.execute(
          `SELECT id, amount FROM financial_payments
           WHERE id = ? AND enrollment_id = ? LIMIT 1 FOR UPDATE`,
          [paymentId, enrollmentId],
        );
        if (!paymentRows[0]) throw new ApiError(404, "NOT_FOUND", "Payment not found.");
        const [existing] = await connection.execute(
          "SELECT id FROM financial_reversals WHERE payment_id = ? LIMIT 1 FOR UPDATE",
          [paymentId],
        );
        if (existing.length) {
          throw new ApiError(409, "PAYMENT_ALREADY_REVERSED", "This payment has already been reversed.");
        }
        const [allocationRows] = await connection.execute(
          `SELECT installment_id, amount FROM financial_allocations
           WHERE payment_id = ? ORDER BY installment_id FOR UPDATE`,
          [paymentId],
        );
        const oldAmount = String(paymentRows[0].amount);
        await connection.execute(
          `INSERT INTO financial_reversals
           (payment_id, enrollment_id, reason, original_amount, corrected_amount, authorized_by)
           VALUES (?, ?, ?, ?, 0.00, ?)`,
          [paymentId, enrollmentId, reason, oldAmount, user.id],
        );
        await audit(connection, {
          eventType: "payment_reversed",
          entityType: "payment",
          entityId: paymentId,
          enrollmentId,
          actorId: user.id,
          reason,
          previousValues: {
            amount: oldAmount,
            allocations: allocationRows.map((allocation) => ({
              installment_id: String(allocation.installment_id),
              amount: String(allocation.amount),
            })),
          },
          newValues: { amount: "0.00" },
        });
        return selectPayment(connection, paymentId);
      });
    },

    issueReceipt(paymentId, user) {
      assertOperator(user);
      return transaction(async (connection) => {
        const [references] = await connection.execute(
          "SELECT enrollment_id FROM financial_payments WHERE id = ? LIMIT 1",
          [paymentId],
        );
        if (!references[0]) throw new ApiError(404, "NOT_FOUND", "Payment not found.");
        const enrollmentId = String(references[0].enrollment_id);
        const [enrollments] = await connection.execute(
          "SELECT id FROM enrollments WHERE id = ? LIMIT 1 FOR UPDATE",
          [enrollmentId],
        );
        if (!enrollments.length) throw new ApiError(404, "NOT_FOUND", "Enrollment not found.");
        const [payments] = await connection.execute(
          `SELECT p.id, p.enrollment_id, p.amount, p.paid_at,
                  p.recorded_by, u.email AS responsible_name,
                  s.first_name, s.last_name, co.name AS course_name,
                  c.name AS class_name
           FROM financial_payments p
           JOIN users u ON u.id = p.recorded_by
           JOIN enrollments e ON e.id = p.enrollment_id
           JOIN students s ON s.id = e.student_id
           JOIN classes c ON c.id = e.class_id
           JOIN courses co ON co.id = c.course_id
           WHERE p.id = ? AND p.enrollment_id = ? LIMIT 1 FOR UPDATE`,
          [paymentId, enrollmentId],
        );
        const payment = payments[0];
        if (!payment) throw new ApiError(404, "NOT_FOUND", "Payment not found.");
        const [existing] = await connection.execute(
          `SELECT id, receipt_number, payment_id, enrollment_id, student_name,
                  course_name, class_name, amount, paid_at, responsible_name,
                  issued_at
           FROM financial_receipts WHERE payment_id = ? LIMIT 1 FOR UPDATE`,
          [paymentId],
        );
        if (existing[0]) {
          return { ...this.formatReceipt(existing[0]), idempotent_replay: true };
        }
        const [reversals] = await connection.execute(
          "SELECT id FROM financial_reversals WHERE payment_id = ? LIMIT 1",
          [paymentId],
        );
        if (reversals.length) {
          throw new ApiError(409, "REVERSED_PAYMENT_RECEIPT", "A receipt cannot be issued for a reversed payment.");
        }
        const receiptNumber = `REC-${randomUUID()}`;
        const snapshot = {
          payment_id: String(payment.id),
          enrollment_id: String(payment.enrollment_id),
          student_name: `${payment.first_name} ${payment.last_name}`,
          course_name: payment.course_name,
          class_name: payment.class_name,
          amount: String(payment.amount),
          paid_at: payment.paid_at,
          responsible_name: payment.responsible_name,
        };
        const [inserted] = await connection.execute(
          `INSERT INTO financial_receipts
           (receipt_number, payment_id, enrollment_id, student_name,
            course_name, class_name, amount, paid_at, responsible_name, issued_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            receiptNumber,
            snapshot.payment_id,
            snapshot.enrollment_id,
            snapshot.student_name,
            snapshot.course_name,
            snapshot.class_name,
            snapshot.amount,
            snapshot.paid_at,
            snapshot.responsible_name,
            user.id,
          ],
        );
        await audit(connection, {
          eventType: "receipt_issued",
          entityType: "receipt",
          entityId: inserted.insertId,
          enrollmentId: payment.enrollment_id,
          actorId: user.id,
          newValues: { receipt_number: receiptNumber, ...snapshot },
        });
        return {
          id: String(inserted.insertId),
          receipt_number: receiptNumber,
          ...snapshot,
          issued_by: String(user.id),
        };
      });
    },

    async getReceipt(receiptId, user) {
      assertOperator(user);
      const [rows] = await pool.execute(
        `SELECT id, receipt_number, payment_id, enrollment_id, student_name,
                course_name, class_name, amount, paid_at, responsible_name,
                issued_by, issued_at
         FROM financial_receipts WHERE id = ? LIMIT 1`,
        [receiptId],
      );
      if (!rows[0]) throw new ApiError(404, "NOT_FOUND", "Receipt not found.");
      return this.formatReceipt(rows[0]);
    },

    formatReceipt(receipt) {
      return {
        ...receipt,
        id: String(receipt.id),
        payment_id: String(receipt.payment_id),
        enrollment_id: String(receipt.enrollment_id),
        issued_by: receipt.issued_by === undefined ? undefined : String(receipt.issued_by),
      };
    },
  };
}
