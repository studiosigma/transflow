"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  attachBastDocument,
  createBast,
  getBastAvailabilityForSuratJalan,
  getServiceBastAvailabilityForPo,
  transitionBastStatus,
  updateBastMetadata,
} from "@/services/bast.service";
import {
  attachDeliveryReceiptDocument,
  createDeliveryReceipt,
  transitionDeliveryReceiptStatus,
} from "@/services/delivery-receipt.service";
import type { BastItemAvailability } from "@/types/domain";

function revalidatePhase9Paths(poId?: string | null, bastId?: string | null) {
  revalidatePath("/bast");
  revalidatePath("/deliveries");
  revalidatePath("/purchase-orders");
  revalidatePath("/sales-orders");
  if (poId) {
    revalidatePath(`/purchase-orders/${poId}`);
  }
  if (bastId) {
    revalidatePath(`/bast/${bastId}`);
  }
}

export async function getBastAvailabilityAction(input: {
  mode: "surat_jalan" | "service_po";
  sourceId: string;
}): Promise<ActionResult<BastItemAvailability[]>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const items =
      input.mode === "surat_jalan"
        ? await getBastAvailabilityForSuratJalan(supabase, session, input.sourceId)
        : await getServiceBastAvailabilityForPo(supabase, session, input.sourceId);
    return {
      ok: true,
      message: "BAST quantity availability loaded.",
      data: items,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createBastAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createBast(supabase, session, payload);
    revalidatePhase9Paths(created.purchaseOrderId, created.id);
    if (created.deliveryOrderId) {
      revalidatePath(`/deliveries/${created.deliveryOrderId}`);
    }
    return {
      ok: true,
      message: `BAST ${created.bastNumber} created (${created.status}).`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateBastMetadataAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateBastMetadata(supabase, session, payload);
    revalidatePhase9Paths(updated.purchaseOrderId, updated.id);
    return {
      ok: true,
      message: `BAST ${updated.bastNumber} handover metadata updated.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionBastStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionBastStatus(supabase, session, payload);
    revalidatePhase9Paths(updated.purchaseOrderId, updated.id);
    if (updated.deliveryOrderId) {
      revalidatePath(`/deliveries/${updated.deliveryOrderId}`);
    }
    return {
      ok: true,
      message: `BAST ${updated.bastNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadBastDocumentAction(
  bastId: string,
  kind: "signature" | "attachment",
  formData: FormData,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    const notesEntry = formData.get("notes");

    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return { ok: false, error: "Select a valid signature or scan file." };
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    await attachBastDocument(supabase, adminClient, session, bastId, kind, {
      fileName: fileEntry.name || `${kind}.png`,
      mimeType: fileEntry.type || "image/png",
      fileBytes: new Uint8Array(arrayBuffer),
      notes:
        typeof notesEntry === "string" && notesEntry.trim()
          ? notesEntry.trim()
          : null,
    });

    revalidatePhase9Paths(null, bastId);
    return {
      ok: true,
      message:
        kind === "signature"
          ? "Receiver signature saved and linked to BAST."
          : `Attachment ${fileEntry.name} uploaded to BAST.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createDeliveryReceiptAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createDeliveryReceipt(supabase, session, payload);
    revalidatePhase9Paths(created.purchaseOrderId, created.bastId);
    if (created.deliveryOrderId) {
      revalidatePath(`/deliveries/${created.deliveryOrderId}`);
    }
    return {
      ok: true,
      message: `Delivery Receipt ${created.receiptNumber} recorded.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionDeliveryReceiptStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionDeliveryReceiptStatus(
      supabase,
      session,
      payload,
    );
    revalidatePhase9Paths(updated.purchaseOrderId, updated.bastId);
    return {
      ok: true,
      message: `Delivery Receipt ${updated.receiptNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadDeliveryReceiptDocumentAction(
  receiptId: string,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    const notesEntry = formData.get("notes");

    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return { ok: false, error: "Select a PDF or image scan to upload." };
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    await attachDeliveryReceiptDocument(
      supabase,
      adminClient,
      session,
      receiptId,
      {
        fileName: fileEntry.name,
        mimeType: fileEntry.type || "application/octet-stream",
        fileBytes: new Uint8Array(arrayBuffer),
        notes:
          typeof notesEntry === "string" && notesEntry.trim()
            ? notesEntry.trim()
            : null,
      },
    );

    revalidatePhase9Paths();
    return {
      ok: true,
      message: `Delivery Receipt file ${fileEntry.name} uploaded.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}
