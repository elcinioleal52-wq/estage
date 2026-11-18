export function createDashboardRepository(pool) {
  return {
    async summary() {
      const queries = [
        ["courses", "SELECT COUNT(*) AS total FROM courses"],
        ["trainers", "SELECT COUNT(*) AS total FROM trainers"],
        ["students", "SELECT COUNT(*) AS total FROM students"],
        ["classes", "SELECT COUNT(*) AS total FROM classes"],
        [
          "enrollments",
          "SELECT COUNT(*) AS total FROM enrollments WHERE status = 'enrolled'",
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

    async classDistribution() {
      const [rows] = await pool.execute(
        `SELECT c.id, c.name, c.capacity, c.enrolled_count,
                c.status, co.name AS course_name,
                COUNT(e.id) AS current_enrollments
         FROM classes c
         JOIN courses co ON co.id = c.course_id
         LEFT JOIN enrollments e
           ON e.class_id = c.id AND e.status = 'enrolled'
         GROUP BY c.id, c.name, c.capacity, c.enrolled_count,
                  c.status, co.name
         ORDER BY c.starts_on DESC, c.id DESC`,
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
