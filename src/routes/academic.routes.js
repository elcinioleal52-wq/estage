import { Router } from "express";
import { z } from "zod";
import { requireRoles } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import { createAcademicService } from "../services/academic.service.js";
import { createWaitlistService } from "../services/waitlist.service.js";
import { createScheduleService } from "../services/schedule.service.js";
import { mapDatabaseError } from "../utils/api-error.js";

const idSchema = z.string().regex(/^[1-9]\d{0,19}$/);
const params = (name) => z.object({ [name]: idSchema }).strict();
const dateSchema = z.iso.date();
const settingsSchema = z.object({
  passingScore: z.coerce.number().finite().min(0).max(99999.99),
  maximumScore: z.coerce.number().finite().gt(0).max(99999.99),
}).strict();
const assessmentTypeSchema = z.object({
  name: z.string().trim().min(1).max(100),
}).strict();
const assessmentTypeUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  is_active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const attendanceSheetSchema = z.object({
  entries: z.array(z.object({
    enrollment_id: idSchema,
    status: z.enum(["present", "absent", "late", "excused", "justified"]),
    expected_updated_at: z.string()
      .regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,6})?$/)
      .nullable(),
  }).strict()).max(1000),
  reason: z.string().trim().min(1).max(1000).optional(),
}).strict().superRefine(({ entries }, context) => {
  const ids = entries.map((entry) => entry.enrollment_id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: "custom", path: ["entries"], message: "Duplicate enrollment in attendance sheet." });
  }
});
const gradebookSchema = z.object({
  entries: z.array(z.object({
    enrollment_id: idSchema,
    score: z.number().finite().min(0).max(99999.99),
  }).strict()).max(1000),
}).strict().superRefine(({ entries }, context) => {
  const ids = entries.map((entry) => entry.enrollment_id);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: "custom", path: ["entries"], message: "Duplicate enrollment in gradebook." });
  }
});
const correctionRequestSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
}).strict();
const correctionResolveSchema = z.discriminatedUnion("approved", [
  z.object({ approved: z.literal(true), new_score: z.coerce.number().finite().min(0).max(99999.99) }).strict(),
  z.object({ approved: z.literal(false) }).strict(),
]);
const attendanceSummaryQuery = z.object({
  enrollment_id: idSchema,
  class_id: idSchema,
  from: dateSchema.optional(),
  to: dateSchema.optional(),
}).strict().refine(({ from, to }) => !from || !to || from <= to, {
  message: "The start date must not be after the end date.",
});
const waitlistStudentSchema = z.object({
  student_id: idSchema,
}).strict();
const waitlistDecisionSchema = z.object({
  reason: z.string().trim().min(5).max(1000).optional(),
}).strict();
const waitlistRejectSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
}).strict();
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const scheduleFields = {
  class_id: idSchema,
  module_id: idSchema,
  session_type: z.enum(["theory", "practice"]),
  trainer_id: idSchema,
  room_id: idSchema,
  days: z.array(z.number().int().min(1).max(7)).min(1).max(7)
    .refine((days) => new Set(days).size === days.length, "Dias repetidos."),
  starts_at: timeSchema,
  ends_at: timeSchema,
};
const scheduleSchema = z.object(scheduleFields).strict();
const scheduleUpdateSchema = z.object({
  ...Object.fromEntries(Object.entries(scheduleFields).map(([key, value]) => [key, value.optional()])),
  is_active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const roomSchema = z.object({ name: z.string().trim().min(1).max(200) }).strict();
const roomUpdateSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  is_active: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const roomQuerySchema = z.object({
  include_inactive: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
}).strict();
const generationSchema = z.object({ from: dateSchema, to: dateSchema })
  .strict().refine(({ from, to }) => from <= to, { message: "A data inicial deve anteceder ou coincidir com a data final." });

export function createAcademicRouter(pool) {
  const router = Router();
  const service = createAcademicService(pool);
  const waitlist = createWaitlistService(pool);
  const schedules = createScheduleService(pool);
  router.use(requireRoles(pool, "admin", "institution_staff", "trainer"));

  router.get("/rooms", requireRoles(pool, "admin", "institution_staff"), validate(roomQuerySchema, "query"), async (request, response, next) => {
    try { response.json(await schedules.rooms(request.authUser, { includeInactive: request.validated.query.include_inactive })); } catch (error) { next(error); }
  });
  router.post("/rooms", requireRoles(pool, "institution_staff"), validate(roomSchema), async (request, response, next) => {
    try { response.status(201).json(await schedules.createRoom(request.body, request.authUser)); } catch (error) { next(error); }
  });
  router.patch("/rooms/:id", requireRoles(pool, "institution_staff"), validate(params("id"), "params"), validate(roomUpdateSchema), async (request, response, next) => {
    try { response.json(await schedules.updateRoom(request.params.id, request.body, request.authUser)); } catch (error) { next(error); }
  });
  router.get("/schedules", requireRoles(pool, "admin", "institution_staff"), async (request, response, next) => {
    try { response.json(await schedules.list(request.authUser)); } catch (error) { next(error); }
  });
  router.post("/schedules", requireRoles(pool, "institution_staff"), validate(scheduleSchema), async (request, response, next) => {
    try { response.status(201).json(await schedules.create(request.body, request.authUser)); } catch (error) { next(error); }
  });
  router.patch("/schedules/:id", requireRoles(pool, "institution_staff"), validate(params("id"), "params"), validate(scheduleUpdateSchema), async (request, response, next) => {
    try { response.json(await schedules.update(request.params.id, request.body, request.authUser)); } catch (error) { next(error); }
  });
  router.post("/schedules/:id/generate", requireRoles(pool, "institution_staff"), validate(params("id"), "params"), validate(generationSchema), async (request, response, next) => {
    try { response.json(await schedules.generate(request.params.id, request.body, request.authUser)); } catch (error) { next(error); }
  });

  router.get(
    "/attendance-summary",
    validate(attendanceSummaryQuery, "query"),
    async (request, response, next) => {
      try {
        const query = request.validated.query;
        const result = await service.attendanceSummary({
          enrollmentId: query.enrollment_id,
          classId: query.class_id,
          from: query.from,
          to: query.to,
        }, request.authUser);
        response.json(result);
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/notifications", async (request, response, next) => {
    try {
      response.json(await service.notifications(request.authUser.id));
    } catch (error) {
      next(error);
    }
  });
  router.patch(
    "/notifications/:id/read",
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        await service.markNotificationRead(request.params.id, request.authUser.id);
        response.status(204).end();
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/classes/:classId/waitlist",
    requireRoles(pool, "institution_staff"),
    validate(params("classId"), "params"),
    async (request, response, next) => {
      try {
        response.json(await waitlist.list(request.params.classId, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/classes/:classId/waitlist",
    requireRoles(pool, "institution_staff"),
    validate(params("classId"), "params"),
    validate(waitlistStudentSchema),
    async (request, response, next) => {
      try {
        response.status(201).json(await waitlist.enter(
          request.params.classId,
          request.body.student_id,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/waitlist/:id/accept",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    validate(waitlistDecisionSchema),
    async (request, response, next) => {
      try {
        response.json(await waitlist.accept(
          request.params.id,
          request.body.reason,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/waitlist/:id/reject",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    validate(waitlistRejectSchema),
    async (request, response, next) => {
      try {
        response.json(await waitlist.reject(
          request.params.id,
          request.body.reason,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/waitlist/:id/withdraw",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    validate(waitlistDecisionSchema),
    async (request, response, next) => {
      try {
        response.json(await waitlist.withdraw(
          request.params.id,
          request.body.reason,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );

  router.post(
    "/enrollments/:id/confirm",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.confirmEnrollment(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get("/settings", async (_request, response, next) => {
    try {
      response.json(await service.getSettings());
    } catch (error) {
      next(error);
    }
  });
  router.patch(
    "/settings",
    requireRoles(pool, "admin"),
    validate(settingsSchema),
    async (request, response, next) => {
      try {
        const result = await service.updateSettings({
          passingScore: request.body.passingScore,
          maximumScore: request.body.maximumScore,
        });
        response.json(result);
      } catch (error) {
        next(error);
      }
    },
  );
  router.get("/assessment-types", async (request, response, next) => {
    try {
      const includeInactive = request.authUser.role === "admin";
      response.json({ data: await service.listAssessmentTypes(includeInactive) });
    } catch (error) {
      next(error);
    }
  });
  router.post(
    "/assessment-types",
    requireRoles(pool, "admin"),
    validate(assessmentTypeSchema),
    async (request, response, next) => {
      try {
        response.status(201).json(await service.createAssessmentType(request.body));
      } catch (error) {
        next(error);
      }
    },
  );
  router.patch(
    "/assessment-types/:id",
    requireRoles(pool, "admin"),
    validate(params("id"), "params"),
    validate(assessmentTypeUpdateSchema),
    async (request, response, next) => {
      try {
        response.json(await service.updateAssessmentType(request.params.id, {
          name: request.body.name,
          isActive: request.body.is_active,
        }));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/sessions/:id/attendance",
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.getAttendanceSheet(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.put(
    "/sessions/:id/attendance",
    requireRoles(pool, "trainer", "institution_staff"),
    validate(params("id"), "params"),
    validate(attendanceSheetSchema),
    async (request, response, next) => {
      try {
        response.json(await service.saveAttendanceSheet(
          request.params.id,
          request.body.entries,
          request.body.reason,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.patch(
    "/sessions/:id/close",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.closeSession(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/assessments/:id/gradebook",
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.getGradebook(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.get(
    "/classes/:classId/modules",
    validate(params("classId"), "params"),
    async (request, response, next) => {
      try {
        response.json({ data: await service.classModules(request.params.classId, request.authUser) });
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/assessments/:id/submit",
    requireRoles(pool, "trainer"),
    validate(params("id"), "params"),
    validate(gradebookSchema),
    async (request, response, next) => {
      try {
        response.json(await service.submitGradebook(
          request.params.id,
          request.body.entries,
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/assessments/:id/publish",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.publishGradebook(request.params.id, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/results/:id/correction-request",
    requireRoles(pool, "trainer"),
    validate(params("id"), "params"),
    validate(correctionRequestSchema),
    async (request, response, next) => {
      try {
        response.status(201).json(await service.requestCorrection(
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
    "/corrections",
    requireRoles(pool, "admin", "institution_staff"),
    async (_request, response, next) => {
      try {
        response.json({ data: await service.pendingCorrections() });
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/corrections/:id/resolve",
    requireRoles(pool, "institution_staff"),
    validate(params("id"), "params"),
    validate(correctionResolveSchema),
    async (request, response, next) => {
      try {
        response.json(await service.resolveCorrection(
          request.params.id,
          {
            approved: request.body.approved,
            newScore: request.body.new_score,
          },
          request.authUser,
        ));
      } catch (error) {
        next(error);
      }
    },
  );

  router.get(
    "/conclusion/:enrollmentId",
    validate(params("enrollmentId"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.getConclusion(request.params.enrollmentId, request.authUser));
      } catch (error) {
        next(error);
      }
    },
  );
  router.post(
    "/conclusion/:enrollmentId",
    requireRoles(pool, "institution_staff"),
    validate(params("enrollmentId"), "params"),
    async (request, response, next) => {
      try {
        response.json(await service.conclude(request.params.enrollmentId, request.authUser));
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
