import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { resolveEffectivePermissions } from "@/lib/auth/permissions";
import {
  DomainError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  buildTenantStoragePath,
  createDocumentSignedDownloadUrl,
  MAX_DOCUMENT_SIZE_BYTES,
  uploadDocumentRecord,
} from "@/services/storage.service";
import type { UserRole, UserSessionContext } from "@/types/domain";

const COMPANY_ID = "11111111-1111-4111-8111-111111111111";

function makeSession(role: UserRole): UserSessionContext {
  return {
    user: {
      id: "user-1",
      companyId: COMPANY_ID,
      fullName: "User",
      email: "user@transflow.local",
      phone: null,
      role,
      isActive: true,
    },
    company: {
      id: COMPANY_ID,
      code: "TF",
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

describe("Tenant-Safe Object Storage & Document Registry", () => {
  it("builds tenant-scoped storage paths and strips path traversal characters", () => {
    const path = buildTenantStoragePath(
      COMPANY_ID,
      "customer",
      "cust-123",
      "../../npwp & skt.pdf",
    );

    expect(path.startsWith(`${COMPANY_ID}/customer/cust-123/`)).toBe(true);
    expect(path).not.toContain("..");
  });

  it("rejects empty files, oversized files, and disallowed MIME types", async () => {
    const fakeClient = {} as unknown as SupabaseClient;
    const session = makeSession("sales");

    await expect(
      uploadDocumentRecord(fakeClient, fakeClient, session, {
        documentType: "other",
        referenceType: "customer",
        referenceId: "cust-1",
        fileName: "empty.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array(0),
      }),
    ).rejects.toThrowError(ValidationError);

    await expect(
      uploadDocumentRecord(fakeClient, fakeClient, session, {
        documentType: "other",
        referenceType: "customer",
        referenceId: "cust-1",
        fileName: "huge.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array(MAX_DOCUMENT_SIZE_BYTES + 1),
      }),
    ).rejects.toThrowError(ValidationError);

    await expect(
      uploadDocumentRecord(fakeClient, fakeClient, session, {
        documentType: "other",
        referenceType: "customer",
        referenceId: "cust-1",
        fileName: "payload.exe",
        mimeType: "application/x-msdownload",
        fileBytes: new Uint8Array([1, 2, 3]),
      }),
    ).rejects.toThrowError(ValidationError);
  });

  it("rolls back uploaded Storage object if database metadata insert fails", async () => {
    const removeMock = vi.fn().mockResolvedValue({ error: null });
    const adminStorage = {
      storage: {
        from: () => ({
          upload: vi.fn().mockResolvedValue({ error: null }),
          remove: removeMock,
        }),
      },
    } as unknown as SupabaseClient;

    const supabase = {
      from: vi.fn(() => ({
        insert: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { message: "DB insert failed" },
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    await expect(
      uploadDocumentRecord(supabase, adminStorage, makeSession("sales"), {
        documentType: "other",
        referenceType: "customer",
        referenceId: "cust-1",
        fileName: "npwp.pdf",
        mimeType: "application/pdf",
        fileBytes: new Uint8Array([37, 80, 68, 70]),
      }),
    ).rejects.toThrowError(DomainError);

    expect(removeMock).toHaveBeenCalledTimes(1);
  });

  it("blocks warehouse from downloading financial documents and verifies tenant path prefix", async () => {
    const supabase = {
      from: vi.fn(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: "doc-1",
                    company_id: COMPANY_ID,
                    document_type: "faktur_pajak",
                    reference_type: "invoice",
                    reference_id: "inv-1",
                    purchase_order_id: "po-1",
                    file_name: "faktur.pdf",
                    mime_type: "application/pdf",
                    file_size_bytes: 1024,
                    storage_bucket: "transflow-documents",
                    storage_path: `${COMPANY_ID}/invoice/inv-1/faktur.pdf`,
                    notes: null,
                    uploaded_by: "user-2",
                    uploaded_at: "2026-11-29T00:00:00Z",
                    is_archived: false,
                  },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      })),
    } as unknown as SupabaseClient;

    const adminStorage = {
      storage: {
        from: () => ({
          createSignedUrl: vi.fn().mockResolvedValue({
            data: { signedUrl: "https://storage.example/signed-url" },
            error: null,
          }),
        }),
      },
    } as unknown as SupabaseClient;

    await expect(
      createDocumentSignedDownloadUrl(
        supabase,
        adminStorage,
        makeSession("warehouse"),
        "doc-1",
      ),
    ).rejects.toThrowError(PermissionDeniedError);

    const financeResult = await createDocumentSignedDownloadUrl(
      supabase,
      adminStorage,
      makeSession("finance"),
      "doc-1",
    );
    expect(financeResult.url).toBe("https://storage.example/signed-url");
  });
});
