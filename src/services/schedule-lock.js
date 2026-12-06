import { ApiError } from "../utils/api-error.js";

const LOCK_NAME = "estage:session-room-reservations";

export async function acquireScheduleLock(pool) {
  const connection = await pool.getConnection();
  try {
    const [rows] = await connection.execute("SELECT GET_LOCK(?, 30) AS acquired", [LOCK_NAME]);
    if (Number(rows[0]?.acquired) !== 1) {
      throw new ApiError(503, "SCHEDULE_LOCK_TIMEOUT", "Não foi possível reservar o calendário. Tente novamente.");
    }
    let released = false;
    const destroy = () => {
      if (released) return;
      released = true;
      connection.destroy();
    };
    return {
      connection,
      destroy,
      async release() {
        if (released) return;
        released = true;
        try {
          await connection.execute("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
          connection.release();
        } catch (error) {
          // A failed RELEASE_LOCK may leave the server-side lock owned by this
          // session. Destroying the session guarantees MariaDB releases it.
          connection.destroy();
          throw error;
        }
      },
    };
  } catch (error) {
    // GET_LOCK may have succeeded on the server even if the client did not
    // receive a usable response. Never return that session to the pool.
    connection.destroy();
    throw error;
  }
}

export { LOCK_NAME as scheduleLockName };
