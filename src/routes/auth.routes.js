import { Router } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { issueCsrfToken } from "../middlewares/csrf.js";
import { requireAuth } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import { loginSchema } from "../validators/auth.validator.js";

export function createAuthRouter(pool, cookieName, secureCookie) {
  const router = Router();
  const controller = createAuthController(pool, cookieName, secureCookie);

  router.get("/csrf", issueCsrfToken);
  router.post("/login", validate(loginSchema), controller.login);
  router.post("/logout", requireAuth, controller.logout);
  router.get("/me", requireAuth, controller.me);

  return router;
}
