import { z } from "zod";

export const idSchema = z.string().regex(/^[1-9]\d{0,19}$/);
const datetimeSchema = z.iso.datetime({ local: true });
const decimalString = z
  .union([z.number().finite(), z.string()])
  .transform(String)
  .pipe(z.string().regex(/^(?:0|[1-9]\d{0,4})(?:\.\d{1,2})?$/));
const positiveDecimalSchema = decimalString.refine((value) => Number(value) > 0);
const shortText = (max) => z.string().trim().min(1).max(max);
const optionalText = (max) => z.string().trim().max(max).nullable().optional();
const optionalEmail = z
  .string()
  .trim()
  .email()
  .max(254)
  .nullable()
  .optional();
const idField = idSchema;

export const fields = Object.freeze({
  course: {
    name: shortText(150),
    description: optionalText(20_000),
    duration_hours: positiveDecimalSchema.nullable().optional(),
    is_active: z.boolean().optional(),
  },
  trainer: {
    first_name: shortText(100),
    last_name: shortText(100),
    email: optionalEmail,
    phone: optionalText(32),
    is_active: z.boolean().optional(),
  },
  student: {
    first_name: shortText(100),
    last_name: shortText(100),
    email: optionalEmail,
    phone: optionalText(32),
    is_active: z.boolean().optional(),
  },
  class: {
    course_id: idField,
    name: shortText(150),
    starts_on: z.iso.date(),
    ends_on: z.iso.date(),
    capacity: z.number().int().min(1).max(65_535),
    status: z.enum(["planned", "active", "completed", "cancelled"]).optional(),
    location: optionalText(200),
    is_archived: z.boolean().optional(),
  },
  enrollment: {
    class_id: idField,
    student_id: idField,
    status: z.enum(["pending", "confirmed", "cancelled", "completed", "deserted"]).optional(),
  },
  trainerAssignment: {
    class_id: idField,
    trainer_id: idField,
    assigned_at: datetimeSchema.optional(),
  },
  lesson: {
    class_id: idField,
    module_id: idField,
    session_type: z.enum(["theory", "practice"]),
    trainer_id: idField,
    room_id: idField.optional(),
    title: shortText(180),
    starts_at: datetimeSchema,
    ends_at: datetimeSchema,
    location: optionalText(200),
    status: z.enum(["scheduled", "completed", "cancelled", "suspended"]).optional(),
  },
  attendance: {
    class_id: idField,
    lesson_id: idField,
    enrollment_id: idField,
    status: z.enum(["present", "absent", "late", "excused", "justified"]),
  },
  assessment: {
    class_id: idField,
    module_id: idField.nullable().optional(),
    assessment_type_id: idField.nullable().optional(),
    title: shortText(180),
    description: optionalText(20_000),
    max_score: positiveDecimalSchema,
    due_at: datetimeSchema.nullable().optional(),
  },
  result: {
    class_id: idField,
    assessment_id: idField,
    enrollment_id: idField,
    score: decimalString,
  },
});

export function defineResource({
  table,
  fields: resourceFields,
  required,
  keyFields = ["id"],
  filters = {},
  searchFields = [],
  orderBy = keyFields,
  presentation = {},
}) {
  const createSchema = z
    .object(resourceFields)
    .strict()
    .superRefine((value, context) => {
      for (const field of required) {
        if (value[field] === undefined || value[field] === null) {
          context.addIssue({
            code: "custom",
            path: [field],
            message: "Required field.",
          });
        }
      }
      if (
        table === "lessons" &&
        value.starts_at !== undefined &&
        value.ends_at !== undefined &&
        value.ends_at <= value.starts_at
      ) {
        context.addIssue({
          code: "custom",
          path: ["ends_at"],
          message: "The lesson must end after it starts.",
        });
      }
      if (table === "lessons" && !value.room_id && !value.location) {
        context.addIssue({
          code: "custom",
          path: ["room_id"],
          message: "A registered room is required.",
        });
      }
    });
  const updateSchema = z
    .object(
      Object.fromEntries(
        Object.entries(resourceFields).filter(
          ([field]) => !keyFields.includes(field),
        ),
      ),
    )
    .partial()
    .strict()
    .refine((value) => Object.keys(value).length > 0);
  const paramsSchema = z
    .object(
      Object.fromEntries(
        keyFields.map((field) => [field, idSchema]),
      ),
    )
    .strict();
  const querySchema = z
    .object({
      limit: z.coerce.number().int().min(1).max(100).default(25),
      offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
      search: z.string().trim().min(1).max(100).optional(),
      active_only: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
      ...Object.fromEntries(
        Object.entries(filters).map(([field, schema]) => [
          field,
          schema.optional(),
        ]),
      ),
    })
    .strict();

  return {
    table,
    keyFields,
    fields: resourceFields,
    required,
    searchFields,
    orderBy,
    presentation,
    createSchema,
    updateSchema,
    paramsSchema,
    querySchema,
  };
}
