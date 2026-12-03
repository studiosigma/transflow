"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createCreditNote,
  createDebitNote,
  transitionCreditNoteStatus,
  transitionDebitNoteStatus,
} from "@/services/adjustment-note.service";
import {
  createInvoice,
  getPoInvoiceAvailability,
  reissueCancelledInvoice,
  transitionInvoiceStatus,
  updateInvoiceDraft,
} from "@/services/invoice.service";
import {
  convertProformaToInvoice,
  createProformaInvoice,
  transitionProformaStatus,
} from "@/services/proforma.service";

function revalidateBillingPaths(
  poId?: string | null,
  invoiceId?: string | null,
  proformaId?: string | null,
) {
  revalidatePath("/invoices");
  revalidatePath("/proforma-invoices");
  revalidatePath("/purchase-orders");
  revalidatePath("/customers");
  if (poId) revalidatePath(`/purchase-orders/${poId}`);
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`);
  if (proformaId) revalidatePath(`/proforma-invoices/${proformaId}`);
}

export async function getPoInvoiceAvailabilityAction(
  purchaseOrderId: string,
) {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const data = await getPoInvoiceAvailability(
      supabase,
      session,
      purchaseOrderId,
    );
    return { ok: true as const, message: "Invoice availability loaded.", data };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createInvoiceAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createInvoice(supabase, session, payload);
    revalidateBillingPaths(created.purchaseOrderId, created.id);
    return {
      ok: true,
      message: `Invoice ${created.invoiceNumber} created (${created.status}).`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateInvoiceDraftAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateInvoiceDraft(supabase, session, payload);
    revalidateBillingPaths(updated.purchaseOrderId, updated.id);
    return {
      ok: true,
      message: `Draft Invoice ${updated.invoiceNumber} updated.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionInvoiceStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionInvoiceStatus(supabase, session, payload);
    revalidateBillingPaths(updated.purchaseOrderId, updated.id);
    return {
      ok: true,
      message: `Invoice ${updated.invoiceNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function reissueCancelledInvoiceAction(
  cancelledInvoiceId: string,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await reissueCancelledInvoice(
      supabase,
      session,
      cancelledInvoiceId,
    );
    revalidateBillingPaths(created.purchaseOrderId, created.id);
    revalidateBillingPaths(created.purchaseOrderId, cancelledInvoiceId);
    return {
      ok: true,
      message: `Replacement Draft Invoice ${created.invoiceNumber} created.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createProformaInvoiceAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createProformaInvoice(supabase, session, payload);
    revalidateBillingPaths(created.purchaseOrderId, null, created.id);
    return {
      ok: true,
      message: `Proforma Invoice ${created.proformaNumber} created (${created.status}).`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionProformaStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionProformaStatus(supabase, session, payload);
    revalidateBillingPaths(updated.purchaseOrderId, null, updated.id);
    return {
      ok: true,
      message: `Proforma ${updated.proformaNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function convertProformaToInvoiceAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const invoice = await convertProformaToInvoice(supabase, session, payload);
    revalidateBillingPaths(
      invoice.purchaseOrderId,
      invoice.id,
      invoice.proformaInvoiceId,
    );
    return {
      ok: true,
      message: `Converted Proforma into Invoice ${invoice.invoiceNumber}.`,
      data: { id: invoice.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createAdjustmentNoteAction(
  noteType: "credit_note" | "debit_note",
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created =
      noteType === "credit_note"
        ? await createCreditNote(supabase, session, payload)
        : await createDebitNote(supabase, session, payload);
    revalidateBillingPaths(created.purchaseOrderId, created.invoiceId);
    return {
      ok: true,
      message: `${noteType === "credit_note" ? "Credit Note" : "Debit Note"} ${created.noteNumber} created.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionAdjustmentNoteStatusAction(
  noteType: "credit_note" | "debit_note",
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated =
      noteType === "credit_note"
        ? await transitionCreditNoteStatus(supabase, session, payload)
        : await transitionDebitNoteStatus(supabase, session, payload);
    revalidateBillingPaths(updated.purchaseOrderId, updated.invoiceId);
    return {
      ok: true,
      message: `${updated.noteNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}
