export function createDashboardRepository(pool) {
  return {
    async summary(authUser = null) {
      if (authUser?.role === "trainer") {
        const trainerId = authUser.trainerId;
        const queries = [
          ["courses", "SELECT COUNT(DISTINCT c.course_id) AS total FROM classes c JOIN trainer_assignments ta ON ta.class_id=c.id WHERE ta.trainer_id=?", trainerId],
          ["trainers", "SELECT COUNT(*) AS total FROM trainers WHERE id=?", trainerId],
          ["students", "SELECT COUNT(DISTINCT e.student_id) AS total FROM enrollments e JOIN trainer_assignments ta ON ta.class_id=e.class_id WHERE ta.trainer_id=?", trainerId],
          ["classes", "SELECT COUNT(DISTINCT ta.class_id) AS total FROM trainer_assignments ta WHERE ta.trainer_id=?", trainerId],
          ["enrollments", "SELECT COUNT(*) AS total FROM enrollments e JOIN trainer_assignments ta ON ta.class_id=e.class_id WHERE ta.trainer_id=? AND e.status='confirmed'", trainerId],
          ["ongoingClasses", "SELECT COUNT(DISTINCT c.id) AS total FROM classes c JOIN trainer_assignments ta ON ta.class_id=c.id WHERE ta.trainer_id=? AND c.status='active'", trainerId],
        ];
        const values = await Promise.all(queries.map(([, sql, value]) => pool.execute(sql, [value])));
        return Object.fromEntries(queries.map(([key], index) => [key, Number(values[index][0][0].total)]));
      }
      const queries = [
        ["courses", "SELECT COUNT(*) AS total FROM courses"],
        ["trainers", "SELECT COUNT(*) AS total FROM trainers"],
        ["students", "SELECT COUNT(*) AS total FROM students"],
        ["classes", "SELECT COUNT(*) AS total FROM classes"],
        [
          "enrollments",
          "SELECT COUNT(*) AS total FROM enrollments WHERE status = 'confirmed'",
        ],
        [
          "ongoingClasses",
          "SELECT COUNT(*) AS total FROM classes WHERE status = 'active'",
        ],
      ];
      const values = await Promise.all(
        queries.map(([, sql]) => pool.execute(sql)),
      );
      return Object.fromEntries(
        queries.map(([key], index) => [
          key,
          Number(values[index][0][0].total),
        ]),
      );
    },

    async classDistribution(authUser = null) {
      const trainerClause = authUser?.role === "trainer"
        ? "WHERE EXISTS (SELECT 1 FROM trainer_assignments ta WHERE ta.class_id = c.id AND ta.trainer_id = ?)"
        : "";
      const params = authUser?.role === "trainer" ? [authUser.trainerId] : [];
      const [rows] = await pool.execute(
        `SELECT c.id, c.name, c.capacity, c.enrolled_count,
                c.status, co.name AS course_name,
                COUNT(e.id) AS current_enrollments
         FROM classes c
         JOIN courses co ON co.id = c.course_id
         LEFT JOIN enrollments e
           ON e.class_id = c.id AND e.status = 'confirmed'
         ${trainerClause}
         GROUP BY c.id, c.name, c.capacity, c.enrolled_count,
                  c.status, co.name
         ORDER BY c.starts_on DESC, c.id DESC`,
        params,
      );
      return rows.map((row) => ({
        ...row,
        id: String(row.id),
        capacity: Number(row.capacity),
        enrolled_count: Number(row.enrolled_count),
        current_enrollments: Number(row.current_enrollments),
      }));
    },
  };
}
