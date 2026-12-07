import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { Router } from "express";
import { z } from "zod";
import { requireRoles } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import { createFinanceService } from "../services/finance.service.js";
import { mapDatabaseError } from "../utils/api-error.js";

const idSchema = z.string().regex(/^[1-9]\d{0,19}$/);
const moneySchema = z.union([z.number().finite(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,10})(?:\.\d{1,2})?$/));
const positiveMoneySchema = moneySchema.refine((value) => Number(value) > 0);
const rateSchema = z.union([z.number().finite(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,4})(?:\.\d{1,4})?$/));
const reasonSchema = z.string().trim().min(3).max(1000);
const settingsSchema = z.object({
  installment_rate_percentage: rateSchema,
  maximum_installments: z.number().int().min(1).max(65_535),
  reason: reasonSchema,
}).strict();
const courseSettingsSchema = z.object({
  default_price: moneySchema.optional(),
  installment_limit: z.number().int().min(1).max(65_535).nullable().optional(),
  reason: reasonSchema,
}).strict().refine(
  (value) => value.default_price !== undefined || value.installment_limit !== undefined,
);
const classPriceSchema = z.object({
  price: moneySchema,
  reason: reasonSchema,
}).strict();
const historicalRegularizationSchema = z.object({
  confirmed_amount: moneySchema,
  information_source: z.string().trim().min(3).max(1000),
  reason: reasonSchema,
}).strict();
const planSchema = z.object({
  installment_count: z.number().int().min(1).max(65_535),
  reason: reasonSchema,
}).strict();
const allocationSchema = z.object({
  installment_id: idSchema,
  amount: moneySchema,
}).strict();
const paymentSchema = z.object({
  idempotency_key: z.uuid(),
  amount: positiveMoneySchema,
  paid_at: z.iso.datetime({ local: true }).optional(),
  allocations: z.array(allocationSchema).min(1).max(65_535),
}).strict();
const reversalSchema = z.object({
  reason: reasonSchema,
}).strict();
const reportQueryBaseSchema = z.object({
  course_id: idSchema.optional(),
  class_id: idSchema.optional(),
  enrollment_id: idSchema.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}).strict();
const reportQuerySchema = reportQueryBaseSchema.refine(
  ({ from, to }) => !from || !to || from <= to,
  { message: "The start date must not be after the end date." },
);
const exportQuerySchema = reportQueryBaseSchema.extend({
  limit: z.coerce.number().int().min(1).max(10_000).default(10_000),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
}).refine(({ from, to }) => !from || !to || from <= to, {
  message: "The start date must not be after the end date.",
});
const params = (name) => z.object({ [name]: idSchema }).strict();

function documentBuffer(createDocument) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const document = new PDFDocument({ size: "A4", margin: 48 });
    document.on("data", (chunk) => chunks.push(chunk));
    document.on("end", () => resolve(Buffer.concat(chunks)));
    document.on("error", reject);
    createDocument(document);
    document.end();
  });
}

function formatAmount(value) {
  return `${Number(value).toLocaleString("pt-AO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} Kz`;
}

async function reportPdf(report) {
  return documentBuffer((document) => {
    document.fontSize(18).text("Relatório financeiro");
    document.moveDown(0.5);
    document.fontSize(10).text(`Inscrições: ${report.summary.total_enrollments}`);
    document.text(`Total previsto: ${formatAmount(report.summary.total_planned)}`);
    document.text(`Total recebido: ${formatAmount(report.summary.total_received)}`);
    document.text(`Saldo em dívida: ${formatAmount(report.summary.balance)}`);
    document.text(`Recebido no período: ${formatAmount(report.summary.received_in_period)}`);
    document.moveDown();
    for (const row of report.data) {
      document.fontSize(10).text(
        `${row.student_name} | ${row.course_name} | ${row.class_name}`,
        { continued: false },
      );
      document.fontSize(9).text(
        `Inscrição ${row.enrollment_id} · Previsto ${formatAmount(row.total_planned)} · Recebido ${formatAmount(row.total_received)} · Em dívida ${formatAmount(row.balance)}`,
      );
      document.text(
        `Prestações liquidadas ${row.settled_installments} · parcialmente pagas ${row.partial_installments} · pendentes ${row.pending_installments}${row.is_migration_backfill ? " · valor legado sem histórico de preço" : ""}`,
      );
      document.moveDown(0.4);
    }
  });
}

