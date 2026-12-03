"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  attachPaymentProof,
  recordPayment,
  transitionPaymentStatus,
} from "@/services/payment.service";
import {
  cancelReceipt,
  issueKwitansiForPayment,
} from "@/services/receipt.service";

function revalidatePaymentPaths(poId?: string | null, invoiceId?: string | null) {
  revalidatePath("/payments");
  revalidatePath("/invoices");
  revalidatePath("/purchase-orders");
  revalidatePath("/customers");
  if (poId) revalidatePath(`/purchase-orders/${poId}`);
  if (invoiceId) revalidatePath(`/invoices/${invoiceId}`);
}

export async function recordPaymentAction(
  payload: unknown,
): Promise<ActionResult<{ id: string; activeReceiptId: string | null }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await recordPayment(supabase, session, payload);
    revalidatePaymentPaths(created.purchaseOrderId, created.invoiceId);
    return {
      ok: true,
      message: created.activeReceiptNumber
        ? `Payment ${created.paymentNumber} confirmed & Kwitansi ${created.activeReceiptNumber} issued.`
        : `Payment ${created.paymentNumber} recorded (${created.status}).`,
      data: {
        id: created.id,
        activeReceiptId: created.activeReceiptId,
      },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionPaymentStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionPaymentStatus(supabase, session, payload);
    revalidatePaymentPaths(updated.purchaseOrderId, updated.invoiceId);
    return {
      ok: true,
      message: `Payment ${updated.paymentNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadPaymentProofAction(
  paymentId: string,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return { ok: false, error: "Select a transfer slip PDF or image." };
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    await attachPaymentProof(supabase, adminClient, session, paymentId, {
      fileName: fileEntry.name,
      mimeType: fileEntry.type || "application/pdf",
      fileBytes: new Uint8Array(arrayBuffer),
    });

    revalidatePaymentPaths();
    return {
      ok: true,
      message: `Payment proof ${fileEntry.name} attached.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function issueKwitansiAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const issued = await issueKwitansiForPayment(supabase, session, payload);
    revalidatePaymentPaths(issued.purchaseOrderId, issued.invoiceId);
    return {
      ok: true,
      message: `Kwitansi ${issued.receiptNumber} issued.`,
      data: { id: issued.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function cancelReceiptAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const cancelled = await cancelReceipt(supabase, session, payload);
    revalidatePaymentPaths(cancelled.purchaseOrderId, cancelled.invoiceId);
    return {
      ok: true,
      message: `Kwitansi ${cancelled.receiptNumber} cancelled.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}
