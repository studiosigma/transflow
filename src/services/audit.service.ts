import type { SupabaseClient } from "@supabase/supabase-js";
import { assertRole } from "@/lib/auth/permissions";
import { DomainError, ValidationError } from "@/lib/errors/domain-errors";
import type { AuditLogEntry, UserSessionContext } from "@/types/domain";

export interface RecordAuditLogInput {
  entityType: string;
  entityId: string;
  entityNumber?: string | null;
  purchaseOrderId?: string | null;
  action: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  reason?: string | null;
  metadata?: Record<string, unknown>;
}

export interface ListAuditLogsFilter {
  entityType?: string;
  entityId?: string;
  purchaseOrderId?: string;
  action?: string;
  actorRole?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
}

interface RawAuditLogRow {
  id: string;
  company_id: string;
  actor_id: string | null;
  actor_name_snapshot: string;
  actor_role_snapshot: string;
  entity_type: string;
  entity_id: string;
  entity_number: string | null;
  purchase_order_id: string | null;
  action: string;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

function mapAuditRow(row: RawAuditLogRow): AuditLogEntry {
  return {
    id: row.id,
    companyId: row.company_id,
    actorId: row.actor_id,
    actorNameSnapshot: row.actor_name_snapshot,
    actorRoleSnapshot: row.actor_role_snapshot,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityNumber: row.entity_number,
    purchaseOrderId: row.purchase_order_id,
    action: row.action,
    oldValues: row.old_values,
    newValues: row.new_values,
    reason: row.reason,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

/**
 * Appends an immutable audit trail entry scoped to the active company.
 */
export async function recordAuditLog(
  supabase: SupabaseClient,
  session: UserSessionContext,
  input: RecordAuditLogInput,
): Promise<AuditLogEntry> {
  if (!input.entityType.trim() || !input.entityId.trim() || !input.action.trim()) {
    throw new ValidationError(
      "entityType, entityId, and action are required for audit logging.",
    );
  }

  const { data, error } = await supabase
    .from("audit_logs")
    .insert({
      company_id: session.company.id,
      actor_id: session.user.id,
      actor_name_snapshot: session.user.fullName,
      actor_role_snapshot: session.user.role,
      entity_type: input.entityType.trim(),
      entity_id: input.entityId,
      entity_number: input.entityNumber ?? null,
      purchase_order_id: input.purchaseOrderId ?? null,
      action: input.action.trim(),
      old_values: input.oldValues ?? null,
      new_values: input.newValues ?? null,
      reason: input.reason ?? null,
      metadata: input.metadata ?? {},
    })
    .select("*")
    .single<RawAuditLogRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to write immutable audit log: ${error?.message ?? "unknown error"}`,
      "AUDIT_WRITE_FAILED",
      500,
    );
  }

  return mapAuditRow(data);
}

/**
 * Queries immutable audit log entries for Admin and Finance users.
 */
export async function listAuditLogs(
  supabase: SupabaseClient,
  session: UserSessionContext,
  filters: ListAuditLogsFilter = {},
): Promise<AuditLogEntry[]> {
  assertRole(session, ["admin", "finance"]);

  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);
  let query = supabase
    .from("audit_logs")
    .select("*")
    .eq("company_id", session.company.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (filters.entityType) {
    query = query.eq("entity_type", filters.entityType);
  }
  if (filters.entityId) {
    query = query.eq("entity_id", filters.entityId);
  }
  if (filters.purchaseOrderId) {
    query = query.eq("purchase_order_id", filters.purchaseOrderId);
  }
  if (filters.action) {
    query = query.eq("action", filters.action);
  }
  if (filters.actorRole) {
    query = query.eq("actor_role_snapshot", filters.actorRole);
  }
  if (filters.dateFrom) {
    query = query.gte("created_at", `${filters.dateFrom}T00:00:00.000Z`);
  }
  if (filters.dateTo) {
    query = query.lte("created_at", `${filters.dateTo}T23:59:59.999Z`);
  }

  const { data, error } = await query.returns<RawAuditLogRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load audit logs: ${error.message}`,
      "AUDIT_READ_FAILED",
      500,
    );
  }

  let mapped = (data ?? []).map(mapAuditRow);
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    mapped = mapped.filter(
      (entry) =>
        entry.actorNameSnapshot.toLowerCase().includes(q) ||
        entry.entityType.toLowerCase().includes(q) ||
        (entry.entityNumber?.toLowerCase().includes(q) ?? false) ||
        entry.action.toLowerCase().includes(q) ||
        (entry.reason?.toLowerCase().includes(q) ?? false),
    );
  }

  return mapped;
}
