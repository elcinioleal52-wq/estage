import { ApiError } from "../utils/api-error.js";

export function validate(schema, source = "body") {
  return (request, _response, next) => {
    const result = schema.safeParse(request[source]);
    if (!result.success) {
      next(
        new ApiError(
          400,
          "VALIDATION_ERROR",
          "The request contains invalid data.",
          result.error.issues.map((issue) => ({
            path: issue.path.join("."),
            message: issue.message,
          })),
        ),
      );
      return;
    }
    if (source === "body") {
      request.body = result.data;
    } else {
      request.validated ??= {};
      request.validated[source] = result.data;
    }
    next();
  };
}
