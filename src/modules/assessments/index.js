import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "assessments",
  fields: fields.assessment,
  required: ["class_id", "module_id", "assessment_type_id", "title", "max_score", "due_at"],
  filters: {
    class_id: idSchema,
  },
  searchFields: ["title", "description"],
  presentation: {
    fields: [
      "classes.name AS class_name",
      "courses.name AS course_name",
      "course_modules.name AS module_name",
      "assessment_types.name AS assessment_type_name",
    ],
    joins: [
      "LEFT JOIN classes ON classes.id = assessments.class_id",
      "LEFT JOIN courses ON courses.id = classes.course_id",
      "LEFT JOIN course_modules ON course_modules.id = assessments.module_id",
      "LEFT JOIN assessment_types ON assessment_types.id = assessments.assessment_type_id",
    ],
  },
});
