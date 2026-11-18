import { fileURLToPath } from "node:url";
import { runSqlDirectory } from "./sql-runner.js";

try {
  await runSqlDirectory(
    fileURLToPath(new URL("../../database/migrations", import.meta.url)),
    "schema_migrations",
  );
} catch (error) {
  console.error(
    `Database migrations failed${error.sqlFile ? ` in ${error.sqlFile}` : ""}${error.code ? ` (${error.code})` : error.message ? `: ${error.message}` : ""}.`,
  );
  process.exitCode = 1;
}
