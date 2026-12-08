import { Router } from "express";
import { z } from "zod";
import { createResourceController } from "../controllers/resource.controller.js";
import { requireRoles } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import { createResourceService } from "../services/resource.service.js";
import { ApiError } from "../utils/api-error.js";

export function pedagogicalPolicy(table) {
  return (request, _response, next) => {
    const role = request.authUser.role;
    const method = request.method;
    const adminOrStaff = role === "admin" || role === "institution_staff";

    if (table === "attendance" && method !== "GET") {
      next(new ApiError(403, "FORBIDDEN", "Attendance can only be recorded or corrected through its session sheet."));
      return;
    }

    if (table === "results") {
      if (adminOrStaff && method !== "GET") {
        next(new ApiError(403, "FORBIDDEN", "Pedagogical records are read-only for administrators and institution staff."));
        return;
      }
      if (role === "trainer" && method === "DELETE") {
        next(new ApiError(403, "FORBIDDEN", "Trainers cannot delete pedagogical records."));
        return;
      }
    }

    if (table === "lessons" && role === "trainer" && method !== "GET") {
      next(new ApiError(403, "FORBIDDEN", "Trainers can only consult lessons."));
      return;
    }

    if (
      role === "trainer" &&
      method !== "GET" &&
      !["attendance", "assessments", "results"].includes(table)
    ) {
      next(new ApiError(403, "FORBIDDEN", "Trainers cannot modify this resource."));
      return;
    }

    if (
      role === "trainer" &&
      !["classes", "lessons", "students", "enrollments", "trainer_assignments", "trainers", "attendance", "assessments", "results"].includes(table)
    ) {
      next(new ApiError(403, "FORBIDDEN", "Trainers cannot manage this resource."));
      return;
    }

    if (role === "trainer" && table === "assessments" && method !== "GET") {
      next(new ApiError(403, "FORBIDDEN", "Only the institution operator can manage assessment definitions."));
      return;
    }

    if (role === "institution_staff" && table === "users") {
      next(new ApiError(403, "FORBIDDEN", "Institution staff cannot manage accounts."));
      return;
    }
    if (
      role === "admin" &&
      method !== "GET" &&
      [
        "courses",
        "classes",
        "trainers",
        "students",
        "enrollments",
        "trainer_assignments",
        "lessons",
        "attendance",
        "assessments",
        "results",
      ].includes(table)
    ) {
      next(new ApiError(403, "FORBIDDEN", "Academic operations reserved for the institution operator."));
      return;
    }
    next();
  };
}

export function createResourceModule(pool, definition) {
  const service = createResourceService(pool, definition);
  const controller = createResourceController(service, definition);
  const router = Router();
  const paramsSchema = definition.paramsSchema;

  router.use(requireRoles(pool, "admin", "institution_staff", "trainer"));
  router.use(pedagogicalPolicy(definition.table));
  router.get("/", validate(definition.querySchema, "query"), controller.list);
  router.post("/", validate(definition.createSchema), controller.create);

  if (definition.table === "trainer_assignments") {
    const transferBodySchema = z.object({
      new_trainer_id: z.string().regex(/^[1-9]\d{0,19}$/),
    }).strict();
    const operatorOnly = requireRoles(pool, "admin", "institution_staff");
    router.get(
      "/:class_id/:trainer_id/transfer-options",
      operatorOnly,
      validate(paramsSchema, "params"),
      controller.trainerAssignmentTransferOptions,
    );
    router.post(
      "/:class_id/:trainer_id/transfer",
      operatorOnly,
      validate(paramsSchema, "params"),
      validate(transferBodySchema),
      controller.transferAndDeleteTrainerAssignment,
    );
  }

  if (definition.keyFields.length === 1) {
    router.get(
      "/:id",
      validate(definition.paramsSchema, "params"),
      controller.get,
    );
    router.patch(
      "/:id",
      validate(definition.paramsSchema, "params"),
      validate(definition.updateSchema),
      controller.update,
    );
    router.delete(
      "/:id",
      validate(definition.paramsSchema, "params"),
      controller.delete,
    );
  } else {
    const path = definition.keyFields.map((field) => `/:${field}`).join("");
    router.get(path, validate(paramsSchema, "params"), controller.get);
    router.patch(
      path,
      validate(paramsSchema, "params"),
      validate(definition.updateSchema),
      controller.update,
    );
    router.delete(path, validate(paramsSchema, "params"), controller.delete);
  }

  return {
    definition,
    repository: service.repository,
    service,
    controller,
    router,
  };
}
