import { ApiError, mapDatabaseError } from "../utils/api-error.js";
import { createCourseCurriculumRepository } from "../repositories/course-curriculum.repository.js";

export function createCourseCurriculumService(pool) {
  const repository = createCourseCurriculumRepository(pool);

  async function execute(operation) {
    try {
      return await operation();
    } catch (error) {
      throw mapDatabaseError(error);
    }
  }

  return {
    list: (courseId) => execute(() => repository.list(courseId)),
    get: (courseId, moduleId) => execute(() => repository.get(courseId, moduleId)),
    createCourseWithCurriculum: (data) =>
      execute(() => repository.createCourseWithCurriculum(data)),
    deleteCourse: (courseId) => execute(() => repository.deleteCourse(courseId)),
    replaceCourseCurriculum: (courseId, data) =>
      execute(() => repository.replaceCourseCurriculum(courseId, data)),
    append: (courseId, modules) => execute(() => repository.append(courseId, modules)),
    update: (courseId, moduleId, changes) =>
      execute(() => repository.update(courseId, moduleId, changes)),
    delete: (courseId, moduleId) =>
      execute(() => repository.delete(courseId, moduleId)),
    reorder: (courseId, moduleIds) =>
      execute(() => repository.reorder(courseId, moduleIds)),
  };
}