async function reportXlsx(report) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ESTAGE";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("Financeiro");
  sheet.columns = [
    { header: "Inscrição", key: "enrollment_id", width: 14 },
    { header: "Formando", key: "student_name", width: 28 },
    { header: "Curso", key: "course_name", width: 28 },
    { header: "Turma", key: "class_name", width: 24 },
    { header: "Estado da inscrição", key: "enrollment_status", width: 20 },
    { header: "Plano legado sem histórico de preço", key: "is_migration_backfill", width: 32 },
    { header: "Prestações", key: "installment_count", width: 12 },
    { header: "Total previsto (Kz)", key: "total_planned", width: 20 },
    { header: "Total recebido (Kz)", key: "total_received", width: 20 },
    { header: "Recebido no período (Kz)", key: "received_in_period", width: 24 },
    { header: "Saldo em dívida (Kz)", key: "balance", width: 20 },
    { header: "Liquidadas", key: "settled_installments", width: 14 },
    { header: "Parcialmente pagas", key: "partial_installments", width: 20 },
    { header: "Pendentes", key: "pending_installments", width: 14 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const row of report.data) {
    sheet.addRow({
      ...row,
      total_planned: Number(row.total_planned),
      total_received: Number(row.total_received),
      received_in_period: Number(row.received_in_period),
      balance: Number(row.balance),
    });
  }
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  for (const column of ["total_planned", "total_received", "received_in_period", "balance"]) {
    const index = sheet.columns.findIndex((entry) => entry.key === column) + 1;
    sheet.getColumn(index).numFmt = '#,##0.00 "Kz"';
  }
  sheet.autoFilter = { from: "A1", to: "M1" };
  const summary = workbook.addWorksheet("Resumo");
  summary.addRows([
    ["Métrica", "Valor (Kz)"],
    ["Inscrições", report.summary.total_enrollments],
    ["Total previsto", Number(report.summary.total_planned)],
    ["Total recebido", Number(report.summary.total_received)],
    ["Saldo em dívida", Number(report.summary.balance)],
    ["Recebido no período", Number(report.summary.received_in_period)],
  ]);
  summary.getRow(1).font = { bold: true };
  summary.getColumn(1).width = 28;
  summary.getColumn(2).width = 22;
  for (const rowIndex of [3, 4, 5, 6]) summary.getCell(rowIndex, 2).numFmt = '#,##0.00 "Kz"';
  return workbook.xlsx.writeBuffer();
}

