import { defineResource, fields } from "../resource-definition.js";

export default defineResource({
  table: "trainers",
  fields: fields.trainer,
  required: ["first_name", "last_name"],
  searchFields: ["first_name", "last_name", "email"],
});
