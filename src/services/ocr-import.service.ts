import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  assertPermission,
  assertRoleOrPermission,
  canViewPricing,
} from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DocumentStateError,
  DomainError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  ocrConfirmPoSchema,
  ocrConfirmTaxInvoiceSchema,
  ocrCreateJobSchema,
  ocrRejectJobSchema,
} from "@/lib/validators/ocr";
import { recordAuditLog } from "@/services/audit.service";
import { createPurchaseOrder } from "@/services/purchase-order.service";
import { uploadDocumentRecord } from "@/services/storage.service";
import type {
  OcrConfidenceScores,
  OcrExtractedPoItem,
  OcrImportJobRecord,
  OcrImportJobStatus,
  OcrNormalizedCustomerPoPayload,
  OcrNormalizedPayload,
  OcrNormalizedTaxInvoicePayload,
  OcrTargetEntityType,
  UserSessionContext,
} from "@/types/domain";

function assertOcrAccess(session: UserSessionContext) {
  assertRoleOrPermission(
    session,
    ["admin", "sales", "finance"],
    ["po.manage", "tax_invoice.manage"],
  );
  if (!canViewPricing(session)) {
    throw new PermissionDeniedError(
      "Warehouse role cannot access AI / OCR document import.",
    );
  }
}

interface RawOcrJobRow {
  id: string;
  company_id: string;
  document_id: string;
  target_entity_type: OcrTargetEntityType;
  status: OcrImportJobStatus;
  raw_extraction: Record<string, unknown> | null;
  normalized_payload: OcrNormalizedPayload | null;
  confidence_scores: OcrConfidenceScores | null;
  error_message: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  imported_entity_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function mapOcrRow(
  row: RawOcrJobRow,
  docMeta?: { fileName: string; mimeType: string },
): OcrImportJobRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    documentId: row.document_id,
    documentFileName: docMeta?.fileName ?? null,
    documentMimeType: docMeta?.mimeType ?? null,
    targetEntityType: row.target_entity_type,
    status: row.status,
    rawExtraction: row.raw_extraction,
    normalizedPayload: row.normalized_payload,
    confidenceScores: row.confidence_scores,
    errorMessage: row.error_message,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    importedEntityId: row.imported_entity_id,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeNumericString(raw: string | undefined, fallback = "0.00"): string {
  if (!raw) return fallback;
  const cleaned = raw.replace(/[^0-9.,]/g, "");
  if (!cleaned) return fallback;

  let normalized = cleaned;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    // Indonesian format: 1.000.000 or 1.000.000,50
    normalized = cleaned.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(cleaned)) {
    // US format: 1,000,000 or 1,000,000.50
    normalized = cleaned.replace(/,/g, "");
  } else if (cleaned.includes(",") && !cleaned.includes(".")) {
    normalized = /,\d{3}$/.test(cleaned)
      ? cleaned.replace(/,/g, "")
      : cleaned.replace(",", ".");
  } else {
    normalized = cleaned.replace(/,/g, "");
  }

  if (!normalized || Number.isNaN(Number(normalized))) return fallback;
  return roundMoney(normalized).toFixed(2);
}

/**
 * Deterministic structured extraction from document text (with optional AI/OCR text layer).
 * Never writes directly to transactional tables; outputs a staged normalized payload.
 */
