export function errorHandler(error, _request, response, _next) {
  if (response.headersSent) {
    return;
  }

  const isInvalidJson = error.type === "entity.parse.failed";
  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status
      : 500;

  if (status === 500) {
    console.error(
      `Unhandled application error${error.code ? ` (${error.code})` : ""}.`,
    );
  }

  const errorResponse = {
    error: {
      code:
        isInvalidJson
          ? "INVALID_JSON"
          : status === 500
          ? "INTERNAL_SERVER_ERROR"
          : error.code ?? "REQUEST_ERROR",
      message: isInvalidJson
        ? "The request body must contain valid JSON."
        : status === 500
          ? "An unexpected error occurred."
          : error.message,
    },
  };
  if (Array.isArray(error.details)) {
    errorResponse.error.details = error.details;
  }
  response.status(status).json(errorResponse);
}
