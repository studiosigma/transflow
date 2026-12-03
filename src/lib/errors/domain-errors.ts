/**
 * Typed domain errors ensuring business rule violations never fail silently.
 */
export class DomainError extends Error {
  readonly code: string;
  readonly httpStatus: number;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    code = "DOMAIN_ERROR",
    httpStatus = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "VALIDATION_ERROR", 400, details);
  }
}

export class PermissionDeniedError extends DomainError {
  constructor(
    message = "You do not have permission to perform this action.",
    details?: Record<string, unknown>,
  ) {
    super(message, "PERMISSION_DENIED", 403, details);
  }
}

export class NotFoundError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "NOT_FOUND", 404, details);
  }
}

export class QuantityExceededError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "QUANTITY_EXCEEDED", 409, details);
  }
}

export class ImmutableDocumentError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "IMMUTABLE_DOCUMENT", 409, details);
  }
}

export class DocumentStateError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "INVALID_DOCUMENT_STATE", 409, details);
  }
}

export class TransactionMismatchError extends DomainError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, "TRANSACTION_MISMATCH", 422, details);
  }
}
