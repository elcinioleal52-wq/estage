import { Router } from "express";
import { createResourceController } from "../controllers/resource.controller.js";
import { requireRoles } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import { createResourceService } from "../services/resource.service.js";

export function createResourceModule(pool, definition) {
  const service = createResourceService(pool, definition);
  const controller = createResourceController(service, definition);
  const router = Router();
  const paramsSchema = definition.paramsSchema;

  router.use(requireRoles("admin"));
  router.get("/", validate(definition.querySchema, "query"), controller.list);
  router.post("/", validate(definition.createSchema), controller.create);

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
