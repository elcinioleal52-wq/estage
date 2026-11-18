import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "enrollments",
  fields: fields.enrollment,
  required: ["class_id", "student_id"],
  filters: {
    class_id: idSchema,
    student_id: idSchema,
    status: fields.enrollment.status.unwrap(),
  },
  orderBy: ["id"],
});
