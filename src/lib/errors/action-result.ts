import { DomainError } from "@/lib/errors/domain-errors";

export interface ActionResult<T = undefined> {
  ok: boolean;
  message?: string;
  error?: string;
  data?: T;
}

export function toActionError<T = undefined>(err: unknown): ActionResult<T> {
  if (err instanceof DomainError) {
    return { ok: false, error: err.message };
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : "Unexpected server error.",
  };
}