export function extractStructuredDocumentData(
  targetEntityType: OcrTargetEntityType,
  rawText: string,
): {
  rawExtraction: Record<string, unknown>;
  normalizedPayload: OcrNormalizedPayload;
  confidenceScores: OcrConfidenceScores;
} {
  const text = rawText.trim();

  if (targetEntityType === "tax_invoice") {
    const nsfpMatch = text.match(/\b\d{3}\.\d{3}-\d{2}\.\d{8}\b/);
    const dateMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
    const npwpMatch = text.match(/\b\d{2}\.\d{3}\.\d{3}\.\d-\d{3}\.\d{3}\b/);
    const dppMatch = text.match(/(?:DPP|Dasar Pengenaan Pajak)\s*[:=]?\s*(?:Rp\.?\s*)?([0-9.,]+)/i);
    const ppnMatch = text.match(/(?:PPN|Pajak Pertambahan Nilai)\s*[:=]?\s*(?:Rp\.?\s*)?([0-9.,]+)/i);
    const invMatch = text.match(/\b(INV[-/][A-Z0-9-]+)\b/i);

    const payload: OcrNormalizedTaxInvoicePayload = {
      kind: "tax_invoice",
      taxInvoiceNumber: nsfpMatch?.[0] ?? null,
      taxInvoiceDate: dateMatch?.[1] ?? null,
      npwp: npwpMatch?.[0] ?? null,
      dppAmount: normalizeNumericString(dppMatch?.[1], "0.00"),
      ppnAmount: normalizeNumericString(ppnMatch?.[1], "0.00"),
      invoiceNumberHint: invMatch?.[1] ?? null,
    };

    const headerHits = [
      payload.taxInvoiceNumber,
      payload.taxInvoiceDate,
      payload.dppAmount !== "0.00" ? payload.dppAmount : null,
      payload.ppnAmount !== "0.00" ? payload.ppnAmount : null,
    ].filter(Boolean).length;

    const headerScore = Number((headerHits / 4).toFixed(2));
    return {
      rawExtraction: { textLength: text.length, lines: text.split(/\r?\n/).slice(0, 60) },
      normalizedPayload: payload,
      confidenceScores: {
        overall: headerScore,
        header: headerScore,
        items: 1,
      },
    };
  }

  // Customer PO extraction
  const poNumMatch = text.match(
    /(?:PO\s*(?:Number|No\.?|#)|Purchase Order)\s*[:=]?\s*([A-Z0-9/_-]{3,})/i,
  );
  const dateMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  const custMatch = text.match(/(?:Customer|Buyer|Bill To|PT)\s*[:=]?\s*([^\n\r]{3,80})/i);

  const items: OcrExtractedPoItem[] = [];
  const lines = text.split(/\r?\n/);
  let lineNo = 1;
  for (const line of lines) {
    // Match patterns like: "SKU-01 | Ball Valve DN50 | 10 | pcs | 250000"
    // or "1. Ball Valve DN50 qty: 10 pcs @ 250000"
    const pipeParts = line.split("|").map((p) => p.trim());
    if (pipeParts.length >= 4) {
      const hasSku = pipeParts.length >= 5;
      const skuHint = hasSku ? pipeParts[0] || null : null;
      const description = hasSku ? pipeParts[1] : pipeParts[0];
      const qtyRaw = hasSku ? pipeParts[2] : pipeParts[1];
      const unit = (hasSku ? pipeParts[3] : pipeParts[2]) || "pcs";
      const priceRaw = hasSku ? pipeParts[4] : pipeParts[3];

      if (description) {
        items.push({
          lineNo: lineNo++,
          skuHint,
          description,
          quantity: normalizeNumericString(qtyRaw, "1.00"),
          unit,
          unitPrice: normalizeNumericString(priceRaw, "0.00"),
        });
      }
      continue;
    }

    const inlineMatch = line.match(
      /^\s*(?:\d+[.)]\s*)?([A-Za-z0-9\s/()-]{3,60}?)\s+(?:qty|x)\s*[:=]?\s*([0-9.,]+)\s*([a-zA-Z]{1,12})?\s*(?:@|price[:=]?)\s*(?:Rp\.?\s*)?([0-9.,]+)/i,
    );
    if (inlineMatch) {
      items.push({
        lineNo: lineNo++,
        skuHint: null,
        description: inlineMatch[1]!.trim(),
        quantity: normalizeNumericString(inlineMatch[2], "1.00"),
        unit: inlineMatch[3]?.trim() || "pcs",
        unitPrice: normalizeNumericString(inlineMatch[4], "0.00"),
      });
    }
  }

  const payload: OcrNormalizedCustomerPoPayload = {
    kind: "customer_po",
    externalPoNumber: poNumMatch?.[1]?.trim() ?? null,
    poDate: dateMatch?.[1] ?? null,
    customerNameHint: custMatch?.[1]?.trim() ?? null,
    currency: "IDR",
    notes: null,
    items,
  };

  const headerHits = [
    payload.externalPoNumber,
    payload.poDate,
    payload.customerNameHint,
  ].filter(Boolean).length;
  const headerScore = Number((headerHits / 3).toFixed(2));
  const itemsScore = items.length > 0 ? 0.85 : 0.2;
  const overall = Number(((headerScore + itemsScore) / 2).toFixed(2));

  return {
    rawExtraction: { textLength: text.length, lineCount: lines.length },
    normalizedPayload: payload,
    confidenceScores: {
      overall,
      header: headerScore,
      items: itemsScore,
    },
  };
}

export async function listOcrImportJobs(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<OcrImportJobRecord[]> {
  assertOcrAccess(session);

  const { data: rows, error } = await supabase
    .from("ocr_import_jobs")
    .select("*")
    .eq("company_id", session.company.id)
    .order("created_at", { ascending: false })
    .limit(100)
    .returns<RawOcrJobRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load OCR import jobs: ${error.message}`,
      "OCR_LIST_FAILED",
      500,
    );
  }

  const jobs = rows ?? [];
  if (jobs.length === 0) return [];

  const docIds = Array.from(new Set(jobs.map((j) => j.document_id)));
  const { data: docs } = await supabase
    .from("documents")
    .select("id, file_name, mime_type")
    .eq("company_id", session.company.id)
    .in("id", docIds)
    .returns<{ id: string; file_name: string; mime_type: string }[]>();

  const docMap = new Map(
    (docs ?? []).map((d) => [d.id, { fileName: d.file_name, mimeType: d.mime_type }]),
  );

  return jobs.map((j) => mapOcrRow(j, docMap.get(j.document_id)));
}

export async function createAndExtractOcrJob(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
  file?: { fileName: string; mimeType: string; fileBytes: Uint8Array },
): Promise<OcrImportJobRecord> {
  assertOcrAccess(session);
  const parsed = ocrCreateJobSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid OCR import request.",
    );
  }
  const input = parsed.data;

  let documentId = input.documentId;
  let docMeta: { fileName: string; mimeType: string } | undefined;

  if (file) {
    const uploaded = await uploadDocumentRecord(
      supabase,
      adminStorageClient,
      session,
      {
        documentType:
          input.targetEntityType === "tax_invoice"
            ? "faktur_pajak"
            : "customer_po",
        referenceType: "ocr_import_job",
        referenceId: randomUUID(),
        fileName: file.fileName,
        mimeType: file.mimeType,
        fileBytes: file.fileBytes,
        notes: "Staged for AI/OCR extraction",
      },
    );
    documentId = uploaded.id;
    docMeta = { fileName: uploaded.fileName, mimeType: uploaded.mimeType };
  }

  if (!documentId) {
    throw new ValidationError(
      "Either an uploaded file or an existing documentId is required.",
    );
  }

  const textForExtraction =
    input.rawText?.trim() ||
    (file && (file.mimeType.startsWith("text/") || file.mimeType === "application/json")
      ? new TextDecoder().decode(file.fileBytes)
      : "");

  const extracted = extractStructuredDocumentData(
    input.targetEntityType,
    textForExtraction,
  );

  const { data: created, error } = await supabase
    .from("ocr_import_jobs")
    .insert({
      company_id: session.company.id,
      document_id: documentId,
      target_entity_type: input.targetEntityType,
      status: "extracted",
      raw_extraction: extracted.rawExtraction,
      normalized_payload: extracted.normalizedPayload,
      confidence_scores: extracted.confidenceScores,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawOcrJobRow>();

  if (error || !created) {
    throw new DomainError(
      `Failed to create OCR staging job: ${error?.message ?? "unknown error"}`,
      "OCR_JOB_CREATE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "ocr_import_job",
    entityId: created.id,
    action: "ocr_job_extracted",
    newValues: {
      targetEntityType: input.targetEntityType,
      documentId,
      confidence: extracted.confidenceScores.overall,
    },
  });

  return mapOcrRow(created, docMeta);
}

export async function confirmOcrImportJob(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<{ job: OcrImportJobRecord; importedEntityId: string }> {
  assertOcrAccess(session);

  const jobId =
    typeof rawInput === "object" && rawInput !== null && "jobId" in rawInput
      ? String((rawInput as { jobId: unknown }).jobId)
      : "";
  if (!jobId) {
    throw new ValidationError("jobId is required.");
  }

  const { data: job, error: jobErr } = await supabase
    .from("ocr_import_jobs")
    .select("*")
    .eq("company_id", session.company.id)
    .eq("id", jobId)
    .maybeSingle<RawOcrJobRow>();

  if (jobErr || !job) {
    throw new NotFoundError("OCR staging job not found.");
  }

  if (job.status !== "extracted" && job.status !== "reviewed") {
    throw new DocumentStateError(
      `OCR job cannot be confirmed from status '${job.status}'.`,
    );
  }

  let importedEntityId = "";

  if (job.target_entity_type === "customer_po") {
    assertPermission(session, "po.manage");
    const parsed = ocrConfirmPoSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid Customer PO confirmation payload.",
      );
    }
    const input = parsed.data;
    const po = await createPurchaseOrder(supabase, session, {
      customerId: input.customerId,
      externalPoNumber: input.externalPoNumber,
      poDate: input.poDate,
      currency: input.currency,
      notes: input.notes ?? null,
      sourceDocumentId: job.document_id,
      items: input.items.map((item) => ({
        productId: item.productId ?? null,
        skuSnapshot: item.sku ?? null,
        productNameSnapshot: item.productName,
        unitSnapshot: item.unit,
        itemTypeSnapshot: "product",
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        discountType: "none",
        discountValue: "0",
        taxRateId: item.taxRateId ?? null,
      })),
    });
    importedEntityId = po.id;
  } else {
    assertPermission(session, "tax_invoice.manage");
    const parsed = ocrConfirmTaxInvoiceSchema.safeParse(rawInput);
    if (!parsed.success) {
      throw new ValidationError(
        parsed.error.issues[0]?.message ?? "Invalid Faktur Pajak confirmation payload.",
      );
    }
    const input = parsed.data;

    const { data: inv, error: invErr } = await supabase
      .from("invoices")
      .select("id, purchase_order_id, customer_id, tax_base, tax_total, status")
      .eq("company_id", session.company.id)
      .eq("id", input.invoiceId)
      .maybeSingle<{
        id: string;
        purchase_order_id: string;
        customer_id: string;
        tax_base: string | number;
        tax_total: string | number;
        status: string;
      }>();

    if (invErr || !inv) {
      throw new NotFoundError("Target Invoice not found.");
    }
    if (inv.status === "draft" || inv.status === "cancelled") {
      throw new DocumentStateError(
        `Cannot link Faktur Pajak to invoice in status '${inv.status}'.`,
      );
    }

    const dppDiff = toDecimal(input.dppAmount).minus(toDecimal(inv.tax_base)).abs();
    const ppnDiff = toDecimal(input.ppnAmount).minus(toDecimal(inv.tax_total)).abs();
    const hasMismatch = dppDiff.gt(1) || ppnDiff.gt(1);

    const { data: createdTax, error: taxErr } = await supabase
      .from("tax_invoices")
      .insert({
        company_id: session.company.id,
        invoice_id: inv.id,
        purchase_order_id: inv.purchase_order_id,
        customer_id: inv.customer_id,
        tax_invoice_number: input.taxInvoiceNumber,
        tax_invoice_date: input.taxInvoiceDate,
        dpp_amount: roundMoney(input.dppAmount).toFixed(2),
        ppn_amount: roundMoney(input.ppnAmount).toFixed(2),
        document_id: job.document_id,
        status: "issued",
        mismatch_flag: hasMismatch,
      })
      .select("id")
      .single<{ id: string }>();

    if (taxErr || !createdTax) {
      throw new DomainError(
        `Failed to create Faktur Pajak from OCR job: ${taxErr?.message ?? "unknown error"}`,
        "OCR_TAX_CREATE_FAILED",
        500,
      );
    }
    importedEntityId = createdTax.id;
  }

  const now = new Date().toISOString();
  const { data: updated, error: updErr } = await supabase
    .from("ocr_import_jobs")
    .update({
      status: "confirmed",
      reviewed_by: session.user.id,
      reviewed_at: now,
      imported_entity_id: importedEntityId,
    })
    .eq("company_id", session.company.id)
    .eq("id", job.id)
    .select("*")
    .single<RawOcrJobRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to finalize OCR job: ${updErr?.message ?? "unknown error"}`,
      "OCR_CONFIRM_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "ocr_import_job",
    entityId: job.id,
    action: "ocr_job_confirmed",
    newValues: {
      targetEntityType: job.target_entity_type,
      importedEntityId,
    },
  });

  return { job: mapOcrRow(updated), importedEntityId };
}

