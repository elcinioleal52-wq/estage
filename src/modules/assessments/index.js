import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "assessments",
  fields: fields.assessment,
  required: ["class_id", "title", "max_score"],
  filters: {
    class_id: idSchema,
  },
  searchFields: ["title", "description"],
});
