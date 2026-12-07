import { createHmac } from "node:crypto";

function safeNumber(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : 0;
}

export function createLoginLockService(
  pool,
  {
    identitySecret,
    limit = 5,
    lockoutMs = 15 * 60 * 1000,
    sourceLimit = 10,
    sourceWindowMs = 15 * 60 * 1000,
    now = Date.now,
  } = {},
) {
  function digest(value) {
    if (typeof identitySecret !== "string" || Buffer.byteLength(identitySecret) < 32) {
      throw new Error("A stable secret of at least 32 bytes is required for login lock keys.");
    }
    return createHmac("sha256", identitySecret).update(value).digest();
  }

  function bucketHashes(email, sourceIp) {
    const identity = String(email).trim().toLowerCase();
    const source = String(sourceIp || "unknown");
    return [digest(`login-identity\0${identity}`), digest(`login-source\0${source}`)];
  }

  function sourceBucketHashes(sourceIp) {
    const source = String(sourceIp || "unknown");
    return [digest("login-source-budget"), digest(`login-source\0${source}`)];
  }

  function makeStatus(lockedUntilMs, currentTime = now(), durationMs = lockoutMs) {
    const locked = lockedUntilMs !== null && lockedUntilMs > currentTime;
    return {
      locked,
      remaining_ms: locked ? lockedUntilMs - currentTime : 0,
      unlock_at: locked ? new Date(lockedUntilMs).toISOString() : null,
      duration_ms: durationMs,
    };
  }

  async function transaction(operation) {
    for (let attempt = 0; ; attempt += 1) {
      const connection = await pool.getConnection();
      let release = true;
      let started = false;
      try {
        await connection.beginTransaction();
        started = true;
        const result = await operation(connection);
        await connection.commit();
        started = false;
        return result;
      } catch (error) {
        let rollbackSucceeded = true;
        if (started) {
          try {
            await connection.rollback();
          } catch (rollbackError) {
            rollbackSucceeded = false;
            release = false;
            connection.destroy();
            error.rollbackError = rollbackError;
          }
        }
        const retryable = ["ER_LOCK_DEADLOCK", "ER_LOCK_WAIT_TIMEOUT"].includes(error.code);
        if (!rollbackSucceeded || !retryable || attempt >= 2) throw error;
      } finally {
        if (release) connection.release();
      }
    }
  }

  async function ensureBucket(bucketType, hashes, currentTime) {
    await pool.execute(
      `INSERT IGNORE INTO login_attempt_buckets
       (bucket_type, identity_hash, source_hash, attempt_count, window_started_at_ms)
       VALUES (?, ?, ?, 0, ?)`,
      [bucketType, ...hashes, currentTime],
    );
  }

  async function lockBucket(connection, bucketType, hashes) {
    const [rows] = await connection.execute(
      `SELECT attempt_count, window_started_at_ms, locked_until_ms
       FROM login_attempt_buckets
       WHERE bucket_type = ? AND identity_hash = ? AND source_hash = ?
       FOR UPDATE`,
      [bucketType, ...hashes],
    );
    return rows[0];
  }

  return {
    async status(email, sourceIp) {
      const accountHashes = bucketHashes(email, sourceIp);
      const sourceHashes = sourceBucketHashes(sourceIp);
      const [rows] = await pool.execute(
        `SELECT bucket_type, locked_until_ms
         FROM login_attempt_buckets
         WHERE (bucket_type = 'account_source' AND identity_hash = ? AND source_hash = ?)
            OR (bucket_type = 'source' AND identity_hash = ? AND source_hash = ?)`,
        [...accountHashes, ...sourceHashes],
      );
      const currentTime = now();
      let activeStatus = makeStatus(null, currentTime);
      for (const row of rows) {
        const lockedUntil = row.locked_until_ms == null
          ? null
          : safeNumber(row.locked_until_ms);
        const candidate = makeStatus(
          lockedUntil,
          currentTime,
          row.bucket_type === "source" ? sourceWindowMs : lockoutMs,
        );
        if (candidate.locked && candidate.remaining_ms > activeStatus.remaining_ms) {
          activeStatus = candidate;
        }
      }
      return activeStatus;
    },

    async recordFailure(email, sourceIp) {
      const hashes = bucketHashes(email, sourceIp);
      await ensureBucket("account_source", hashes, now());
      return transaction(async (connection) => {
        const currentTime = now();
        const bucket = await lockBucket(connection, "account_source", hashes);
        const activeLock = bucket.locked_until_ms == null
          ? null
          : safeNumber(bucket.locked_until_ms);
        if (activeLock !== null && activeLock > currentTime) {
          return makeStatus(activeLock, currentTime);
        }

        let failedAttempts = safeNumber(bucket.attempt_count);
        let windowStarted = safeNumber(bucket.window_started_at_ms);
        if (currentTime < windowStarted || currentTime - windowStarted >= lockoutMs) {
          failedAttempts = 0;
          windowStarted = currentTime;
        }
        failedAttempts += 1;
        const lockedUntil = failedAttempts >= limit ? currentTime + lockoutMs : null;
        await connection.execute(
          `UPDATE login_attempt_buckets
           SET attempt_count = ?, window_started_at_ms = ?, locked_until_ms = ?
           WHERE bucket_type = 'account_source' AND identity_hash = ? AND source_hash = ?`,
          [failedAttempts, windowStarted, lockedUntil, ...hashes],
        );
        return makeStatus(lockedUntil, currentTime);
      });
    },

    async clearFailures(email, sourceIp) {
      const hashes = bucketHashes(email, sourceIp);
      await ensureBucket("account_source", hashes, now());
      return transaction(async (connection) => {
        const currentTime = now();
        const bucket = await lockBucket(connection, "account_source", hashes);
        const activeLock = bucket.locked_until_ms == null
          ? null
          : safeNumber(bucket.locked_until_ms);
        if (activeLock !== null && activeLock > currentTime) {
          return makeStatus(activeLock, currentTime);
        }
        await connection.execute(
          `DELETE FROM login_attempt_buckets
           WHERE bucket_type = 'account_source' AND identity_hash = ? AND source_hash = ?`,
          hashes,
        );
        return makeStatus(null, currentTime);
      });
    },

    async consumeSourceRequest(sourceIp) {
      const hashes = sourceBucketHashes(sourceIp);
      await ensureBucket("source", hashes, now());
      return transaction(async (connection) => {
        const currentTime = now();
        const bucket = await lockBucket(connection, "source", hashes);
        let requestCount = safeNumber(bucket.attempt_count);
        let windowStarted = safeNumber(bucket.window_started_at_ms);
        const existingLock = bucket.locked_until_ms == null
          ? null
          : safeNumber(bucket.locked_until_ms);

        if (existingLock !== null && existingLock > currentTime) {
          return makeStatus(existingLock, currentTime, sourceWindowMs);
        }
        if (currentTime < windowStarted || currentTime - windowStarted >= sourceWindowMs) {
          requestCount = 0;
          windowStarted = currentTime;
        }
        if (requestCount >= sourceLimit) {
          const lockedUntil = windowStarted + sourceWindowMs;
          await connection.execute(
            `UPDATE login_attempt_buckets
             SET locked_until_ms = ?
             WHERE bucket_type = 'source' AND identity_hash = ? AND source_hash = ?`,
            [lockedUntil, ...hashes],
          );
          return makeStatus(lockedUntil, currentTime, sourceWindowMs);
        }

        requestCount += 1;
        await connection.execute(
          `UPDATE login_attempt_buckets
           SET attempt_count = ?, window_started_at_ms = ?, locked_until_ms = NULL
           WHERE bucket_type = 'source' AND identity_hash = ? AND source_hash = ?`,
          [requestCount, windowStarted, ...hashes],
        );
        return makeStatus(null, currentTime, sourceWindowMs);
      });
    },
  };
}