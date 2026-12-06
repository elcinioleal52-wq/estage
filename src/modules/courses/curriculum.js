import { z } from "zod";
import { fields, idSchema } from "../resource-definition.js";

const decimalHours = z
  .union([z.number().finite(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,4})(?:\.\d{1,2})?$/))
  .refine((value) => Number(value) >= 0);

const moduleFields = {
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().min(1).max(20_000),
  theory_hours: decimalHours,
  practice_hours: decimalHours,
  contents: z.string().trim().min(1).max(100_000),
};

export const courseModuleCreateSchema = z.object(moduleFields).strict();

export const courseModuleUpdateSchema = z
  .object(moduleFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0);

const coursePlanEntrySchema = z
  .object({
    id: idSchema.optional(),
    ...moduleFields,
  })
  .strict();

export const coursePlanSchema = z
  .array(coursePlanEntrySchema)
  .min(1)
  .superRefine((modules, context) => {
    const ids = modules.flatMap((module) => module.id ? [module.id] : []);
    if (new Set(ids).size !== ids.length) {
      context.addIssue({
        code: "custom",
        message: "A curriculum module may only appear once.",
      });
    }
  });

export const createCourseWithCurriculumSchema = z.object({
  ...Object.fromEntries(
    Object.entries(fields.course).filter(([field]) => field !== "is_active"),
  ),
  modules: z.array(courseModuleCreateSchema).min(1),
}).strict().transform(({ modules, ...course }) => ({ course, modules }));

export const updateCourseWithCurriculumSchema = z
  .object({
    ...Object.fromEntries(
      Object.entries(fields.course).map(([field, schema]) => [
        field,
        schema.optional(),
      ]),
    ),
    modules: coursePlanSchema.optional(),
  })
  .strict()
  .transform(({ modules, ...course }) => ({
    course: Object.fromEntries(
      Object.entries(course).filter(([, value]) => value !== undefined),
    ),
    ...(modules === undefined ? {} : { modules }),
  }));

export const replaceCourseCurriculumSchema = z
  .object({
    ...Object.fromEntries(
      Object.entries(fields.course).map(([field, schema]) => [
        field,
        schema.optional(),
      ]),
    ),
    modules: coursePlanSchema,
  })
  .strict()
  .transform(({ modules, ...course }) => ({
    course: Object.fromEntries(
      Object.entries(course).filter(([, value]) => value !== undefined),
    ),
    modules,
  }));

export const appendCourseModulesSchema = z.object({
  modules: z.array(courseModuleCreateSchema).min(1),
}).strict();

export const reorderCourseModulesSchema = z.object({
  moduleIds: z.array(idSchema).min(1),
}).strict().superRefine(({ moduleIds }, context) => {
  if (new Set(moduleIds).size !== moduleIds.length) {
    context.addIssue({
      code: "custom",
      path: ["moduleIds"],
      message: "A curriculum module may only appear once.",
    });
  }
});

export const courseIdParamsSchema = z.object({
  courseId: idSchema,
}).strict();

export const courseModuleParamsSchema = z.object({
  courseId: idSchema,
  moduleId: idSchema,
}).strict();