export async function rejectOcrImportJob(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<OcrImportJobRecord> {
  assertOcrAccess(session);
  const parsed = ocrRejectJobSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid OCR rejection input.",
    );
  }
  const input = parsed.data;

  const { data: job, error: jobErr } = await supabase
    .from("ocr_import_jobs")
    .select("*")
    .eq("company_id", session.company.id)
    .eq("id", input.jobId)
    .maybeSingle<RawOcrJobRow>();

  if (jobErr || !job) {
    throw new NotFoundError("OCR staging job not found.");
  }
  if (job.status === "confirmed" || job.status === "rejected") {
    throw new DocumentStateError(
      `OCR job cannot be rejected from status '${job.status}'.`,
    );
  }

  const { data: updated, error: updErr } = await supabase
    .from("ocr_import_jobs")
    .update({
      status: "rejected",
      error_message: input.reason,
      reviewed_by: session.user.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("company_id", session.company.id)
    .eq("id", job.id)
    .select("*")
    .single<RawOcrJobRow>();

  if (updErr || !updated) {
    throw new DomainError(
      `Failed to reject OCR job: ${updErr?.message ?? "unknown error"}`,
      "OCR_REJECT_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "ocr_import_job",
    entityId: job.id,
    action: "ocr_job_rejected",
    reason: input.reason,
  });

  return mapOcrRow(updated);
}
