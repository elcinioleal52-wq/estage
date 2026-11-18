function keyWhere(definition, keyValues) {
  return {
    sql: definition.keyFields.map((field) => `\`${field}\` = ?`).join(" AND "),
    values: definition.keyFields.map((field) => keyValues[field]),
  };
}

export function createResourceRepository(pool, definition) {
  return {
    async list({ limit, offset, search, ...filters }) {
      const clauses = [];
      const values = [];

      for (const [field, value] of Object.entries(filters)) {
        if (value !== undefined) {
          clauses.push(`\`${field}\` = ?`);
          values.push(value);
        }
      }

      if (search && definition.searchFields.length > 0) {
        clauses.push(
          `(${definition.searchFields
            .map((field) => `\`${field}\` LIKE ?`)
            .join(" OR ")})`,
        );
        values.push(...definition.searchFields.map(() => `%${search}%`));
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const [rows, countRows] = await Promise.all([
        pool.execute(
          `SELECT * FROM \`${definition.table}\` ${where}
           ORDER BY ${definition.orderBy.map((field) => `\`${field}\``).join(", ")}
           LIMIT ? OFFSET ?`,
          [...values, limit, offset],
        ),
        pool.execute(
          `SELECT COUNT(*) AS total FROM \`${definition.table}\` ${where}`,
          values,
        ),
      ]);

      return {
        data: rows[0],
        pagination: {
          limit,
          offset,
          total: Number(countRows[0][0].total),
        },
      };
    },

    async get(keyValues) {
      const where = keyWhere(definition, keyValues);
      const [rows] = await pool.execute(
        `SELECT * FROM \`${definition.table}\` WHERE ${where.sql} LIMIT 1`,
        where.values,
      );
      return rows[0] ?? null;
    },

    async create(data) {
      const fields = Object.keys(data);
      const placeholders = fields.map(() => "?").join(", ");
      const [result] = await pool.execute(
        `INSERT INTO \`${definition.table}\`
          (${fields.map((field) => `\`${field}\``).join(", ")})
         VALUES (${placeholders})`,
        fields.map((field) => data[field]),
      );

      const keyValues = Object.fromEntries(
        definition.keyFields.map((field) => [
          field,
          data[field] ?? result.insertId,
        ]),
      );
      return this.get(keyValues);
    },

    async update(keyValues, data) {
      const fields = Object.keys(data).filter(
        (field) => !definition.keyFields.includes(field),
      );
      if (fields.length > 0) {
        const where = keyWhere(definition, keyValues);
        await pool.execute(
          `UPDATE \`${definition.table}\`
           SET ${fields.map((field) => `\`${field}\` = ?`).join(", ")}
           WHERE ${where.sql}`,
          [...fields.map((field) => data[field]), ...where.values],
        );
      }
      return this.get(keyValues);
    },

    async delete(keyValues) {
      const where = keyWhere(definition, keyValues);
      const [result] = await pool.execute(
        `DELETE FROM \`${definition.table}\` WHERE ${where.sql}`,
        where.values,
      );
      return result.affectedRows > 0;
    },
  };
}
