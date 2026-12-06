import { createDashboardRepository } from "../repositories/dashboard.repository.js";

export function createDashboardService(pool) {
  const repository = createDashboardRepository(pool);
  return {
    summary: (authUser) => repository.summary(authUser),
    classDistribution: (authUser) => repository.classDistribution(authUser),
  };
}
