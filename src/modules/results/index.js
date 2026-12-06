import { defineResource, fields, idSchema } from "../resource-definition.js";

export default defineResource({
  table: "results",
  fields: fields.result,
  required: ["class_id", "assessment_id", "enrollment_id", "score"],
  filters: {
    class_id: idSchema,
    assessment_id: idSchema,
    enrollment_id: idSchema,
  },
  orderBy: ["id"],
  presentation: {
    fields: [
      "classes.name AS class_name",
      "courses.name AS course_name",
      "assessments.title AS assessment_title",
      `CASE WHEN enrollments.id IS NULL THEN NULL ELSE CONCAT_WS(' · ',
        CONCAT_WS(' ', students.first_name, students.last_name),
        classes.name,
        DATE_FORMAT(enrollments.enrolled_at, '%d/%m/%Y %H:%i')
      ) END AS enrollment_label`,
    ],
    joins: [
      "LEFT JOIN classes ON classes.id = results.class_id",
      "LEFT JOIN courses ON courses.id = classes.course_id",
      "LEFT JOIN assessments ON assessments.id = results.assessment_id AND assessments.class_id = results.class_id",
      "LEFT JOIN enrollments ON enrollments.id = results.enrollment_id AND enrollments.class_id = results.class_id",
      "LEFT JOIN students ON students.id = enrollments.student_id",
    ],
  },
});
