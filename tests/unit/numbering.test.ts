import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DomainError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  formatDocumentNumber,
  generateNextDocumentNumber,
  SEQUENCE_TYPE_CATALOG,
  upsertDocumentSequence,
} from "@/services/numbering.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-admin",
      companyId: "11111111-1111-4111-8111-111111111111",
      fullName: "Admin User",
      email: "admin@transflow.local",
      phone: null,
      role,
      isActive: true,
    },
    company: {
      id: "11111111-1111-4111-8111-111111111111",
      code: "TRANSFLOW",
      name: "PT Transflow",
      legalName: "PT Transflow",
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
    permissions: resolveEffectivePermissions(role),
  };
}

describe("Configurable Document Numbering Engine", () => {
  it("formats standard and custom corporate templates accurately across all 13 document types", () => {
    expect(SEQUENCE_TYPE_CATALOG).toHaveLength(13);

    const sampleDate = new Date("2026-11-29T00:00:00Z");
    expect(
      formatDocumentNumber({
        formatTemplate: "{SEQ:5}/{PREFIX}/TF/{ROMAN_MM}/{YYYY}",
        prefix: "PO",
        sequenceValue: 1,
        paddingLength: 5,
        date: new Date("2026-12-05T00:00:00Z"),
      }),
    ).toBe("00001/PO/TF/XII/2026");

    expect(
      formatDocumentNumber({
        formatTemplate: "{PREFIX}-{YYYY}-{SEQ:5}",
        prefix: "PO",
        sequenceValue: 125,
        paddingLength: 5,
        date: sampleDate,
      }),
    ).toBe("PO-2026-00125");

    expect(
      formatDocumentNumber({
        formatTemplate: "{PREFIX}/{YY}/{MM}/{SEQ}",
        prefix: "INV",
        sequenceValue: 7,
        paddingLength: 4,
        date: sampleDate,
      }),
    ).toBe("INV/26/11/0007");
  });

  it("rejects templates missing {SEQ}, invalid padding, or invalid sequence numbers", () => {
    expect(() =>
      formatDocumentNumber({
        formatTemplate: "{PREFIX}-{YYYY}",
        prefix: "PO",
        sequenceValue: 1,
        paddingLength: 5,
      }),
    ).toThrowError(ValidationError);

    expect(() =>
      formatDocumentNumber({
        formatTemplate: "{PREFIX}-{SEQ:2}",
        prefix: "PO",
        sequenceValue: 1,
        paddingLength: 2,
      }),
    ).toThrowError(ValidationError);

    expect(() =>
      formatDocumentNumber({
        formatTemplate: "{PREFIX}-{SEQ:5}",
        prefix: "PO",
        sequenceValue: 0,
        paddingLength: 5,
      }),
    ).toThrowError(ValidationError);
  });

  it("invokes atomic PostgreSQL generate_document_number RPC scoped to active company", async () => {
    const rpcMock = vi.fn().mockResolvedValue({
      data: "INV-2026-00042",
      error: null,
    });
    const fakeClient = { rpc: rpcMock } as unknown as SupabaseClient;
    const session = makeSession("finance");

    const docNo = await generateNextDocumentNumber(
      fakeClient,
      session,
      "INV",
      "2026-11-29",
    );

    expect(docNo).toBe("INV-2026-00042");
    expect(rpcMock).toHaveBeenCalledWith("generate_document_number", {
      p_company_id: session.company.id,
      p_sequence_type: "INV",
      p_doc_date: "2026-11-29",
    });
  });

  it("throws DomainError if atomic RPC fails", async () => {
    const fakeClient = {
      rpc: vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Tenant mismatch" },
      }),
    } as unknown as SupabaseClient;

    await expect(
      generateNextDocumentNumber(fakeClient, makeSession("sales"), "PO"),
    ).rejects.toThrowError(DomainError);
  });

  it("enforces admin permission on sequence configuration updates and logs to audit_logs", async () => {
    const fakeClient = {} as unknown as SupabaseClient;

    await expect(
      upsertDocumentSequence(fakeClient, makeSession("sales"), {
        sequenceType: "PO",
        fiscalYear: 2026,
        prefix: "PO",
        formatTemplate: "{PREFIX}-{YYYY}-{SEQ:5}",
        paddingLength: 5,
        resetYearly: true,
      }),
    ).rejects.toThrowError(PermissionDeniedError);

    const existingRow = {
      id: "seq-1",
      company_id: "11111111-1111-4111-8111-111111111111",
      sequence_type: "PO",
      fiscal_year: 2026,
      prefix: "PO",
      format_template: "{PREFIX}-{YYYY}-{SEQ:5}",
      padding_length: 5,
      reset_yearly: true,
      last_value: 25,
      updated_at: "2026-11-29T00:00:00Z",
    };

    const updatedRow = {
      ...existingRow,
      format_template: "{PREFIX}/{YYYY}/{MM}/{SEQ:6}",
      padding_length: 6,
    };

    const auditInsertPayloads: unknown[] = [];

    const mockSupabase = {
      from: vi.fn((table: string) => {
        if (table === "document_sequences") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: existingRow, error: null }),
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => {
              // Ensure last_value is never reset/overwritten during format update
              expect(payload.last_value).toBeUndefined();
              return {
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      single: async () => ({ data: updatedRow, error: null }),
                    }),
                  }),
                }),
              };
            },
          };
        }

        if (table === "audit_logs") {
          return {
            insert: (payload: unknown) => {
              auditInsertPayloads.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: "audit-1",
                      company_id: existingRow.company_id,
                      actor_id: "user-admin",
                      actor_name_snapshot: "Admin User",
                      actor_role_snapshot: "admin",
                      entity_type: "document_sequence",
                      entity_id: "seq-1",
                      entity_number: "PO-2026",
                      purchase_order_id: null,
                      action: "sequence.updated",
                      old_values: null,
                      new_values: null,
                      reason: null,
                      metadata: {},
                      created_at: "2026-11-29T00:00:00Z",
                    },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table ${table}`);
      }),
    } as unknown as SupabaseClient;

    const saved = await upsertDocumentSequence(mockSupabase, makeSession("admin"), {
      sequenceType: "PO",
      fiscalYear: 2026,
      prefix: "po",
      formatTemplate: "{PREFIX}/{YYYY}/{MM}/{SEQ:6}",
      paddingLength: 6,
      resetYearly: true,
    });

    expect(saved.lastValue).toBe(25);
    expect(saved.paddingLength).toBe(6);
    expect(auditInsertPayloads).toHaveLength(1);
  });
});
