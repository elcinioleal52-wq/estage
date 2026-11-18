import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "lessons",
  fields: fields.lesson,
  required: ["class_id", "trainer_id", "title", "starts_at", "ends_at"],
  filters: {
    class_id: idSchema,
    trainer_id: idSchema,
    status: fields.lesson.status.unwrap(),
  },
  searchFields: ["title", "location"],
});
