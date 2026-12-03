import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canViewPricing } from "@/lib/auth/permissions";
import {
  DomainError,
  NotFoundError,
  PermissionDeniedError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import { recordAuditLog } from "@/services/audit.service";
import type {
  DocumentCategory,
  StoredDocumentMetadata,
  UserSessionContext,
} from "@/types/domain";

export const MAX_DOCUMENT_SIZE_BYTES = 25 * 1024 * 1024; // 25 MiB

export const ALLOWED_DOCUMENT_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/csv",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

const FINANCIAL_DOCUMENT_CATEGORIES = new Set<DocumentCategory>([
  "quotation",
  "proforma_invoice",
  "invoice",
  "faktur_pajak",
  "payment_proof",
  "kwitansi",
  "credit_note",
  "debit_note",
]);

export function getStorageBucketName(): string {
  return process.env.SUPABASE_STORAGE_BUCKET || "transflow-documents";
}

export function sanitizeFileName(fileName: string): string {
  const segments = fileName.trim().split(/[/\\]/);
  const lastSegment = segments[segments.length - 1] ?? "";
  const cleaned = lastSegment
    .replace(/\.{2,}/g, ".")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/^\.+/, "");
  return cleaned || "document.bin";
}

export function buildTenantStoragePath(
  companyId: string,
  referenceType: string,
  referenceId: string,
  fileName: string,
): string {
  const safeType = referenceType.replace(/[^a-zA-Z0-9_-]/g, "_");
  const safeName = sanitizeFileName(fileName);
  const stamp = Date.now();
  const nonce = Math.random().toString(36).slice(2, 8);
  return `${companyId}/${safeType}/${referenceId}/${stamp}-${nonce}-${safeName}`;
}

interface RawDocumentRow {
  id: string;
  company_id: string;
  document_type: DocumentCategory;
  reference_type: string;
  reference_id: string;
  purchase_order_id: string | null;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  storage_bucket: string;
  storage_path: string;
  notes: string | null;
  uploaded_by: string | null;
  uploaded_at: string;
  is_archived: boolean;
}

export function mapDocumentRow(row: RawDocumentRow): StoredDocumentMetadata {
  return {
    id: row.id,
    companyId: row.company_id,
    documentType: row.document_type,
    referenceType: row.reference_type,
    referenceId: row.reference_id,
    purchaseOrderId: row.purchase_order_id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    fileSizeBytes: Number(row.file_size_bytes),
    storageBucket: row.storage_bucket,
    storagePath: row.storage_path,
    notes: row.notes,
    uploadedBy: row.uploaded_by,
    uploadedAt: row.uploaded_at,
    isArchived: row.is_archived,
  };
}

export interface UploadDocumentInput {
  documentType: DocumentCategory;
  referenceType: string;
  referenceId: string;
  purchaseOrderId?: string | null;
  fileName: string;
  mimeType: string;
  fileBytes: Uint8Array;
  notes?: string | null;
}

/**
 * Validates, uploads binary object to Supabase Storage under tenant-prefixed path,
 * and records metadata in `documents` + `audit_logs`.
 */
