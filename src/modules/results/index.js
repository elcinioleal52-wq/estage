import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "results",
  fields: fields.result,
  required: ["class_id", "assessment_id", "enrollment_id", "score"],
  filters: {
    class_id: idSchema,
    assessment_id: idSchema,
    enrollment_id: idSchema,
  },
  orderBy: ["id"],
});
