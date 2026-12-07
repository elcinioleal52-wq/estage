import express from "express";
import session from "express-session";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { config } from "./config/env.js";
import { csrfProtection } from "./middlewares/csrf.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createDashboardRouter } from "./routes/dashboard.routes.js";
import { createUserRouter } from "./routes/user.routes.js";
import { createCourseCurriculumRouter } from "./routes/course-curriculum.routes.js";
import { createAcademicRouter } from "./routes/academic.routes.js";
import { createFinanceRouter } from "./routes/finance.routes.js";
import healthRouter from "./routes/health.routes.js";
import { createResourceModule } from "./routes/resource.routes.js";
import { resourceModules } from "./modules/index.js";
import { errorHandler } from "./middlewares/error-handler.js";
import { notFound } from "./middlewares/not-found.js";

const publicDirectory = fileURLToPath(
  new URL("../public", import.meta.url),
);

export function createApp({
  pool,
  sessionStore,
  sessionSecret,
  nodeEnv = config.nodeEnv,
  secureCookie = config.session.secureCookie,
  trustedProxyHops = config.trustedProxyHops,
  loginLockOptions = {},
}) {
  if (!sessionStore) {
    throw new Error("A persistent session store is required.");
  }
  if (typeof sessionSecret !== "string" || Buffer.byteLength(sessionSecret) < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 bytes.");
  }
  if (nodeEnv === "production" && !secureCookie) {
    throw new Error("SESSION_SECURE_COOKIE must be true in production.");
  }
  if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 0 || trustedProxyHops > 10) {
    throw new Error("TRUST_PROXY_HOPS must be an integer between 0 and 10.");
  }

  const app = express();
  const cookieName = "scf.sid";
  const cookieSecure = secureCookie || nodeEnv === "production";

  app.disable("x-powered-by");
  app.set("trust proxy", trustedProxyHops);
  app.use((request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; connect-src 'self'",
    );
    if (request.secure) {
      response.setHeader(
        "Strict-Transport-Security",
        "max-age=15552000",
      );
    }
    next();
  });
  app.use((request, response, next) => {
    request.id = randomUUID();
    response.setHeader("x-request-id", request.id);
    next();
  });
  app.use(express.json({ limit: "1mb", strict: true }));
  app.use(
    session({
      name: cookieName,
      secret: sessionSecret,
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: "lax",
        secure: cookieSecure,
        maxAge: 8 * 60 * 60 * 1000,
        path: "/",
      },
    }),
  );
  app.use(csrfProtection);

  app.use("/api/health", healthRouter);
  app.use(
    "/api/auth",
    createAuthRouter(pool, cookieName, cookieSecure, {
      identitySecret: sessionSecret,
      limit: loginLockOptions.limit ?? config.auth.loginFailureLimit,
      lockoutMs: loginLockOptions.lockoutMs ?? config.auth.loginLockoutMs,
      sourceLimit: loginLockOptions.sourceLimit ?? 10,
      sourceWindowMs: loginLockOptions.sourceWindowMs ?? 15 * 60 * 1000,
      now: loginLockOptions.now,
    }),
  );
  app.use("/api/dashboard", createDashboardRouter(pool));
  app.use("/api/users", createUserRouter(pool));
  app.use("/api/courses", createCourseCurriculumRouter(pool));
  app.use("/api/academic", createAcademicRouter(pool));
  app.use("/api/finance", createFinanceRouter(pool));
  for (const module of resourceModules) {
    const resourceModule = createResourceModule(pool, module.definition);
    app.use(`/api/${module.path}`, resourceModule.router);
  }
  app.use(express.static(publicDirectory, { index: "index.html" }));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
