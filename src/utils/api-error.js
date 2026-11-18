export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function mapDatabaseError(error) {
  if (error.code === "ER_DUP_ENTRY") {
    return new ApiError(409, "CONFLICT", "A record with these values already exists.");
  }
  if (
    error.code === "ER_NO_REFERENCED_ROW_2" ||
    error.code === "ER_ROW_IS_REFERENCED_2"
  ) {
    return new ApiError(
      409,
      "REFERENCE_CONFLICT",
      "The requested operation conflicts with related records.",
    );
  }
  if (
    error.code === "ER_SIGNAL_EXCEPTION" ||
    error.sqlState === "45000" ||
    error.code === "ER_CHECK_CONSTRAINT_VIOLATED" ||
    error.code === "ER_CONSTRAINT_FAILED" ||
    error.errno === 4025
  ) {
    return new ApiError(
      409,
      "BUSINESS_RULE_VIOLATION",
      "The requested operation violates an academic rule.",
    );
  }
  return error;
}
