import { ApiError } from "../utils/api-error.js";

export function createLoginRateLimiter({
  limit = 10,
  windowMs = 15 * 60 * 1000,
  maxEntries = 10_000,
  now = Date.now,
} = {}) {
  const attempts = new Map();

  function prune(currentTime) {
    for (const [key, bucket] of attempts) {
      if (bucket.resetAt <= currentTime) attempts.delete(key);
    }
    while (attempts.size >= maxEntries) {
      attempts.delete(attempts.keys().next().value);
    }
  }

  return (request, response, next) => {
    const currentTime = now();
    const clientIp = request.ip ?? request.socket?.remoteAddress ?? "unknown";
    let bucket = attempts.get(clientIp);

    if (!bucket || bucket.resetAt <= currentTime) {
      if (attempts.size >= maxEntries) prune(currentTime);
      bucket = { count: 1, resetAt: currentTime + windowMs };
      attempts.set(clientIp, bucket);
      next();
      return;
    }

    if (bucket.count >= limit) {
      response.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((bucket.resetAt - currentTime) / 1000))),
      );
      next(new ApiError(
        429,
        "LOGIN_RATE_LIMITED",
        "Too many login attempts. Please try again later.",
      ));
      return;
    }

    bucket.count += 1;
    next();
  };
}