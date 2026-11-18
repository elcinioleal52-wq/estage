import { createApp } from "./app.js";
import { config } from "./config/env.js";
import { createDatabasePool } from "./database/pool.js";
import { MySqlSessionStore } from "./database/mysql-session-store.js";

const pool = createDatabasePool();
const sessionStore = new MySqlSessionStore(pool);
const app = createApp({
  pool,
  sessionStore,
  sessionSecret: config.session.secret,
});
const sessionCleanup = setInterval(() => {
  sessionStore.cleanupExpired().catch(() => {
    console.error("Expired session cleanup failed.");
  });
}, 15 * 60 * 1000);
sessionCleanup.unref();
const server = app.listen(config.port, () => {
  console.info(`API listening on port ${config.port}.`);
});

function shutdown(signal) {
  console.info(`${signal} received; shutting down HTTP server.`);
  clearInterval(sessionCleanup);
  server.close((error) => {
    if (error) {
      console.error("HTTP server shutdown failed.");
      process.exitCode = 1;
    }
    pool.end().catch(() => {
      console.error("Database connection pool shutdown failed.");
      process.exitCode = 1;
    });
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
