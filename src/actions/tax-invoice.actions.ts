"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  cancelTaxInvoice,
  uploadAndLinkTaxInvoice,
} from "@/services/tax-invoice.service";

function revalidateTaxPaths(poId?: string | null, invoiceId?: string | null) {
  revalidatePath("/tax-invoices");
  revalidatePath("/invoices");
  revalidatePath("/purchase-orders");
  if (poId) revalidatePath(`/purchase-orders/${poId}`);
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`);
}

export async function uploadTaxInvoiceAction(
  formData: FormData,
): Promise<ActionResult<{ id: string; hasMismatch: boolean }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return {
        ok: false,
        error: "Select a Faktur Pajak PDF or scan image to upload.",
      };
    }

    const payload = {
      invoiceId: formData.get("invoiceId"),
      taxInvoiceNumber: formData.get("taxInvoiceNumber"),
      taxInvoiceDate: formData.get("taxInvoiceDate"),
      dpp: formData.get("dpp"),
      ppn: formData.get("ppn"),
      taxRatePercent: formData.get("taxRatePercent") ?? "11",
      replaceExistingActive:
        formData.get("replaceExistingActive") === "true" ||
        formData.get("replaceExistingActive") === "on",
      notes: formData.get("notes"),
    };

    const arrayBuffer = await fileEntry.arrayBuffer();
    const created = await uploadAndLinkTaxInvoice(
      supabase,
      adminClient,
      session,
      payload,
      {
        fileName: fileEntry.name,
        mimeType: fileEntry.type || "application/pdf",
        fileBytes: new Uint8Array(arrayBuffer),
      },
    );

    revalidateTaxPaths(created.purchaseOrderId, created.invoiceId);
    return {
      ok: true,
      message: created.mismatch.hasMismatch
        ? `Faktur Pajak ${created.taxInvoiceNumber} uploaded, with DPP/PPN mismatch alert.`
        : `Faktur Pajak ${created.taxInvoiceNumber} uploaded and linked cleanly.`,
      data: { id: created.id, hasMismatch: created.mismatch.hasMismatch },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function cancelTaxInvoiceAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const cancelled = await cancelTaxInvoice(supabase, session, payload);
    revalidateTaxPaths(cancelled.purchaseOrderId, cancelled.invoiceId);
    return {
      ok: true,
      message: `Faktur Pajak ${cancelled.taxInvoiceNumber} cancelled.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}
