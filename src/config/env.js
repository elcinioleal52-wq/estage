const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const databasePort = Number.parseInt(process.env.DB_PORT ?? "3306", 10);
const databaseConnectionLimit = Number.parseInt(
  process.env.DB_CONNECTION_LIMIT ?? "10",
  10,
);

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

if (
  !Number.isInteger(databasePort) ||
  databasePort < 1 ||
  databasePort > 65535
) {
  throw new Error("DB_PORT must be an integer between 1 and 65535.");
}

if (!Number.isInteger(databaseConnectionLimit) || databaseConnectionLimit < 1) {
  throw new Error("DB_CONNECTION_LIMIT must be a positive integer.");
}

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? "development",
  port,
  session: Object.freeze({
    secret: process.env.SESSION_SECRET,
    secureCookie: process.env.SESSION_SECURE_COOKIE === "true",
  }),
  database: Object.freeze({
    host: process.env.DB_HOST,
    port: databasePort,
    name: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionLimit: databaseConnectionLimit,
  }),
});
