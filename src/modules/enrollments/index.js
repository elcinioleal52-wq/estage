import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "enrollments",
  fields: fields.enrollment,
  required: ["class_id", "student_id"],
  filters: {
    class_id: idSchema,
    student_id: idSchema,
    status: fields.enrollment.status.unwrap(),
  },
  orderBy: ["id"],
  presentation: {
    fields: [
      "CONCAT_WS(' ', students.first_name, students.last_name) AS student_name",
      "classes.name AS class_name",
      "courses.name AS course_name",
      `CONCAT_WS(' · ',
        CONCAT_WS(' ', students.first_name, students.last_name),
        classes.name,
        DATE_FORMAT(enrollments.enrolled_at, '%d/%m/%Y %H:%i')
      ) AS enrollment_label`,
    ],
    joins: [
      "LEFT JOIN students ON students.id = enrollments.student_id",
      "LEFT JOIN classes ON classes.id = enrollments.class_id",
      "LEFT JOIN courses ON courses.id = classes.course_id",
    ],
  },
});
