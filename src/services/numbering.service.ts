import type { SupabaseClient } from "@supabase/supabase-js";
import { assertPermission } from "@/lib/auth/permissions";
import { DomainError, ValidationError } from "@/lib/errors/domain-errors";
import { documentSequenceUpdateSchema } from "@/lib/validators/settings";
import { recordAuditLog } from "@/services/audit.service";
import type {
  DocumentSequenceConfig,
  NumberSequenceType,
  UserSessionContext,
} from "@/types/domain";

export interface SequenceTypeMeta {
  type: NumberSequenceType;
  label: string;
  defaultPrefix: string;
}

export const SEQUENCE_TYPE_CATALOG: readonly SequenceTypeMeta[] = [
  { type: "QT", label: "Quotation", defaultPrefix: "QT" },
  { type: "PO", label: "Customer PO", defaultPrefix: "PO" },
  { type: "SO", label: "Sales Order", defaultPrefix: "SO" },
  { type: "PR", label: "Purchase Request", defaultPrefix: "PR" },
  { type: "SJ", label: "Surat Jalan", defaultPrefix: "SJ" },
  { type: "BAST", label: "BAST", defaultPrefix: "BAST" },
  { type: "DR", label: "Delivery Receipt / Tanda Terima", defaultPrefix: "DR" },
  { type: "PI", label: "Proforma Invoice", defaultPrefix: "PI" },
  { type: "INV", label: "Invoice", defaultPrefix: "INV" },
  { type: "PAY", label: "Payment", defaultPrefix: "PAY" },
  { type: "KW", label: "Kwitansi", defaultPrefix: "KW" },
  { type: "CN", label: "Credit Note", defaultPrefix: "CN" },
  { type: "DN", label: "Debit Note", defaultPrefix: "DN" },
];

export interface FormatDocumentNumberInput {
  formatTemplate: string;
  prefix: string;
  sequenceValue: number;
  paddingLength: number;
  date?: Date;
}

const ROMAN_MONTHS = [
  "I",
  "II",
  "III",
  "IV",
  "V",
  "VI",
  "VII",
  "VIII",
  "IX",
  "X",
  "XI",
  "XII",
] as const;

/**
 * Formats a document number using the exact placeholder rules implemented in PostgreSQL
 * `generate_document_number` ({PREFIX}, {YYYY}, {YY}, {MM}, {ROMAN_MM}, {SEQ}, {SEQ:N}).
 */
export function formatDocumentNumber(input: FormatDocumentNumberInput): string {
  if (!/\{SEQ(?::\d+)?\}/.test(input.formatTemplate)) {
    throw new ValidationError(
      "Format template must include {SEQ} or {SEQ:N} placeholder.",
    );
  }
  if (!Number.isInteger(input.sequenceValue) || input.sequenceValue < 1) {
    throw new ValidationError("Sequence value must be a positive integer.");
  }
  if (
    !Number.isInteger(input.paddingLength) ||
    input.paddingLength < 3 ||
    input.paddingLength > 10
  ) {
    throw new ValidationError("Padding length must be between 3 and 10.");
  }

  const date = input.date ?? new Date();
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const shortYear = year.slice(-2);
  const monthIdx = date.getUTCMonth();
  const month = String(monthIdx + 1).padStart(2, "0");
  const romanMonth = ROMAN_MONTHS[monthIdx] ?? "I";
  const seqPadded = String(input.sequenceValue).padStart(
    input.paddingLength,
    "0",
  );

  return input.formatTemplate
    .replaceAll("{PREFIX}", input.prefix.trim())
    .replaceAll("{YYYY}", year)
    .replaceAll("{YY}", shortYear)
    .replaceAll("{ROMAN_MM}", romanMonth)
    .replaceAll("{MM}", month)
    .replace(/\{SEQ(?::\d+)?\}/g, seqPadded);
}

interface RawSequenceRow {
  id: string;
  company_id: string;
  sequence_type: NumberSequenceType;
  fiscal_year: number;
  prefix: string;
  format_template: string;
  padding_length: number;
  reset_yearly: boolean;
  last_value: number;
  updated_at: string;
}

