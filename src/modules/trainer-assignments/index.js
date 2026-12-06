import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "trainer_assignments",
  fields: fields.trainerAssignment,
  required: ["class_id", "trainer_id"],
  keyFields: ["class_id", "trainer_id"],
  filters: {
    class_id: idSchema,
    trainer_id: idSchema,
  },
  orderBy: ["class_id", "trainer_id"],
  presentation: {
    fields: [
      "classes.name AS class_name",
      "courses.name AS course_name",
      "CONCAT_WS(' ', trainers.first_name, trainers.last_name) AS trainer_name",
    ],
    joins: [
      "LEFT JOIN classes ON classes.id = trainer_assignments.class_id",
      "LEFT JOIN courses ON courses.id = classes.course_id",
      "LEFT JOIN trainers ON trainers.id = trainer_assignments.trainer_id",
    ],
  },
});
