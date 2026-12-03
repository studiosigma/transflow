import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PermissionDeniedError } from "@/lib/errors/domain-errors";
import { listAuditLogs } from "@/services/audit.service";
import type { UserSessionContext } from "@/types/domain";

function makeSession(
  role: "admin" | "sales" | "finance" | "warehouse",
): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: "comp-1",
      fullName: `Test ${role}`,
      email: `${role}@transflow.local`,
      phone: null,
      role,
      isActive: true,
    },
    company: {
      id: "comp-1",
      code: "TF",
      name: "Transflow Corp",
      legalName: "PT Transflow Indonesia",
      npwp: null,
      nib: null,
      address: null,
      city: null,
      province: null,
      postalCode: null,
      phone: null,
      email: null,
      website: null,
      defaultCurrency: "IDR",
      bankAccounts: [],
      isActive: true,
    },
    permissions: new Set(),
  };
}

function createMockSupabase(rows: Record<string, unknown>[]) {
  const filters: Array<{ op: string; col: string; val: unknown }> = [];
  const chain = {
    select: () => chain,
    eq: (col: string, val: unknown) => {
      filters.push({ op: "eq", col, val });
      return chain;
    },
    gte: (col: string, val: unknown) => {
      filters.push({ op: "gte", col, val });
      return chain;
    },
    lte: (col: string, val: unknown) => {
      filters.push({ op: "lte", col, val });
      return chain;
    },
    order: () => chain,
    limit: () => chain,
    returns: async () => {
      let result = [...rows];
      for (const f of filters) {
        if (f.op === "eq") {
          result = result.filter((r) => r[f.col] === f.val);
        } else if (f.op === "gte") {
          result = result.filter(
            (r) => String(r[f.col]) >= String(f.val),
          );
        } else if (f.op === "lte") {
          result = result.filter(
            (r) => String(r[f.col]) <= String(f.val),
          );
        }
      }
      return { data: result, error: null };
    },
  };

  return {
    from: () => chain,
  } as unknown as SupabaseClient;
}

describe("Phase 16 — Audit Logs & Compliance Viewer", () => {
  const sampleRows = [
    {
      id: "aud-1",
      company_id: "comp-1",
      actor_id: "u-1",
      actor_name_snapshot: "Siti Finance",
      actor_role_snapshot: "finance",
      entity_type: "invoice",
      entity_id: "inv-1",
      entity_number: "INV-2026-0001",
      purchase_order_id: "po-1",
      action: "invoice_issued",
      old_values: { status: "draft" },
      new_values: { status: "issued" },
      reason: "Approved after BAST",
      metadata: { ip: "127.0.0.1" },
      created_at: "2026-05-10T10:00:00.000Z",
    },
    {
      id: "aud-2",
      company_id: "comp-1",
      actor_id: "u-2",
      actor_name_snapshot: "Andi Admin",
      actor_role_snapshot: "admin",
      entity_type: "purchase_order",
      entity_id: "po-1",
      entity_number: "PO-2026-0001",
      purchase_order_id: "po-1",
      action: "po_cancelled",
      old_values: { status: "confirmed" },
      new_values: { status: "cancelled" },
      reason: "Customer requested revision",
      metadata: {},
      created_at: "2026-05-12T11:00:00.000Z",
    },
  ];

  it("queries and filters audit logs by entityType, actorRole, date range, and search", async () => {
    const supabase = createMockSupabase(sampleRows);

    const bySearch = await listAuditLogs(supabase, makeSession("admin"), {
      entityType: "invoice",
      actorRole: "finance",
      dateFrom: "2026-05-09",
      dateTo: "2026-05-11",
      search: "BAST",
    });

    expect(bySearch).toHaveLength(1);
    expect(bySearch[0]?.entityNumber).toBe("INV-2026-0001");
    expect(bySearch[0]?.oldValues).toEqual({ status: "draft" });
    expect(bySearch[0]?.newValues).toEqual({ status: "issued" });
  });

  it("allows finance and blocks sales/warehouse from reading audit logs", async () => {
    const supabase = createMockSupabase(sampleRows);

    const financeEntries = await listAuditLogs(
      supabase,
      makeSession("finance"),
    );
    expect(financeEntries).toHaveLength(2);

    await expect(
      listAuditLogs(supabase, makeSession("sales")),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    await expect(
      listAuditLogs(supabase, makeSession("warehouse")),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
  });
});
