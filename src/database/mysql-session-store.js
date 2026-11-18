import session from "express-session";

export class MySqlSessionStore extends session.Store {
  constructor(pool) {
    super();
    this.pool = pool;
  }

  get(sessionId, callback) {
    this.pool
      .execute(
        "SELECT expires_at, session_data FROM sessions WHERE session_id = ?",
        [sessionId],
      )
      .then(async ([rows]) => {
        const row = rows[0];
        if (!row) {
          callback(null, null);
          return;
        }

        if (new Date(row.expires_at).getTime() <= Date.now()) {
          await this.destroy(sessionId, (error) => {
            if (error) callback(error);
            else callback(null, null);
          });
          return;
        }

        callback(null, JSON.parse(row.session_data));
      })
      .catch(callback);
  }

  set(sessionId, session, callback = () => {}) {
    const expiresAt = session.cookie?.expires
      ? new Date(session.cookie.expires)
      : new Date(Date.now() + (session.cookie?.maxAge ?? 86_400_000));

    this.pool
      .execute(
        `INSERT INTO sessions (session_id, expires_at, session_data)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           expires_at = VALUES(expires_at),
           session_data = VALUES(session_data)`,
        [sessionId, expiresAt, JSON.stringify(session)],
      )
      .then(() => callback(null))
      .catch(callback);
  }

  touch(sessionId, session, callback = () => {}) {
    const expiresAt = session.cookie?.expires
      ? new Date(session.cookie.expires)
      : new Date(Date.now() + (session.cookie?.maxAge ?? 86_400_000));

    this.pool
      .execute("UPDATE sessions SET expires_at = ? WHERE session_id = ?", [
        expiresAt,
        sessionId,
      ])
      .then(() => callback(null))
      .catch(callback);
  }

  destroy(sessionId, callback = () => {}) {
    this.pool
      .execute("DELETE FROM sessions WHERE session_id = ?", [sessionId])
      .then(() => callback(null))
      .catch(callback);
  }

  async cleanupExpired() {
    await this.pool.execute(
      "DELETE FROM sessions WHERE expires_at <= CURRENT_TIMESTAMP(3)",
    );
  }
}
