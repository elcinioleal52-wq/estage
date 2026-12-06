import { Router } from "express";
import { createDashboardController } from "../controllers/dashboard.controller.js";
import { requireRoles } from "../middlewares/require-auth.js";

export function createDashboardRouter(pool) {
  const router = Router();
  const controller = createDashboardController(pool);
  router.use(requireRoles(pool, "admin", "institution_staff", "trainer"));
  router.get("/summary", controller.summary);
  router.get("/classes", controller.classDistribution);
  return router;
}