function mapSequenceRow(row: RawSequenceRow): DocumentSequenceConfig {
  return {
    id: row.id,
    companyId: row.company_id,
    sequenceType: row.sequence_type,
    fiscalYear: row.fiscal_year,
    prefix: row.prefix,
    formatTemplate: row.format_template,
    paddingLength: row.padding_length,
    resetYearly: row.reset_yearly,
    lastValue: row.last_value,
    updatedAt: row.updated_at,
  };
}

/**
 * Atomically generates the next immutable document number via PostgreSQL RPC.
 */
export async function generateNextDocumentNumber(
  supabase: SupabaseClient,
  session: UserSessionContext,
  sequenceType: NumberSequenceType,
  docDate?: string,
): Promise<string> {
  const effectiveDate = docDate ?? new Date().toISOString().slice(0, 10);
  const { data, error } = await supabase.rpc("generate_document_number", {
    p_company_id: session.company.id,
    p_sequence_type: sequenceType,
    p_doc_date: effectiveDate,
  });

  if (error || typeof data !== "string" || data.trim() === "") {
    throw new DomainError(
      `Failed to generate atomic document number for ${sequenceType}: ${error?.message ?? "empty result"}`,
      "NUMBER_GENERATION_FAILED",
      500,
    );
  }

  return data;
}

/**
 * Lists all configured document numbering sequences for the active company.
 */
export async function listDocumentSequences(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<DocumentSequenceConfig[]> {
  const { data, error } = await supabase
    .from("document_sequences")
    .select("*")
    .eq("company_id", session.company.id)
    .order("fiscal_year", { ascending: false })
    .order("sequence_type", { ascending: true })
    .returns<RawSequenceRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load document sequences: ${error.message}`,
      "SEQUENCE_READ_FAILED",
      500,
    );
  }

  return (data ?? []).map(mapSequenceRow);
}

/**
 * Updates or initializes a document numbering format without ever decreasing `last_value`.
 */
export async function upsertDocumentSequence(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<DocumentSequenceConfig> {
  assertPermission(session, "system.manage_settings");
  const parsed = documentSequenceUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid sequence configuration.",
    );
  }

  const input = parsed.data;
  const targetFiscalYear = input.resetYearly ? input.fiscalYear : 0;

  const { data: existing } = await supabase
    .from("document_sequences")
    .select("*")
    .eq("company_id", session.company.id)
    .eq("sequence_type", input.sequenceType)
    .eq("fiscal_year", targetFiscalYear)
    .maybeSingle<RawSequenceRow>();

  let saved: RawSequenceRow;
  if (existing) {
    const { data, error } = await supabase
      .from("document_sequences")
      .update({
        prefix: input.prefix.toUpperCase(),
        format_template: input.formatTemplate,
        padding_length: input.paddingLength,
        reset_yearly: input.resetYearly,
      })
      .eq("id", existing.id)
      .eq("company_id", session.company.id)
      .select("*")
      .single<RawSequenceRow>();

    if (error || !data) {
      throw new DomainError(
        `Failed to update document sequence: ${error?.message ?? "unknown"}`,
        "SEQUENCE_UPDATE_FAILED",
        500,
      );
    }
    saved = data;
  } else {
    const { data, error } = await supabase
      .from("document_sequences")
      .insert({
        company_id: session.company.id,
        sequence_type: input.sequenceType,
        fiscal_year: targetFiscalYear,
        prefix: input.prefix.toUpperCase(),
        format_template: input.formatTemplate,
        padding_length: input.paddingLength,
        reset_yearly: input.resetYearly,
        last_value: 0,
      })
      .select("*")
      .single<RawSequenceRow>();

    if (error || !data) {
      throw new DomainError(
        `Failed to create document sequence: ${error?.message ?? "unknown"}`,
        "SEQUENCE_CREATE_FAILED",
        500,
      );
    }
    saved = data;
  }

  await recordAuditLog(supabase, session, {
    entityType: "document_sequence",
    entityId: saved.id,
    entityNumber: `${saved.sequence_type}-${saved.fiscal_year}`,
    action: existing ? "sequence.updated" : "sequence.created",
    oldValues: existing
      ? {
          prefix: existing.prefix,
          formatTemplate: existing.format_template,
          paddingLength: existing.padding_length,
          resetYearly: existing.reset_yearly,
        }
      : null,
    newValues: {
      prefix: saved.prefix,
      formatTemplate: saved.format_template,
      paddingLength: saved.padding_length,
      resetYearly: saved.reset_yearly,
    },
  });

  return mapSequenceRow(saved);
}
