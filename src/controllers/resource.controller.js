export function createResourceController(service, definition) {
  function getKeys(request) {
    return Object.fromEntries(
      definition.keyFields.map((field) => [field, request.params[field]]),
    );
  }

  return {
    list: async (request, response) => {
      response.status(200).json(await service.list(request.validated.query, request.authUser));
    },
    get: async (request, response) => {
      response.status(200).json(await service.get(getKeys(request), request.authUser));
    },
    create: async (request, response) => {
      response.status(201).json(await service.create(request.body, request.authUser));
    },
    update: async (request, response) => {
      response
        .status(200)
        .json(await service.update(getKeys(request), request.body, request.authUser));
    },
    delete: async (request, response) => {
      await service.delete(getKeys(request), request.authUser);
      response.status(204).end();
    },
    trainerAssignmentTransferOptions: async (request, response) => {
      response.status(200).json(
        await service.getTrainerAssignmentTransferOptions(getKeys(request)),
      );
    },
    transferAndDeleteTrainerAssignment: async (request, response) => {
      response.status(200).json(
        await service.transferAndDeleteTrainerAssignment(
          getKeys(request),
          request.body.new_trainer_id,
        ),
      );
    },
  };
}
