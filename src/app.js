import express from "express";
import session from "express-session";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { config } from "./config/env.js";
import { csrfProtection } from "./middlewares/csrf.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createDashboardRouter } from "./routes/dashboard.routes.js";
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

  const app = express();
  const cookieName = "scf.sid";
  const cookieSecure = secureCookie || nodeEnv === "production";

  app.disable("x-powered-by");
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
    createAuthRouter(pool, cookieName, cookieSecure),
  );
  app.use("/api/dashboard", createDashboardRouter(pool));
  for (const module of resourceModules) {
    const resourceModule = createResourceModule(pool, module.definition);
    app.use(`/api/${module.path}`, resourceModule.router);
  }
  app.use(express.static(publicDirectory, { index: "index.html" }));
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
