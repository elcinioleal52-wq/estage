import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "attendance",
  fields: fields.attendance,
  required: ["class_id", "lesson_id", "enrollment_id", "status"],
  filters: {
    class_id: idSchema,
    lesson_id: idSchema,
    enrollment_id: idSchema,
    status: fields.attendance.status,
  },
  orderBy: ["id"],
  presentation: {
    fields: [
      "classes.name AS class_name",
      "courses.name AS course_name",
      `CONCAT_WS(' · ', lessons.title,
        DATE_FORMAT(lessons.starts_at, '%d/%m/%Y %H:%i')
      ) AS lesson_label`,
      `CONCAT_WS(' · ',
        CONCAT_WS(' ', students.first_name, students.last_name),
        classes.name,
        DATE_FORMAT(enrollments.enrolled_at, '%d/%m/%Y %H:%i')
      ) AS enrollment_label`,
    ],
    joins: [
      "LEFT JOIN classes ON classes.id = attendance.class_id",
      "LEFT JOIN courses ON courses.id = classes.course_id",
      "LEFT JOIN lessons ON lessons.id = attendance.lesson_id AND lessons.class_id = attendance.class_id",
      "LEFT JOIN enrollments ON enrollments.id = attendance.enrollment_id AND enrollments.class_id = attendance.class_id",
      "LEFT JOIN students ON students.id = enrollments.student_id",
    ],
  },
});
