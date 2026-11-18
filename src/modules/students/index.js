import { defineResource, fields } from "../resource-definition.js";

export default defineResource({
  table: "students",
  fields: fields.student,
  required: ["first_name", "last_name"],
  searchFields: ["first_name", "last_name", "email"],
});
