export function errorHandler(error, request, response, _next) {
  if (response.headersSent) {
    return;
  }

  const routePath = Array.isArray(request.route?.path)
    ? request.route.path.join("|")
    : request.route?.path;
  const endpointPath = request.path?.replace(/\/\d+(?=\/|$)/g, "/:id");
  const endpoint =
    endpointPath ?? `${request.baseUrl ?? ""}${routePath ?? ""}`;
  const missingColumnMatch =
    error.code === "ER_BAD_FIELD_ERROR"
      ? error.message?.match(/Unknown column '([^']+)'/)
      : null;
  const missingColumn = missingColumnMatch?.[1];
  const columnParts = missingColumn?.split(".");
  const isInvalidJson = error.type === "entity.parse.failed";
  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status < 600
      ? error.status
      : 500;

  if (status === 500) {
    const safeMessage = error.code === "ER_DUP_ENTRY"
      ? "Duplicate entry."
      : error.message;
    console.error(
      JSON.stringify({
        message: "Unhandled application error.",
        requestId: request.id,
        operation: `${request.method ?? "UNKNOWN"} ${endpoint || "unknown endpoint"}`,
        code: error.code,
        errno: error.errno,
        sqlState: error.sqlState,
        error:
          error.code === "ER_BAD_FIELD_ERROR"
            ? error.message
            : safeMessage,
        ...(missingColumn
          ? {
              missingColumn,
              ...(columnParts.length > 1
                ? {
                    tableOrAlias: columnParts.at(-2),
                    columnName: columnParts.at(-1),
                  }
                : { columnName: missingColumn }),
            }
          : {}),
      }),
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