export async function uploadDocumentRecord(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  input: UploadDocumentInput,
): Promise<StoredDocumentMetadata> {
  if (input.fileBytes.byteLength <= 0) {
    throw new ValidationError("Uploaded file cannot be empty.");
  }
  if (input.fileBytes.byteLength > MAX_DOCUMENT_SIZE_BYTES) {
    throw new ValidationError(
      "File exceeds maximum supported size of 25 MiB.",
    );
  }
  if (!ALLOWED_DOCUMENT_MIME_TYPES.has(input.mimeType)) {
    throw new ValidationError(
      `Unsupported file type '${input.mimeType}'. Allowed: PDF, PNG, JPG, WEBP, CSV, XLSX, DOCX.`,
    );
  }

  const bucket = getStorageBucketName();
  const storagePath = buildTenantStoragePath(
    session.company.id,
    input.referenceType,
    input.referenceId,
    input.fileName,
  );
  const checksumSha256 = createHash("sha256")
    .update(input.fileBytes)
    .digest("hex");

  const { error: uploadError } = await adminStorageClient.storage
    .from(bucket)
    .upload(storagePath, input.fileBytes, {
      contentType: input.mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new DomainError(
      `Storage upload failed: ${uploadError.message}`,
      "STORAGE_UPLOAD_FAILED",
      500,
    );
  }

  const { data, error: dbError } = await supabase
    .from("documents")
    .insert({
      company_id: session.company.id,
      document_type: input.documentType,
      reference_type: input.referenceType,
      reference_id: input.referenceId,
      purchase_order_id: input.purchaseOrderId ?? null,
      file_name: sanitizeFileName(input.fileName),
      mime_type: input.mimeType,
      file_size_bytes: input.fileBytes.byteLength,
      storage_bucket: bucket,
      storage_path: storagePath,
      checksum_sha256: checksumSha256,
      notes: input.notes ?? null,
      uploaded_by: session.user.id,
    })
    .select("*")
    .single<RawDocumentRow>();

  if (dbError || !data) {
    await adminStorageClient.storage.from(bucket).remove([storagePath]);
    throw new DomainError(
      `Failed to save document metadata: ${dbError?.message ?? "unknown"}`,
      "DOCUMENT_METADATA_FAILED",
      500,
    );
  }

  const mapped = mapDocumentRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "document",
    entityId: mapped.id,
    entityNumber: mapped.fileName,
    purchaseOrderId: mapped.purchaseOrderId,
    action: "document.uploaded",
    newValues: {
      documentType: mapped.documentType,
      referenceType: mapped.referenceType,
      referenceId: mapped.referenceId,
      fileName: mapped.fileName,
      fileSizeBytes: mapped.fileSizeBytes,
    },
  });

  return mapped;
}

/**
 * Generates a short-lived signed download URL after verifying company & role authorization.
 */
export async function createDocumentSignedDownloadUrl(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  documentId: string,
  expiresInSeconds = 300,
  options: { inlinePreview?: boolean } = {},
): Promise<{ url: string; fileName: string; mimeType: string }> {
  const { data: doc, error } = await supabase
    .from("documents")
    .select("*")
    .eq("id", documentId)
    .eq("company_id", session.company.id)
    .eq("is_archived", false)
    .maybeSingle<RawDocumentRow>();

  if (error || !doc) {
    throw new NotFoundError("Document not found.");
  }

  if (
    !canViewPricing(session.user.role) &&
    FINANCIAL_DOCUMENT_CATEGORIES.has(doc.document_type)
  ) {
    throw new PermissionDeniedError(
      "Warehouse role cannot access financial documents.",
    );
  }

  if (!doc.storage_path.startsWith(`${session.company.id}/`)) {
    throw new PermissionDeniedError(
      "Document storage path does not belong to the active company.",
    );
  }

  const { data: signed, error: signErr } = await adminStorageClient.storage
    .from(doc.storage_bucket)
    .createSignedUrl(
      doc.storage_path,
      expiresInSeconds,
      options.inlinePreview ? undefined : { download: doc.file_name },
    );

  if (signErr || !signed?.signedUrl) {
    throw new DomainError(
      `Failed to generate download URL: ${signErr?.message ?? "unknown"}`,
      "SIGNED_URL_FAILED",
      500,
    );
  }

  return {
    url: signed.signedUrl,
    fileName: doc.file_name,
    mimeType: doc.mime_type,
  };
}

/**
 * Soft-archives a document metadata row (never hard deletes).
 */
export async function archiveDocumentRecord(
  supabase: SupabaseClient,
  session: UserSessionContext,
  documentId: string,
  reason?: string | null,
): Promise<void> {
  const { data: existing, error: findErr } = await supabase
    .from("documents")
    .select("id, file_name, purchase_order_id, is_archived")
    .eq("id", documentId)
    .eq("company_id", session.company.id)
    .maybeSingle<{
      id: string;
      file_name: string;
      purchase_order_id: string | null;
      is_archived: boolean;
    }>();

  if (findErr || !existing) {
    throw new NotFoundError("Document not found.");
  }
  if (existing.is_archived) return;

  const { error } = await supabase
    .from("documents")
    .update({
      is_archived: true,
      archived_at: new Date().toISOString(),
      archived_by: session.user.id,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id);

  if (error) {
    throw new DomainError(
      `Failed to archive document: ${error.message}`,
      "DOCUMENT_ARCHIVE_FAILED",
      500,
    );
  }

  await recordAuditLog(supabase, session, {
    entityType: "document",
    entityId: existing.id,
    entityNumber: existing.file_name,
    purchaseOrderId: existing.purchase_order_id,
    action: "document.archived",
    reason: reason ?? null,
  });
}
