import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { config } from "../config/env.js";
import { ApiError } from "../utils/api-error.js";
import { createUserRepository } from "../repositories/user.repository.js";
import { createLoginLockService } from "./login-lock.service.js";

let dummyHashPromise;

function getDummyHash() {
  dummyHashPromise ??= bcrypt.hash(randomBytes(32).toString("hex"), 12);
  return dummyHashPromise;
}

export function createLoginLockedError(status) {
  return new ApiError(
    429,
    "LOGIN_TEMPORARILY_LOCKED",
    "Acesso temporariamente bloqueado. Tente novamente após o período indicado.",
    [{
      remaining_ms: status.remaining_ms,
      unlock_at: status.unlock_at,
      duration_ms: status.duration_ms,
    }],
  );
}

export function createAuthService(pool, options = {}) {
  const users = createUserRepository(pool);
  const loginLocks = options.loginLockService ?? createLoginLockService(pool, {
    identitySecret: options.identitySecret ?? config.session.secret,
    limit: options.limit ?? config.auth.loginFailureLimit,
    lockoutMs: options.lockoutMs ?? config.auth.loginLockoutMs,
    sourceLimit: options.sourceLimit ?? 10,
    sourceWindowMs: options.sourceWindowMs ?? 15 * 60 * 1000,
    now: options.now,
  });

  return {
    async authenticate(email, password, sourceIp = "unknown") {
      const normalizedEmail = email.toLowerCase();
      const initialLock = await loginLocks.status(normalizedEmail, sourceIp);
      if (initialLock.locked) throw createLoginLockedError(initialLock);

      const user = await users.findByEmail(normalizedEmail);
      const hash = user?.password_hash ?? (await getDummyHash());
      const passwordMatches = await bcrypt.compare(password, hash);

      if (!user || !user.is_active || user.role === "student" || !passwordMatches) {
        const failureStatus = await loginLocks.recordFailure(normalizedEmail, sourceIp);
        if (failureStatus.locked) throw createLoginLockedError(failureStatus);
        throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      }

      const successStatus = await loginLocks.clearFailures(normalizedEmail, sourceIp);
      if (successStatus.locked) throw createLoginLockedError(successStatus);

      return {
        id: String(user.id),
        email: user.email,
        role: user.role,
        trainerId: user.trainer_id == null ? null : String(user.trainer_id),
        authVersion: Number(user.auth_version),
      };
    },

    async getLoginStatus(email, sourceIp = "unknown") {
      return loginLocks.status(email, sourceIp);
    },

    async consumeSourceRequest(sourceIp = "unknown") {
      return loginLocks.consumeSourceRequest(sourceIp);
    },

    async createInitialAdmin(email, passwordHash) {
      const id = await users.createAdmin(email.toLowerCase(), passwordHash);
      if (id === null) {
        throw new ApiError(
          409,
          "INITIAL_ADMIN_EXISTS",
          "An administrator account already exists.",
        );
      }
      return id;
    },
  };
}
