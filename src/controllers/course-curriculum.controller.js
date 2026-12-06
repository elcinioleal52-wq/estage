export function createCourseCurriculumController(service) {
  return {
    list: async (request, response) => {
      response.status(200).json({ data: await service.list(request.params.courseId) });
    },
    get: async (request, response) => {
      response.status(200).json(
        await service.get(request.params.courseId, request.params.moduleId),
      );
    },
    createCourseWithCurriculum: async (request, response) => {
      response.status(201).json(
        await service.createCourseWithCurriculum(request.body),
      );
    },
    deleteCourse: async (request, response) => {
      await service.deleteCourse(request.params.courseId);
      response.status(204).end();
    },
    replaceCourseCurriculum: async (request, response) => {
      response.status(200).json({
        data: await service.replaceCourseCurriculum(
          request.params.courseId,
          request.body,
        ),
      });
    },
    append: async (request, response) => {
      response.status(201).json({
        data: await service.append(request.params.courseId, request.body.modules),
      });
    },
    update: async (request, response) => {
      response.status(200).json(
        await service.update(
          request.params.courseId,
          request.params.moduleId,
          request.body,
        ),
      );
    },
    delete: async (request, response) => {
      await service.delete(request.params.courseId, request.params.moduleId);
      response.status(204).end();
    },
    reorder: async (request, response) => {
      response.status(200).json({
        data: await service.reorder(
          request.params.courseId,
          request.body.moduleIds,
        ),
      });
    },
  };
}
