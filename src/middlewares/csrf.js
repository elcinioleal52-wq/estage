import { randomBytes, timingSafeEqual } from "node:crypto";
import { ApiError } from "../utils/api-error.js";

const unsafeMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function issueCsrfToken(request, response, next) {
  if (!request.session.csrfToken) {
    request.session.csrfToken = randomBytes(32).toString("base64url");
  }

  request.session.save((error) => {
    if (error) {
      next(error);
      return;
    }
    response.status(200).json({ csrfToken: request.session.csrfToken });
  });
}

export function csrfProtection(request, _response, next) {
  if (
    request.method === "POST" &&
    request.path === "/api/auth/login-status"
  ) {
    next();
    return;
  }

  if (!unsafeMethods.has(request.method)) {
    next();
    return;
  }

  const expected = request.session?.csrfToken;
  const supplied = request.get("x-csrf-token");
  if (
    typeof expected !== "string" ||
    typeof supplied !== "string" ||
    Buffer.byteLength(expected) !== Buffer.byteLength(supplied) ||
    !timingSafeEqual(Buffer.from(expected), Buffer.from(supplied))
  ) {
    next(new ApiError(403, "CSRF_TOKEN_INVALID", "A valid CSRF token is required."));
    return;
  }
  next();
}
