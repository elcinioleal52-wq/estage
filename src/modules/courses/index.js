import { defineResource, fields } from "../resource-definition.js";

export default defineResource({
  table: "courses",
  fields: fields.course,
  required: ["name"],
  searchFields: ["name", "description"],
});
