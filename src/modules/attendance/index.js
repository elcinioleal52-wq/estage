import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "attendance",
  fields: fields.attendance,
  required: ["class_id", "lesson_id", "enrollment_id", "status"],
  filters: {
    class_id: idSchema,
    lesson_id: idSchema,
    enrollment_id: idSchema,
    status: fields.attendance.status,
  },
  orderBy: ["id"],
});
