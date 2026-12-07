const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const databasePort = Number.parseInt(process.env.DB_PORT ?? "3306", 10);
const databaseConnectionLimit = Number.parseInt(
  process.env.DB_CONNECTION_LIMIT ?? "10",
  10,
);
const trustedProxyHopsValue = process.env.TRUST_PROXY_HOPS ?? "0";
const trustedProxyHops = /^\d+$/.test(trustedProxyHopsValue)
  ? Number(trustedProxyHopsValue)
  : Number.NaN;
const loginFailureLimitValue = process.env.LOGIN_FAILURE_LIMIT ?? "5";
const loginLockoutMsValue = process.env.LOGIN_LOCKOUT_MS ?? "900000";
const loginFailureLimit = /^\d+$/.test(loginFailureLimitValue)
  ? Number(loginFailureLimitValue)
  : Number.NaN;
const loginLockoutMs = /^\d+$/.test(loginLockoutMsValue)
  ? Number(loginLockoutMsValue)
  : Number.NaN;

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

if (!Number.isInteger(trustedProxyHops) || trustedProxyHops < 0 || trustedProxyHops > 10) {
  throw new Error("TRUST_PROXY_HOPS must be an integer between 0 and 10.");
}

if (!Number.isInteger(loginFailureLimit) || loginFailureLimit < 1 || loginFailureLimit > 65_535) {
  throw new Error("LOGIN_FAILURE_LIMIT must be an integer between 1 and 65535.");
}

if (!Number.isSafeInteger(loginLockoutMs) || loginLockoutMs < 1 || loginLockoutMs > 31_536_000_000) {
  throw new Error("LOGIN_LOCKOUT_MS must be an integer between 1 and 31536000000.");
}

export const config = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? "development",
  port,
  trustedProxyHops,
  auth: Object.freeze({ loginFailureLimit, loginLockoutMs }),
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
