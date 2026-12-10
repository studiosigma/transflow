import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertPermission, assertRoleOrPermission } from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  taxInvoiceCancelSchema,
  taxInvoiceUploadSchema,
} from "@/lib/validators/tax-invoice";
import { recordAuditLog } from "@/services/audit.service";
import {
  archiveDocumentRecord,
  mapDocumentRow,
  uploadDocumentRecord,
} from "@/services/storage.service";
import type {
  InvoiceStatus,
  StoredDocumentMetadata,
  TaxInvoiceMismatchInfo,
  TaxInvoiceRecord,
  TaxInvoiceStatus,
  UserSessionContext,
} from "@/types/domain";

const ALLOWED_INVOICE_STATUSES_FOR_TAX = new Set<InvoiceStatus>([
  "issued",
  "partially_paid",
  "paid",
  "overdue",
]);

/**
 * Business Rule MM-TAX-01: Detects DPP or PPN discrepancy (> Rp 1 rounding tolerance)
 * between uploaded Faktur Pajak and its parent commercial Invoice.
 */
export function evaluateTaxInvoiceMismatch(params: {
  invoiceTaxBase: string | number;
  invoiceTaxTotal: string | number;
  dpp: string | number;
  ppn: string | number;
}): TaxInvoiceMismatchInfo {
  const invDpp = roundMoney(params.invoiceTaxBase, "invoiceTaxBase");
  const invPpn = roundMoney(params.invoiceTaxTotal, "invoiceTaxTotal");
  const taxDpp = roundMoney(params.dpp, "taxDpp");
  const taxPpn = roundMoney(params.ppn, "taxPpn");

  const dppDiff = taxDpp.sub(invDpp);
  const ppnDiff = taxPpn.sub(invPpn);

  const hasMismatch = dppDiff.abs().gt(1) || ppnDiff.abs().gt(1);

  return {
    hasMismatch,
    dppDiff: dppDiff.toFixed(2),
    ppnDiff: ppnDiff.toFixed(2),
    message: hasMismatch
      ? "⚠️ Transaction mismatch detected: Nilai DPP/PPN pada Faktur Pajak tidak sesuai dengan Invoice terkait."
      : null,
  };
}

interface RawTaxInvoiceRow {
  id: string;
  company_id: string;
  purchase_order_id: string;
  invoice_id: string;
  tax_invoice_number: string;
  tax_invoice_date: string;
  dpp: string | number;
  ppn: string | number;
  tax_rate_percent: string | number;
  document_id: string | null;
  status: TaxInvoiceStatus;
  notes: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
}

