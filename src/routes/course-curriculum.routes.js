import { Router } from "express";
import { createCourseCurriculumController } from "../controllers/course-curriculum.controller.js";
import { requireRoles } from "../middlewares/require-auth.js";
import { validate } from "../middlewares/validate.js";
import {
  appendCourseModulesSchema,
  courseIdParamsSchema,
  courseModuleParamsSchema,
  createCourseWithCurriculumSchema,
  reorderCourseModulesSchema,
  updateCourseWithCurriculumSchema,
  replaceCourseCurriculumSchema,
  courseModuleUpdateSchema,
} from "../modules/courses/curriculum.js";
import { createCourseCurriculumService } from "../services/course-curriculum.service.js";

export function createCourseCurriculumRouter(pool) {
  const router = Router();
  const controller = createCourseCurriculumController(
    createCourseCurriculumService(pool),
  );
  const operatorOnly = requireRoles(pool, "institution_staff");
  router.post(
    "/",
    operatorOnly,
    validate(createCourseWithCurriculumSchema),
    controller.createCourseWithCurriculum,
  );
  router.patch(
    "/:courseId",
    operatorOnly,
    validate(courseIdParamsSchema, "params"),
    validate(updateCourseWithCurriculumSchema),
    controller.replaceCourseCurriculum,
  );
  router.delete(
    "/:courseId",
    operatorOnly,
    validate(courseIdParamsSchema, "params"),
    controller.deleteCourse,
  );
  router.get(
    "/:courseId/curriculum",
    requireRoles(pool, "admin", "institution_staff"),
    validate(courseIdParamsSchema, "params"),
    controller.list,
  );
  router.put(
    "/:courseId/curriculum/order",
    operatorOnly,
    validate(courseIdParamsSchema, "params"),
    validate(reorderCourseModulesSchema),
    controller.reorder,
  );
  router.put(
    "/:courseId/curriculum",
    operatorOnly,
    validate(courseIdParamsSchema, "params"),
    validate(replaceCourseCurriculumSchema),
    controller.replaceCourseCurriculum,
  );
  router.post(
    "/:courseId/curriculum",
    operatorOnly,
    validate(courseIdParamsSchema, "params"),
    validate(appendCourseModulesSchema),
    controller.append,
  );
  router.get(
    "/:courseId/curriculum/:moduleId",
    requireRoles(pool, "admin", "institution_staff"),
    validate(courseModuleParamsSchema, "params"),
    controller.get,
  );
  router.patch(
    "/:courseId/curriculum/:moduleId",
    operatorOnly,
    validate(courseModuleParamsSchema, "params"),
    validate(courseModuleUpdateSchema),
    controller.update,
  );
  router.delete(
    "/:courseId/curriculum/:moduleId",
    operatorOnly,
    validate(courseModuleParamsSchema, "params"),
    controller.delete,
  );

  return router;
}
