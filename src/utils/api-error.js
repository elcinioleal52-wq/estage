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
    return new ApiError(409, "CONFLICT", "Já existe um registo com estes dados.");
  }
  if (error.code === "ER_ROW_IS_REFERENCED_2") {
    return new ApiError(
      409,
      "REFERENCE_CONFLICT",
      "Não é possível eliminar este registo porque existem registos dependentes. Os dados associados foram preservados.",
    );
  }
  if (error.code === "ER_NO_REFERENCED_ROW_2") {
    return new ApiError(
      409,
      "INVALID_REFERENCE",
      "A referência selecionada não existe ou já não está disponível.",
    );
  }
  if (
    error.code === "ER_SIGNAL_EXCEPTION" ||
    error.sqlState === "45000" ||
    error.code === "ER_CHECK_CONSTRAINT_VIOLATED" ||
    error.code === "ER_CONSTRAINT_FAILED" ||
    error.errno === 4025
  ) {
    if (typeof error.message === "string") {
      if (error.message.includes("archived class or inactive course")) {
        return new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          "Não é possível criar ou alterar registos académicos numa turma arquivada ou de um curso desativado.",
        );
      }
      if (error.message.includes("active course")) {
        return new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          "Não é possível criar uma turma para um curso desativado.",
        );
      }
      if (error.message.includes("active student")) {
        return new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          "Não é possível criar uma inscrição para um formando desativado.",
        );
      }
      if (error.message.includes("active trainer")) {
        return new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          "Não é possível criar uma atribuição académica para um formador desativado.",
        );
      }
      if (error.message.includes("Curriculum modules require an active course")) {
        return new ApiError(
          409,
          "RELATED_RECORD_INACTIVE",
          "Não é possível alterar o plano curricular de um curso arquivado.",
        );
      }
      if (error.message.includes("Room schedule conflict")) {
        return new ApiError(409, "ROOM_SCHEDULE_CONFLICT", "A sala já está reservada durante este horário.");
      }
      if (error.message.includes("institutional shift")) {
        return new ApiError(400, "INVALID_SHIFT", "A sessão tem de decorrer integralmente num turno institucional.");
      }
      if (error.message.includes("Lesson room")) {
        return new ApiError(409, "INVALID_ROOM", "A sala selecionada não existe ou está inativa.");
      }
      if (error.message.includes("Calculated enrollment plan exceeds")) {
        return new ApiError(
          409,
          "FINANCIAL_AMOUNT_EXCEEDS_LIMIT",
          "O plano calculado excede o valor máximo suportado pelo registo financeiro.",
        );
      }
      if (error.message.includes("Enrollment requires a configured class price")) {
        return new ApiError(
          409,
          "FINANCIAL_PRICE_REQUIRED",
          "A inscrição requer um preço de turma configurado.",
        );
      }
      if (error.message.includes("Confirmed enrollment financial plans are frozen")) {
        return new ApiError(
          409,
          "FINANCIAL_PLAN_FROZEN",
          "O plano financeiro está congelado após a confirmação da inscrição.",
        );
      }
      if (/financial|payment|receipt/i.test(error.message)) {
        return new ApiError(
          409,
          "FINANCIAL_RULE_VIOLATION",
          "A operação viola uma regra de integridade financeira.",
        );
      }
    }
    if (typeof error.message === "string" && (
      error.message.includes("administrator") ||
      error.message.includes("institution_staff") ||
      error.message.includes("trainer account") ||
      error.message.includes("Only trainer")
    )) {
      return new ApiError(
        409,
        "ACCOUNT_POLICY_VIOLATION",
        error.message,
      );
    }
    return new ApiError(
      409,
      "BUSINESS_RULE_VIOLATION",
      "A operação solicitada viola uma regra académica.",
    );
  }
  return error;
}
