export function createUserManagementRepository(pool) {
  return {
    async list({ limit, offset, search, role, is_active }) {
      const clauses = [];
      const values = [];
      if (role) {
        clauses.push("u.role = ?");
        values.push(role);
      }
      if (is_active !== undefined) {
        clauses.push("u.is_active = ?");
        values.push(is_active ? 1 : 0);
      }
      if (search) {
        clauses.push("(u.email LIKE ? OR t.first_name LIKE ? OR t.last_name LIKE ?)");
        values.push(`%${search}%`, `%${search}%`, `%${search}%`);
      }
      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const [rows] = await pool.execute(
        `SELECT u.id, u.email, u.role, u.trainer_id,
                u.is_active, u.auth_version, u.created_at, u.updated_at,
                CONCAT_WS(' ', t.first_name, t.last_name) AS trainer_name
         FROM users u
         LEFT JOIN trainers t ON t.id = u.trainer_id
         ${where}
         ORDER BY u.id DESC
         LIMIT ? OFFSET ?`,
        [...values, limit, offset],
      );
      const [countRows] = await pool.execute(
        `SELECT COUNT(*) AS total
         FROM users u
         LEFT JOIN trainers t ON t.id = u.trainer_id
         ${where}`,
        values,
      );
      return {
        data: rows.map((row) => ({
          ...row,
          id: String(row.id),
          trainer_id: row.trainer_id == null ? null : String(row.trainer_id),
          is_active: Boolean(row.is_active),
        })),
        pagination: {
          limit,
          offset,
          total: Number(countRows[0].total),
        },
      };
    },

    async get(id) {
      const [rows] = await pool.execute(
        `SELECT u.id, u.email, u.role, u.trainer_id,
                u.is_active, u.auth_version, u.created_at, u.updated_at,
                CONCAT_WS(' ', t.first_name, t.last_name) AS trainer_name
         FROM users u
         LEFT JOIN trainers t ON t.id = u.trainer_id
         WHERE u.id = ? LIMIT 1`,
        [id],
      );
      if (!rows[0]) return null;
      return {
        ...rows[0],
        id: String(rows[0].id),
        trainer_id: rows[0].trainer_id == null ? null : String(rows[0].trainer_id),
        is_active: Boolean(rows[0].is_active),
      };
    },

    async create(data) {
      const [result] = await pool.execute(
        `INSERT INTO users (email, password_hash, role, trainer_id, is_active)
         VALUES (?, ?, ?, ?, ?)`,
        [
          data.email,
          data.passwordHash,
          data.role,
          data.trainer_id ?? null,
          data.is_active === false ? 0 : 1,
        ],
      );
      return this.get(result.insertId);
    },

    async update(id, data) {
      const fields = [];
      const values = [];
      const invalidatesSession =
        data.passwordHash !== undefined ||
        data.is_active === false ||
        data.role !== undefined;
      if (data.email !== undefined) {
        fields.push("email = ?");
        values.push(data.email);
      }
      if (data.passwordHash !== undefined) {
        fields.push("password_hash = ?");
        values.push(data.passwordHash);
      }
      if (data.role !== undefined) {
        fields.push("role = ?");
        values.push(data.role);
      }
      if (data.trainer_id !== undefined) {
        fields.push("trainer_id = ?");
        values.push(data.trainer_id);
      }
      if (data.is_active !== undefined) {
        fields.push("is_active = ?");
        values.push(data.is_active ? 1 : 0);
      }
      if (fields.length) {
        if (invalidatesSession) {
          fields.push("auth_version = auth_version + 1");
        }
        await pool.execute(
          `UPDATE users SET ${fields.join(", ")} WHERE id = ?`,
          [...values, id],
        );
      }
      return this.get(id);
    },
  };
}
