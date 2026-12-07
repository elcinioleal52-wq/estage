import { createLoginLockedError } from "../services/auth.service.js";

export function createLoginRateLimiter(consumeSourceRequest) {
  return async (request, response, next) => {
    const clientIp = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    try {
      const status = await consumeSourceRequest(clientIp);
      if (status.locked) {
        response.setHeader(
          "Retry-After",
          String(Math.max(1, Math.ceil(status.remaining_ms / 1000))),
        );
        next(createLoginLockedError(status));
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}