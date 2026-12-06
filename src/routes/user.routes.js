import { Router } from "express";
import { z } from "zod";
import { requireRoles } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import {
  createUserSchema,
  updateUserSchema,
  userParamsSchema,
} from "../validators/auth.validator.js";
import { createUserManagementController } from "../controllers/user-management.controller.js";
import { createUserManagementService } from "../services/user-management.service.js";

const userQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
  search: z.string().trim().min(1).max(100).optional(),
  role: z.enum(["admin", "institution_staff", "trainer", "student"]).optional(),
  is_active: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
}).strict();

export function createUserRouter(pool) {
  const router = Router();
  const service = createUserManagementService(pool);
  const controller = createUserManagementController(service);

  router.use(requireRoles(pool, "admin"));
  router.get("/", validate(userQuerySchema, "query"), controller.list);
  router.post("/", validate(createUserSchema), controller.create);
  router.get("/:id", validate(userParamsSchema, "params"), controller.get);
  router.patch(
    "/:id",
    validate(userParamsSchema, "params"),
    validate(updateUserSchema),
    controller.update,
  );
  return router;
}
