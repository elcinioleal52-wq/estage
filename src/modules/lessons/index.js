import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "lessons",
  fields: fields.lesson,
  required: [
    "class_id",
    "module_id",
    "session_type",
    "trainer_id",
    "title",
    "starts_at",
    "ends_at",
  ],
  filters: {
    class_id: idSchema,
    trainer_id: idSchema,
    status: fields.lesson.status.unwrap(),
  },
  searchFields: ["title", "location"],
  presentation: {
    fields: [
      "classes.name AS class_name",
      "courses.name AS course_name",
      "CONCAT_WS(' ', trainers.first_name, trainers.last_name) AS trainer_name",
    ],
    joins: [
      "LEFT JOIN classes ON classes.id = lessons.class_id",
      "LEFT JOIN courses ON courses.id = classes.course_id",
      "LEFT JOIN trainers ON trainers.id = lessons.trainer_id",
    ],
  },
});
