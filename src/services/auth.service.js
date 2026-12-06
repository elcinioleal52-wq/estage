import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { ApiError } from "../utils/api-error.js";
import { createUserRepository } from "../repositories/user.repository.js";

let dummyHashPromise;

function getDummyHash() {
  dummyHashPromise ??= bcrypt.hash(randomBytes(32).toString("hex"), 12);
  return dummyHashPromise;
}

export function createAuthService(pool) {
  const users = createUserRepository(pool);

  return {
    async authenticate(email, password) {
      const normalizedEmail = email.toLowerCase();
      const user = await users.findByEmail(normalizedEmail);
      const hash = user?.password_hash ?? (await getDummyHash());
      const passwordMatches = await bcrypt.compare(password, hash);

      if (!user || !user.is_active || user.role === "student" || !passwordMatches) {
        throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
      }

      return {
        id: String(user.id),
        email: user.email,
        role: user.role,
        trainerId: user.trainer_id == null ? null : String(user.trainer_id),
        authVersion: Number(user.auth_version),
      };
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
