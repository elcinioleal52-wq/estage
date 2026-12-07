import { randomBytes } from "node:crypto";
import { createAuthService } from "../services/auth.service.js";

function regenerateSession(request) {
  return new Promise((resolve, reject) => {
    request.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

function saveSession(request) {
  return new Promise((resolve, reject) => {
    request.session.save((error) => (error ? reject(error) : resolve()));
  });
}

function destroySession(request) {
  return new Promise((resolve, reject) => {
    request.session.destroy((error) => (error ? reject(error) : resolve()));
  });
}

export function createAuthController(pool, cookieName, secureCookie, authOptions) {
  const auth = createAuthService(pool, authOptions);

  return {
    consumeLoginRequest: (sourceIp) => auth.consumeSourceRequest(sourceIp),

    login: async (request, response) => {
      const user = await auth.authenticate(
        request.body.email,
        request.body.password,
        request.ip ?? request.socket?.remoteAddress ?? "unknown",
      );
      await regenerateSession(request);
      request.session.user = user;
      request.session.csrfToken = randomBytes(32).toString("base64url");
      await saveSession(request);
      response.status(200).json({ user, csrfToken: request.session.csrfToken });
    },

    loginStatus: async (request, response) => {
      const status = await auth.getLoginStatus(
        request.body.email,
        request.ip ?? request.socket?.remoteAddress ?? "unknown",
      );
      response.status(200).json(status);
    },

    logout: async (request, response) => {
      await destroySession(request);
      response.clearCookie(cookieName, {
        httpOnly: true,
        sameSite: "lax",
        secure: secureCookie,
        path: "/",
      });
      response.status(204).end();
    },

    me: (request, response) => {
      response.status(200).json({ user: request.authUser });
    },
  };
}
