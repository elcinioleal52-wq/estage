import { ApiError } from "../utils/api-error.js";

function destroySession(request) {
  return new Promise((resolve) => {
    request.session.destroy(() => resolve());
  });
}

export function requireAuth(pool) {
  return async (request, _response, next) => {
    if (!request.session?.user) {
      next(new ApiError(401, "AUTHENTICATION_REQUIRED", "Authentication is required."));
      return;
    }
    const sessionUser = request.session.user;
    try {
      const [rows] = await pool.execute(
        `SELECT id, email, role, trainer_id, auth_version, is_active
         FROM users WHERE id = ? LIMIT 1`,
        [sessionUser.id],
      );
      const user = rows[0];
      if (
        !user ||
        !user.is_active ||
        !Number.isInteger(sessionUser.authVersion) ||
        Number(sessionUser.authVersion) !== Number(user.auth_version)
      ) {
        await destroySession(request);
        next(new ApiError(401, "AUTHENTICATION_REQUIRED", "The session is no longer valid."));
        return;
      }
      if (user.role !== sessionUser.role) {
        await destroySession(request);
        next(new ApiError(401, "AUTHENTICATION_REQUIRED", "The session is no longer valid."));
        return;
      }
      request.authUser = {
        id: String(user.id),
        email: user.email,
        role: user.role,
        trainerId: user.trainer_id == null ? null : String(user.trainer_id),
        authVersion: Number(user.auth_version),
      };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function requireRoles(pool, ...roles) {
  const authenticate = requireAuth(pool);
  return (request, response, next) => {
    authenticate(request, response, (error) => {
      if (error) {
        next(error);
        return;
      }
      if (!roles.includes(request.authUser.role)) {
        next(new ApiError(403, "FORBIDDEN", "You are not allowed to perform this operation."));
        return;
      }
      next();
    });
  };
}
