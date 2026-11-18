import { fileURLToPath } from "node:url";
import { runSqlDirectory } from "./sql-runner.js";

try {
  await runSqlDirectory(
    fileURLToPath(new URL("../../database/seeds", import.meta.url)),
    "demo_seeds",
  );
} catch (error) {
  console.error(
    `Database seeds failed${error.sqlFile ? ` in ${error.sqlFile}` : ""}${error.code ? ` (${error.code})` : error.message ? `: ${error.message}` : ""}.`,
  );
  process.exitCode = 1;
}
