"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createDeliveryOrder,
  getPoDeliveryAvailability,
  transitionDeliveryStatus,
} from "@/services/delivery.service";
import type {
  PoDeliveryFulfillmentStatus,
  PoItemDeliveryAvailability,
} from "@/types/domain";

export async function createDeliveryOrderAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createDeliveryOrder(supabase, session, payload);
    revalidatePath("/deliveries");
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${created.purchaseOrderId}`);
    revalidatePath("/sales-orders");
    if (created.salesOrderId) {
      revalidatePath(`/sales-orders/${created.salesOrderId}`);
    }
    return {
      ok: true,
      message: `Surat Jalan ${created.sjNumber} created (${created.status}).`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionDeliveryStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionDeliveryStatus(supabase, session, payload);
    revalidatePath("/deliveries");
    revalidatePath(`/deliveries/${updated.id}`);
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${updated.purchaseOrderId}`);
    revalidatePath("/sales-orders");
    if (updated.salesOrderId) {
      revalidatePath(`/sales-orders/${updated.salesOrderId}`);
    }
    return {
      ok: true,
      message: `Surat Jalan ${updated.sjNumber} updated to '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function getPoAvailabilityAction(
  purchaseOrderId: string,
): Promise<
  ActionResult<{
    deliveryStatus: PoDeliveryFulfillmentStatus;
    items: PoItemDeliveryAvailability[];
  }>
> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const summary = await getPoDeliveryAvailability(
      supabase,
      session,
      purchaseOrderId,
    );
    return {
      ok: true,
      message: "PO delivery availability loaded.",
      data: summary,
    };
  } catch (err) {
    return toActionError(err);
  }
}
