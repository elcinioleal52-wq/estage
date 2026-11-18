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
});
