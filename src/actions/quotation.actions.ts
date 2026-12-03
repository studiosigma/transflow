"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  createQuotation,
  duplicateQuotation,
  transitionQuotationStatus,
  updateQuotation,
} from "@/services/quotation.service";

export async function createQuotationAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createQuotation(supabase, session, payload);
    revalidatePath("/quotations");
    return {
      ok: true,
      message: `Quotation ${created.quotationNumber} created.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateQuotationAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateQuotation(supabase, session, payload);
    revalidatePath("/quotations");
    revalidatePath(`/quotations/${updated.id}`);
    return {
      ok: true,
      message: `Quotation ${updated.quotationNumber} updated (Rev. ${updated.revisionNo}).`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function transitionQuotationStatusAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await transitionQuotationStatus(supabase, session, payload);
    revalidatePath("/quotations");
    revalidatePath(`/quotations/${updated.id}`);
    return {
      ok: true,
      message: `Quotation ${updated.quotationNumber} marked as ${updated.status}.`,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function duplicateQuotationAction(
  quotationId: string,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const cloned = await duplicateQuotation(supabase, session, quotationId);
    revalidatePath("/quotations");
    return {
      ok: true,
      message: `Created draft copy ${cloned.quotationNumber}.`,
      data: { id: cloned.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}
