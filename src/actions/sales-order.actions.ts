"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createPurchaseRequest,
  transitionPurchaseRequestStatus,
} from "@/services/purchase-request.service";
import {
  createSalesOrderFromPo,
  transitionSalesOrderStatus,
} from "@/services/sales-order.service";

export async function createSalesOrderAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createSalesOrderFromPo(supabase, session, payload);
    revalidatePath("/sales-orders");
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${created.purchaseOrderId}`);
    return {
      ok: true,
      message: `Sales Order ${created.soNumber} created.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionSalesOrderStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionSalesOrderStatus(supabase, session, payload);
    revalidatePath("/sales-orders");
    revalidatePath(`/sales-orders/${updated.id}`);
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${updated.purchaseOrderId}`);
    return {
      ok: true,
      message: `Sales Order ${updated.soNumber} marked as '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createPurchaseRequestAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createPurchaseRequest(supabase, session, payload);
    revalidatePath("/sales-orders");
    revalidatePath("/purchase-orders");
    revalidatePath(`/purchase-orders/${created.purchaseOrderId}`);
    if (created.salesOrderId) {
      revalidatePath(`/sales-orders/${created.salesOrderId}`);
    }
    return {
      ok: true,
      message: `Purchase Request ${created.prNumber} created.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionPurchaseRequestStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionPurchaseRequestStatus(
      supabase,
      session,
      payload,
    );
    revalidatePath("/sales-orders");
    revalidatePath(`/purchase-requests/${updated.id}`);
    if (updated.salesOrderId) {
      revalidatePath(`/sales-orders/${updated.salesOrderId}`);
    }
    return {
      ok: true,
      message: `Purchase Request ${updated.prNumber} marked as '${updated.status}'.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}
