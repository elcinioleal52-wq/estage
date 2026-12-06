import bcrypt from "bcrypt";
import { ApiError, mapDatabaseError } from "../utils/api-error.js";
import { createUserManagementRepository } from "../repositories/user-management.repository.js";

export function createUserManagementService(pool) {
  const users = createUserManagementRepository(pool);

  async function execute(operation) {
    try {
      return await operation();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  return {
    list: (query) => execute(() => users.list(query)),
    get: async (id) =>
      execute(async () => {
        const user = await users.get(id);
        if (!user) throw new ApiError(404, "NOT_FOUND", "The requested account was not found.");
        return user;
      }),
    create: (data) =>
      execute(async () => {
        const passwordHash = await bcrypt.hash(data.password, 12);
        return users.create({ ...data, passwordHash });
      }),
    update: async (id, data) =>
      execute(async () => {
        const current = await users.get(id);
        if (!current) throw new ApiError(404, "NOT_FOUND", "The requested account was not found.");

        const role = data.role ?? current.role;
        const trainerId = data.trainer_id !== undefined
          ? data.trainer_id
          : current.trainer_id;
        if (role === "trainer" && !trainerId) {
          throw new ApiError(409, "BUSINESS_RULE_VIOLATION", "A trainer account must be associated with one trainer.");
        }
        if (role !== "trainer" && trainerId) {
          throw new ApiError(409, "BUSINESS_RULE_VIOLATION", "Only trainer accounts may be associated with a trainer.");
        }

        const passwordHash = data.password
          ? await bcrypt.hash(data.password, 12)
          : undefined;
        return users.update(id, {
          ...data,
          passwordHash,
          password: undefined,
          trainer_id: trainerId,
        });
      }),
  };
}
