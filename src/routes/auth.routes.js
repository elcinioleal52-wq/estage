import { Router } from "express";
import { createAuthController } from "../controllers/auth.controller.js";
import { issueCsrfToken } from "../middlewares/csrf.js";
import { createLoginRateLimiter } from "../middlewares/login-rate-limit.js";
import { requireAuth } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import { loginSchema } from "../validators/auth.validator.js";

export function createAuthRouter(pool, cookieName, secureCookie) {
  const router = Router();
  const controller = createAuthController(pool, cookieName, secureCookie);
  const loginRateLimit = createLoginRateLimiter();

  router.get("/csrf", issueCsrfToken);
  router.post("/login", loginRateLimit, validate(loginSchema), controller.login);
  router.post("/logout", requireAuth(pool), controller.logout);
  router.get("/me", requireAuth(pool), controller.me);

  return router;
}
