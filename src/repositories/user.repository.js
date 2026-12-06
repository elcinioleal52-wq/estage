export function createUserRepository(pool) {
  return {
    async findByEmail(email) {
      const [rows] = await pool.execute(
        `SELECT id, email, password_hash, role, trainer_id, auth_version, is_active
         FROM users WHERE email = ? LIMIT 1`,
        [email],
      );
      return rows[0] ?? null;
    },

    async createAdmin(email, passwordHash) {
      const connection = await pool.getConnection();
      let lockAcquired = false;
      try {
        const [lockRows] = await connection.execute(
          "SELECT GET_LOCK(CONCAT('scf_initial_admin:', DATABASE()), 30) AS acquired",
        );
        lockAcquired = lockRows[0].acquired === 1;
        if (!lockAcquired) {
          throw new Error("Could not acquire initial administrator lock.");
        }

        const [adminRows] = await connection.execute(
          "SELECT id FROM users WHERE role = 'admin' LIMIT 1",
        );
        if (adminRows.length > 0) {
          return null;
        }

        const [result] = await connection.execute(
          "INSERT INTO users (email, password_hash, role) VALUES (?, ?, 'admin')",
          [email, passwordHash],
        );
        return result.insertId;
      } finally {
        try {
          if (lockAcquired) {
            await connection.execute(
              "SELECT RELEASE_LOCK(CONCAT('scf_initial_admin:', DATABASE()))",
            );
          }
        } finally {
          connection.release();
        }
      }
    },
  };
}