export function createFinanceRouter(pool) {
  const router = Router();
  const service = createFinanceService(pool);
  const adminOnly = requireRoles(pool, "admin");
  const operatorOnly = requireRoles(pool, "institution_staff");

  router.get("/settings", adminOnly, async (request, response, next) => {
    try {
      response.json(await service.getSettings(request.authUser));
    } catch (error) {
      next(error);
    }
  });
  router.patch(
    "/settings",
    adminOnly,
    validate(settingsSchema),
    async (request, response, next) => {
      try {
        response.json(await service.updateSettings(request.body, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.get("/courses", adminOnly, async (request, response, next) => {
    try {
      response.json(await service.listCourses(request.authUser));
    } catch (error) {
      next(error);
    }
  });
  router.patch(
    "/courses/:id",
    adminOnly,
    validate(params("id"), "params"),
    validate(courseSettingsSchema),
    async (request, response, next) => {
      try {
        response.json(await service.updateCourseSettings(
          request.params.id,
          request.body,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/classes", operatorOnly, async (request, response, next) => {
    try {
      response.json(await service.listClasses(request.authUser));
    } catch (error) {
      next(error);
    }
  });
  router.get("/historical-plans", operatorOnly, async (request, response, next) => {
    try {
      response.json(await service.listHistoricalPlans(request.authUser));
    } catch (error) {
      next(error);
    }
  });
  router.post(
    "/historical-plans/:id/regularization",
    operatorOnly,
    validate(params("id"), "params"),
    validate(historicalRegularizationSchema),
    async (request, response, next) => {
      try {
        response.json(await service.regularizeHistoricalPlan(
          request.params.id,
          request.body,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.patch(
    "/classes/:id/price",
    operatorOnly,
    validate(params("id"), "params"),
    validate(classPriceSchema),
    async (request, response, next) => {
      try {
        response.json(await service.updateClassPrice(
          request.params.id,
          request.body,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/reports.pdf",
    operatorOnly,
    validate(exportQuerySchema, "query"),
    async (request, response, next) => {
      try {
        const report = await service.report(request.validated.query, request.authUser, 10_000);
        const buffer = await reportPdf(report);
        response.type("application/pdf");
        response.setHeader("Content-Disposition", 'attachment; filename="estage-relatorio-financeiro.pdf"');
        response.send(buffer);
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    "/reports.xlsx",
    operatorOnly,
    validate(exportQuerySchema, "query"),
    async (request, response, next) => {
      try {
        const report = await service.report(request.validated.query, request.authUser, 10_000);
        const buffer = await reportXlsx(report);
        response.type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        response.setHeader("Content-Disposition", 'attachment; filename="estage-relatorio-financeiro.xlsx"');
        response.send(Buffer.from(buffer));
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    "/reports",
    operatorOnly,
    validate(reportQuerySchema, "query"),
    async (request, response, next) => {
      try {
        response.json(await service.report(request.validated.query, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    "/enrollments/:id",
    operatorOnly,
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.getEnrollment(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.put(
    "/enrollments/:id/plan",
    operatorOnly,
    validate(params("id"), "params"),
    validate(planSchema),
    async (request, response, next) => {
      try {
        response.json(await service.updatePlan(
          request.params.id,
          {
            installmentCount: request.body.installment_count,
            reason: request.body.reason,
          },
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/enrollments/:id/payments",
    operatorOnly,
    validate(params("id"), "params"),
    validate(paymentSchema),
    async (request, response, next) => {
      try {
        const payment = await service.recordPayment(
          request.params.id,
          request.body,
          request.authUser,
        );
        response.status(payment.idempotent_replay ? 200 : 201).json(payment);
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/payments/:id/reversal",
    operatorOnly,
    validate(params("id"), "params"),
    validate(reversalSchema),
    async (request, response, next) => {
      try {
        response.json(await service.reversePayment(
          request.params.id,
          request.body,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/payments/:id/receipt",
    operatorOnly,
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        const receipt = await service.issueReceipt(request.params.id, request.authUser);
        response.status(receipt.idempotent_replay ? 200 : 201).json(receipt);
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    "/receipts/:id/pdf",
    operatorOnly,
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        const receipt = await service.getReceipt(request.params.id, request.authUser);
        const buffer = await documentBuffer((document) => {
          document.fontSize(18).text("Recibo de pagamento");
          document.moveDown();
          document.fontSize(11).text(`Recibo: ${receipt.receipt_number}`);
          document.text(`Pagamento: ${receipt.payment_id}`);
          document.text(`Inscrição: ${receipt.enrollment_id}`);
          document.text(`Formando: ${receipt.student_name}`);
          document.text(`Curso: ${receipt.course_name}`);
          document.text(`Turma: ${receipt.class_name}`);
          document.text(`Valor recebido: ${formatAmount(receipt.amount)}`);
          document.text(`Data do pagamento: ${receipt.paid_at}`);
          document.text(`Registado por: ${receipt.responsible_name}`);
          document.text(`Emitido em: ${receipt.issued_at}`);
        });
        response.type("application/pdf");
        response.setHeader(
          "Content-Disposition",
          `attachment; filename="${receipt.receipt_number}.pdf"`,
        );
        response.send(buffer);
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    "/receipts/:id",
    operatorOnly,
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.getReceipt(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );

  router.use((error, _request, _response, next) => {
    next(mapDatabaseError(error));
  });
  return router;
}
