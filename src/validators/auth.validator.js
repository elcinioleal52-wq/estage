import { z } from "zod";

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z
      .string()
      .min(1)
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72),
  })
  .strict();

export const loginStatusSchema = z
  .object({ email: z.string().trim().email().max(254) })
  .strict();

export const initialAdminSchema = z
  .object({
    email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
    password: z
      .string()
      .min(12)
      .max(72)
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72),
  }  )
  .strict();

export const createUserSchema = z
  .object({
    email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
    password: z
      .string()
      .min(12)
      .max(72)
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72),
    role: z.enum(["admin", "institution_staff", "trainer"]),
    trainer_id: z.string().regex(/^[1-9]\d{0,19}$/).nullable().optional(),
    is_active: z
      .union([z.boolean(), z.enum(["true", "false"])])
      .transform((value) => value === true || value === "true")
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.role === "trainer" && !value.trainer_id) {
      context.addIssue({
        code: "custom",
        path: ["trainer_id"],
        message: "A trainer account must be associated with one trainer.",
      });
    }
    if (value.role !== "trainer" && value.trainer_id) {
      context.addIssue({
        code: "custom",
        path: ["trainer_id"],
        message: "Only trainer accounts may be associated with a trainer.",
      });
    }
  });

export const updateUserSchema = z
  .object({
    email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()).optional(),
    password: z
      .string()
      .min(12)
      .max(72)
      .refine((value) => Buffer.byteLength(value, "utf8") <= 72)
      .optional(),
    role: z.enum(["admin", "institution_staff", "trainer"]).optional(),
    trainer_id: z.string().regex(/^[1-9]\d{0,19}$/).nullable().optional(),
    is_active: z
      .union([z.boolean(), z.enum(["true", "false"])])
      .transform((value) => value === true || value === "true")
      .optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);

export const userParamsSchema = z
  .object({ id: z.string().regex(/^[1-9]\d{0,19}$/) })
  .strict();
