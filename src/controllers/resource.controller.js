export function createResourceController(service, definition) {
  function getKeys(request) {
    return Object.fromEntries(
      definition.keyFields.map((field) => [field, request.params[field]]),
    );
  }

  return {
    list: async (request, response) => {
      response.status(200).json(await service.list(request.validated.query));
    },
    get: async (request, response) => {
      response.status(200).json(await service.get(getKeys(request)));
    },
    create: async (request, response) => {
      response.status(201).json(await service.create(request.body));
    },
    update: async (request, response) => {
      response
        .status(200)
        .json(await service.update(getKeys(request), request.body));
    },
    delete: async (request, response) => {
      await service.delete(getKeys(request));
      response.status(204).end();
    },
  };
}