function mapTaxInvoiceRow(
  row: RawTaxInvoiceRow,
  poMap: Map<string, { po_number: string; external_po_number: string | null }>,
  invMap: Map<
    string,
    {
      invoice_number: string;
      customer_id: string;
      tax_base: string | number;
      tax_total: string | number;
    }
  >,
  custMap: Map<
    string,
    { company_name: string; customer_code: string; npwp: string | null }
  >,
  docMap: Map<string, StoredDocumentMetadata>,
): TaxInvoiceRecord {
  const po = poMap.get(row.purchase_order_id);
  const inv = invMap.get(row.invoice_id);
  const cust = inv ? custMap.get(inv.customer_id) : undefined;
  const invTaxBase = roundMoney(inv?.tax_base ?? 0, "invTaxBase").toFixed(2);
  const invTaxTotal = roundMoney(inv?.tax_total ?? 0, "invTaxTotal").toFixed(
    2,
  );

  const mismatch =
    row.status === "cancelled"
      ? {
          hasMismatch: false,
          dppDiff: "0.00",
          ppnDiff: "0.00",
          message: null,
        }
      : evaluateTaxInvoiceMismatch({
          invoiceTaxBase: invTaxBase,
          invoiceTaxTotal: invTaxTotal,
          dpp: row.dpp,
          ppn: row.ppn,
        });

  return {
    id: row.id,
    companyId: row.company_id,
    purchaseOrderId: row.purchase_order_id,
    poNumber: po?.po_number ?? "",
    externalPoNumber: po?.external_po_number ?? null,
    invoiceId: row.invoice_id,
    invoiceNumber: inv?.invoice_number ?? "",
    customerId: inv?.customer_id ?? "",
    customerName: cust?.company_name ?? "Customer",
    customerCode: cust?.customer_code ?? "",
    customerNpwp: cust?.npwp ?? null,
    invoiceTaxBase: invTaxBase,
    invoiceTaxTotal: invTaxTotal,
    taxInvoiceNumber: row.tax_invoice_number,
    taxInvoiceDate: row.tax_invoice_date,
    dpp: roundMoney(row.dpp, "dpp").toFixed(2),
    ppn: roundMoney(row.ppn, "ppn").toFixed(2),
    taxRatePercent: toDecimal(row.tax_rate_percent, "taxRatePercent").toFixed(
      4,
    ),
    documentId: row.document_id,
    document: row.document_id ? (docMap.get(row.document_id) ?? null) : null,
    status: row.status,
    notes: row.notes,
    mismatch,
    cancelledAt: row.cancelled_at,
    cancellationReason: row.cancellation_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export interface ListTaxInvoicesOptions {
  invoiceId?: string;
  purchaseOrderId?: string;
  status?: TaxInvoiceStatus;
  search?: string;
}

export async function listTaxInvoices(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListTaxInvoicesOptions = {},
): Promise<TaxInvoiceRecord[]> {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["tax_invoice.manage", "invoice.manage"],
  );

  let query = supabase
    .from("tax_invoices")
    .select("*")
    .eq("company_id", session.company.id);

  if (options.invoiceId) {
    query = query.eq("invoice_id", options.invoiceId);
  }
  if (options.purchaseOrderId) {
    query = query.eq("purchase_order_id", options.purchaseOrderId);
  }
  if (options.status) {
    query = query.eq("status", options.status);
  }

  const { data: rows, error } = await query
    .order("tax_invoice_date", { ascending: false })
    .order("created_at", { ascending: false })
    .returns<RawTaxInvoiceRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load Faktur Pajak records: ${error.message}`,
      "TAX_INVOICE_READ_FAILED",
      500,
    );
  }

  const list = rows ?? [];
  if (list.length === 0) return [];

  const poIds = Array.from(new Set(list.map((r) => r.purchase_order_id)));
  const invIds = Array.from(new Set(list.map((r) => r.invoice_id)));
  const docIds = Array.from(
    new Set(list.map((r) => r.document_id).filter(Boolean) as string[]),
  );

  const [posRes, invsRes, docsRes] = await Promise.all([
    supabase
      .from("purchase_orders")
      .select("id, po_number, external_po_number")
      .eq("company_id", session.company.id)
      .in("id", poIds)
      .returns<
        { id: string; po_number: string; external_po_number: string | null }[]
      >(),
    supabase
      .from("invoices")
      .select("id, invoice_number, customer_id, tax_base, tax_total")
      .eq("company_id", session.company.id)
      .in("id", invIds)
      .returns<
        {
          id: string;
          invoice_number: string;
          customer_id: string;
          tax_base: string | number;
          tax_total: string | number;
        }[]
      >(),
    docIds.length > 0
      ? supabase
          .from("documents")
          .select("*")
          .eq("company_id", session.company.id)
          .in("id", docIds)
          .eq("is_archived", false)
          .returns<Parameters<typeof mapDocumentRow>[0][]>()
      : Promise.resolve({
          data: [] as Parameters<typeof mapDocumentRow>[0][],
        }),
  ]);

  const invList = invsRes.data ?? [];
  const custIds = Array.from(new Set(invList.map((i) => i.customer_id)));

  const { data: custRows } =
    custIds.length > 0
      ? await supabase
          .from("customers")
          .select("id, company_name, customer_code, npwp")
          .eq("company_id", session.company.id)
          .in("id", custIds)
          .returns<
            {
              id: string;
              company_name: string;
              customer_code: string;
              npwp: string | null;
            }[]
          >()
      : { data: [] };

  const poMap = new Map((posRes.data ?? []).map((p) => [p.id, p]));
  const invMap = new Map(invList.map((i) => [i.id, i]));
  const custMap = new Map((custRows ?? []).map((c) => [c.id, c]));
  const docMap = new Map(
    (docsRes.data ?? []).map((d) => {
      const mapped = mapDocumentRow(d);
      return [mapped.id, mapped];
    }),
  );

  let mapped = list.map((row) =>
    mapTaxInvoiceRow(row, poMap, invMap, custMap, docMap),
  );

  const search = options.search?.trim().toLowerCase();
  if (search) {
    mapped = mapped.filter(
      (t) =>
        t.taxInvoiceNumber.toLowerCase().includes(search) ||
        t.invoiceNumber.toLowerCase().includes(search) ||
        t.poNumber.toLowerCase().includes(search) ||
        t.customerName.toLowerCase().includes(search),
    );
  }

  return mapped;
}

/**
 * Uploads Faktur Pajak file to Storage + Document Center, links it to a finalized Invoice,
 * and evaluates DPP/PPN against the Invoice for MM-TAX-01 mismatch alerts.
 */
export async function uploadAndLinkTaxInvoice(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
  },
): Promise<TaxInvoiceRecord> {
  assertPermission(session, "tax_invoice.manage");
  const parsed = taxInvoiceUploadSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid Faktur Pajak input.",
    );
  }
  const input = parsed.data;

  const { data: invoice, error: invErr } = await supabase
    .from("invoices")
    .select(
      "id, invoice_number, purchase_order_id, customer_id, tax_base, tax_total, status",
    )
    .eq("id", input.invoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      invoice_number: string;
      purchase_order_id: string;
      customer_id: string;
      tax_base: string | number;
      tax_total: string | number;
      status: InvoiceStatus;
    }>();

  if (invErr || !invoice) {
    throw new NotFoundError("Target Invoice not found.");
  }
  if (!ALLOWED_INVOICE_STATUSES_FOR_TAX.has(invoice.status)) {
    throw new DocumentStateError(
      `Faktur Pajak can only be linked to finalized Invoices (current status: '${invoice.status}').`,
    );
  }

  // Prevent duplicate active/replaced NSFP tax invoice number within company
  const [dupNumRes, existingActiveRes] = await Promise.all([
    supabase
      .from("tax_invoices")
      .select("id")
      .eq("company_id", session.company.id)
      .eq("tax_invoice_number", input.taxInvoiceNumber)
      .neq("status", "cancelled")
      .returns<{ id: string }[]>(),
    supabase
      .from("tax_invoices")
      .select("id, tax_invoice_number")
      .eq("company_id", session.company.id)
      .eq("invoice_id", invoice.id)
      .eq("status", "active")
      .returns<{ id: string; tax_invoice_number: string }[]>(),
  ]);

  if ((dupNumRes.data ?? []).length > 0) {
    throw new ValidationError(
      `Faktur Pajak number '${input.taxInvoiceNumber}' is already registered.`,
    );
  }

  const existingActive = existingActiveRes.data ?? [];
  if (existingActive.length > 0 && !input.replaceExistingActive) {
    throw new ValidationError(
      `Invoice ${invoice.invoice_number} already has active Faktur Pajak (${existingActive[0]!.tax_invoice_number}). Check 'Replace existing active Faktur Pajak' for Faktur Pengganti.`,
    );
  }

  const newTaxInvoiceId = randomUUID();

  const uploadedDoc = await uploadDocumentRecord(
    supabase,
    adminStorageClient,
    session,
    {
      documentType: "faktur_pajak",
      referenceType: "tax_invoice",
      referenceId: newTaxInvoiceId,
      purchaseOrderId: invoice.purchase_order_id,
      fileName: file.fileName,
      mimeType: file.mimeType,
      fileBytes: file.fileBytes,
      notes:
        input.notes ??
        `Faktur Pajak ${input.taxInvoiceNumber} for ${invoice.invoice_number}`,
    },
  );

  if (existingActive.length > 0 && input.replaceExistingActive) {
    for (const oldTi of existingActive) {
      await supabase
        .from("tax_invoices")
        .update({
          status: "replaced",
          notes: `Replaced by ${input.taxInvoiceNumber}`,
        })
        .eq("id", oldTi.id)
        .eq("company_id", session.company.id);

      await recordAuditLog(supabase, session, {
        entityType: "tax_invoice",
        entityId: oldTi.id,
        entityNumber: oldTi.tax_invoice_number,
        purchaseOrderId: invoice.purchase_order_id,
        action: "tax_invoice.replaced",
        oldValues: { status: "active" },
        newValues: { status: "replaced", replacedBy: input.taxInvoiceNumber },
      });
    }
  }

  const dppFixed = roundMoney(input.dpp, "dpp").toFixed(2);
  const ppnFixed = roundMoney(input.ppn, "ppn").toFixed(2);
  const rateFixed = toDecimal(input.taxRatePercent, "taxRatePercent").toFixed(
    4,
  );

  const { data: created, error: insErr } = await supabase
    .from("tax_invoices")
    .insert({
      id: newTaxInvoiceId,
      company_id: session.company.id,
      purchase_order_id: invoice.purchase_order_id,
      invoice_id: invoice.id,
      tax_invoice_number: input.taxInvoiceNumber,
      tax_invoice_date: input.taxInvoiceDate,
      dpp: dppFixed,
      ppn: ppnFixed,
      tax_rate_percent: rateFixed,
      document_id: uploadedDoc.id,
      status: "active",
      notes: input.notes,
      uploaded_by: session.user.id,
    })
    .select("*")
    .single<RawTaxInvoiceRow>();

  if (insErr || !created) {
    await archiveDocumentRecord(
      supabase,
      session,
      uploadedDoc.id,
      "Rollback orphan upload after tax_invoice insert failure",
    );
    throw new DomainError(
      `Failed to save Faktur Pajak: ${insErr?.message ?? "unknown"}`,
      "TAX_INVOICE_CREATE_FAILED",
      500,
    );
  }

  const mismatch = evaluateTaxInvoiceMismatch({
    invoiceTaxBase: invoice.tax_base,
    invoiceTaxTotal: invoice.tax_total,
    dpp: dppFixed,
    ppn: ppnFixed,
  });

  await recordAuditLog(supabase, session, {
    entityType: "tax_invoice",
    entityId: created.id,
    entityNumber: created.tax_invoice_number,
    purchaseOrderId: invoice.purchase_order_id,
    action: "tax_invoice.uploaded",
    newValues: {
      taxInvoiceNumber: created.tax_invoice_number,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoice_number,
      dpp: dppFixed,
      ppn: ppnFixed,
      documentId: uploadedDoc.id,
      hasMismatch: mismatch.hasMismatch,
    },
  });

  return mapTaxInvoiceRow(
    created,
    new Map(),
    new Map([
      [
        invoice.id,
        {
          invoice_number: invoice.invoice_number,
          customer_id: invoice.customer_id,
          tax_base: invoice.tax_base,
          tax_total: invoice.tax_total,
        },
      ],
    ]),
    new Map(),
    new Map([[uploadedDoc.id, uploadedDoc]]),
  );
}

export async function cancelTaxInvoice(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<TaxInvoiceRecord> {
  assertPermission(session, "tax_invoice.manage");
  const parsed = taxInvoiceCancelSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid cancellation request.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("tax_invoices")
    .select("*")
    .eq("id", input.taxInvoiceId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawTaxInvoiceRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Faktur Pajak not found.");
  }
  if (existing.status === "cancelled") {
    throw new DocumentStateError("Faktur Pajak is already cancelled.");
  }

  const { data: updated, error: updErr } = await supabase
    .from("tax_invoices")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: session.user.id,
      cancellation_reason: input.reason,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawTaxInvoiceRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to cancel Faktur Pajak: ${updErr?.message ?? "unknown"}`,
      "TAX_INVOICE_CANCEL_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "tax_invoice",
    entityId: updated.id,
    entityNumber: updated.tax_invoice_number,
    purchaseOrderId: updated.purchase_order_id,
    action: "tax_invoice.cancelled",
    oldValues: { status: existing.status },
    newValues: { status: "cancelled" },
    reason: input.reason,
  });

  return mapTaxInvoiceRow(
    updated,
    new Map(),
    new Map(),
    new Map(),
    new Map(),
  );
}
