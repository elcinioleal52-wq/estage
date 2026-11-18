import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabasePool } from "./pool.js";
import {
  listSqlFiles,
  parseSqlStatements,
  readSqlFile,
} from "./sql-files.js";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const migrationsDirectory = path.resolve(moduleDirectory, "../../database/migrations");
const allowedHistoryTables = new Set(["schema_migrations", "demo_seeds"]);

function assertSupportedServerVersion(version) {
  const isMariaDb = /mariadb/i.test(version);
  const matches = [...version.matchAll(/(\d+)\.(\d+)\.(\d+)/g)];
  const match = isMariaDb ? matches.at(-1) : matches[0];
  if (!match) {
    throw new Error("Could not determine the MySQL/MariaDB server version.");
  }

  const [, majorText, minorText, patchText] = match;
  const major = Number(majorText);
  const minor = Number(minorText);
  const patch = Number(patchText);
  const supported = isMariaDb
    ? major > 10 || (major === 10 && minor >= 6)
    : major > 8 ||
      (major === 8 &&
        (minor > 0 || (minor === 0 && patch >= 16)));

  if (!supported) {
    throw new Error(
      "Database migrations require MySQL 8.0.16+ or MariaDB 10.6+.",
    );
  }
}

function checksum(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

function historyTableSql(tableName) {
  if (!allowedHistoryTables.has(tableName)) {
    throw new Error("Unsupported SQL history table.");
  }

  return `CREATE TABLE IF NOT EXISTS \`${tableName}\` (
    filename VARCHAR(255) NOT NULL,
    checksum CHAR(64) NOT NULL,
    applied_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (filename)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;
}

async function loadHistory(connection, tableName) {
  const [rows] = await connection.execute(
    `SELECT filename, checksum FROM \`${tableName}\``,
  );
  return new Map(rows.map((row) => [row.filename, row.checksum]));
}

async function assertAppliedMigrationsCurrent(connection) {
  const migrationFiles = await listSqlFiles(migrationsDirectory);
  const history = await loadHistory(connection, "schema_migrations");

  for (const filename of migrationFiles) {
    const contents = await readSqlFile(migrationsDirectory, filename);
    if (history.get(filename) !== checksum(contents)) {
      throw new Error(
        `Migration ${filename} is not applied or its checksum has changed. Run migrations first.`,
      );
    }
  }
}

export async function runSqlDirectory(directory, historyTable) {
  if (!allowedHistoryTables.has(historyTable)) {
    throw new Error("Unsupported SQL history table.");
  }

  const pool = createDatabasePool();
  let connection;
  let lockAcquired = false;
  let lockName;

  try {
    connection = await pool.getConnection();
    const [versionRows] = await connection.execute("SELECT VERSION() AS version");
    assertSupportedServerVersion(versionRows[0].version);

    const lockHash = checksum(process.env.DB_NAME).slice(0, 32);
    lockName = `scf:${lockHash}`;
    const [lockRows] = await connection.execute("SELECT GET_LOCK(?, 30) AS acquired", [
      lockName,
    ]);
    lockAcquired = lockRows[0].acquired === 1;
    if (!lockAcquired) {
      throw new Error("Could not acquire the database operation lock.");
    }

    await connection.query(historyTableSql(historyTable));
    if (historyTable === "demo_seeds") {
      await assertAppliedMigrationsCurrent(connection);
    }

    const filenames = await listSqlFiles(directory);
    const history = await loadHistory(connection, historyTable);

    for (const recordedFilename of history.keys()) {
      if (!filenames.includes(recordedFilename)) {
        throw new Error(
          `Recorded SQL file ${recordedFilename} is missing; refusing to continue.`,
        );
      }
    }

    for (const filename of filenames) {
      const contents = await readSqlFile(directory, filename);
      const fileChecksum = checksum(contents);
      const appliedChecksum = history.get(filename);

      if (appliedChecksum !== undefined) {
        if (appliedChecksum !== fileChecksum) {
          throw new Error(
            `${filename} was already applied with a different checksum; refusing to continue.`,
          );
        }
        continue;
      }

      const statements = parseSqlStatements(contents);
      if (statements.length === 0) {
        throw new Error(`${filename} does not contain any SQL statements.`);
      }

      if (historyTable === "demo_seeds") {
        await connection.beginTransaction();
      }

      try {
        for (const statement of statements) {
          await connection.query(statement);
        }

        await connection.execute(
          `INSERT INTO \`${historyTable}\` (filename, checksum) VALUES (?, ?)`,
          [filename, fileChecksum],
        );

        if (historyTable === "demo_seeds") {
          await connection.commit();
        }
        console.info(`Applied ${filename}.`);
      } catch (error) {
        if (historyTable === "demo_seeds") {
          await connection.rollback();
        }
        error.sqlFile = filename;
        throw error;
      }
    }
  } finally {
    try {
      if (connection && lockAcquired) {
        await connection.execute("SELECT RELEASE_LOCK(?)", [lockName]);
      }
    } finally {
      connection?.release();
      await pool.end();
    }
  }
}

export { assertSupportedServerVersion, migrationsDirectory };
