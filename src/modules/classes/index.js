import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "classes",
  fields: fields.class,
  required: ["course_id", "name", "starts_on", "ends_on", "capacity"],
  filters: {
    course_id: idSchema,
    status: fields.class.status.unwrap(),
  },
  searchFields: ["name", "location"],
});
