import { ApiError } from "../utils/api-error.js";

export function requireAuth(request, _response, next) {
  if (!request.session?.user) {
    next(new ApiError(401, "AUTHENTICATION_REQUIRED", "Authentication is required."));
    return;
  }
  next();
}

export function requireRoles(...roles) {
  return (request, _response, next) => {
    if (!request.session?.user) {
      next(
        new ApiError(401, "AUTHENTICATION_REQUIRED", "Authentication is required."),
      );
      return;
    }

    if (!roles.includes(request.session.user.role)) {
      next(new ApiError(403, "FORBIDDEN", "You are not allowed to perform this operation."));
      return;
    }
    next();
  };
}
