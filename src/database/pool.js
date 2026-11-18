import mysql from "mysql2/promise";
import { config } from "../config/env.js";

export function createDatabasePool(database = config.database) {
  const { host, name, user, password, port, connectionLimit } = database;
  const missingSettings = [
    ["DB_HOST", host],
    ["DB_NAME", name],
    ["DB_USER", user],
    ["DB_PASSWORD", password],
  ]
    .filter(([, value]) => value === undefined || value === "")
    .map(([setting]) => setting);

  if (missingSettings.length > 0) {
    throw new Error(
      `Missing required database configuration: ${missingSettings.join(", ")}.`,
    );
  }

  return mysql.createPool({
    host,
    port,
    database: name,
    user,
    password,
    connectionLimit,
    waitForConnections: true,
    queueLimit: 0,
    charset: "utf8mb4",
    supportBigNumbers: true,
    bigNumberStrings: true,
    dateStrings: true,
  });
}
