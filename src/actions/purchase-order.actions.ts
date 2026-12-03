"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  attachPurchaseOrderSourceDocument,
  convertQuotationToPurchaseOrder,
  createPurchaseOrder,
  transitionPurchaseOrderStatus,
  updatePurchaseOrder,
} from "@/services/purchase-order.service";
import { archiveDocumentRecord } from "@/services/storage.service";

export async function createPurchaseOrderAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createPurchaseOrder(supabase, session, payload);
    revalidatePath("/purchase-orders");
    return {
      ok: true,
      message: `Customer PO ${created.poNumber} recorded.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function convertQuotationToPoAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await convertQuotationToPurchaseOrder(
      supabase,
      session,
      payload,
    );
    revalidatePath("/purchase-orders");
    revalidatePath("/quotations");
    if (created.quotationId) {
      revalidatePath(`/quotations/${created.quotationId}`);
    }
    return {
      ok: true,
      message: `Converted Quotation into Customer PO ${created.poNumber}.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updatePurchaseOrderAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updatePurchaseOrder(supabase, session, payload);
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${updated.id}`);
    return {
      ok: true,
      message: `Customer PO ${updated.poNumber} updated.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionPurchaseOrderStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionPurchaseOrderStatus(
      supabase,
      session,
      payload,
    );
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${updated.id}`);
    return {
      ok: true,
      message: `Customer PO ${updated.poNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadPurchaseOrderDocumentAction(
  poId: string,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    const notesEntry = formData.get("notes");

    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return { ok: false, error: "Select a PDF or scan file to upload." };
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    await attachPurchaseOrderSourceDocument(
      supabase,
      adminClient,
      session,
      poId,
      {
        fileName: fileEntry.name,
        mimeType: fileEntry.type || "application/octet-stream",
        fileBytes: new Uint8Array(arrayBuffer),
        notes:
          typeof notesEntry === "string" && notesEntry.trim()
            ? notesEntry.trim()
            : null,
        setAsSourceDocument: true,
      },
    );

    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${poId}`);
    return { ok: true, message: `Customer PO file ${fileEntry.name} uploaded.` };
  } catch (err) {
    return toActionError(err);
  }
}

export async function archivePurchaseOrderDocumentAction(
  poId: string,
  documentId: string,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await archiveDocumentRecord(
      supabase,
      session,
      documentId,
      "Archived from Customer PO Detail",
    );
    revalidatePath(`/purchase-orders/${poId}`);
    return { ok: true, message: "Attachment archived." };
  } catch (err) {
    return toActionError(err);
  }
}
