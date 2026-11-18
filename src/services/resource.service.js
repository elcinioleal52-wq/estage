import { ApiError, mapDatabaseError } from "../utils/api-error.js";
import { createResourceRepository } from "../repositories/resource.repository.js";

export function createResourceService(pool, definition) {
  const repository = createResourceRepository(pool, definition);

  async function execute(operation) {
    try {
      return await operation();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  return {
    repository,
    list: (query) => execute(() => repository.list(query)),
    get: async (keyValues) =>
      execute(async () => {
        const record = await repository.get(keyValues);
        if (!record) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
        return record;
      }),
    create: (data) => execute(() => repository.create(data)),
    update: async (keyValues, data) =>
      execute(async () => {
        const record = await repository.update(keyValues, data);
        if (!record) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
        return record;
      }),
    delete: async (keyValues) =>
      execute(async () => {
        if (!(await repository.delete(keyValues))) {
          throw new ApiError(404, "NOT_FOUND", "The requested record was not found.");
        }
      }),
  };
}
