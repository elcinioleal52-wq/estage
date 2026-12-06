import { createDashboardService } from "../services/dashboard.service.js";

export function createDashboardController(pool) {
  const service = createDashboardService(pool);
  return {
    summary: async (request, response) => {
      response.status(200).json(await service.summary(request.authUser));
    },
    classDistribution: async (request, response) => {
      response.status(200).json({ data: await service.classDistribution(request.authUser) });
    },
  };
}
