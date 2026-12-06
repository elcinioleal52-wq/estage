export function createUserManagementController(service) {
  return {
    list: async (request, response) => {
      response.status(200).json(await service.list(request.validated.query));
    },
    get: async (request, response) => {
      response.status(200).json(await service.get(request.params.id));
    },
    create: async (request, response) => {
      response.status(201).json(await service.create(request.body));
    },
    update: async (request, response) => {
      response.status(200).json(await service.update(request.params.id, request.body));
    },
  };
}
