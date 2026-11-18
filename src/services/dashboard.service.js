import { createDashboardRepository } from "../repositories/dashboard.repository.js";

export function createDashboardService(pool) {
  const repository = createDashboardRepository(pool);
  return {
    summary: () => repository.summary(),
    classDistribution: () => repository.classDistribution(),
  };
}
