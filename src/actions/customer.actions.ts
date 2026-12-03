"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { type ActionResult, toActionError } from "@/lib/errors/action-result";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  addCustomerContact,
  attachCustomerDocument,
  createCustomer,
  removeCustomerDocument,
  setCustomerArchiveStatus,
  updateCustomer,
  updateCustomerContact,
} from "@/services/customer.service";

export async function createCustomerAction(
  payload: unknown,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const created = await createCustomer(supabase, session, payload);
    revalidatePath("/customers");
    return {
      ok: true,
      message: `Customer ${created.companyName} created.`,
      data: { id: created.id },
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateCustomerAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateCustomer(supabase, session, payload);
    revalidatePath("/customers");
    revalidatePath(`/customers/${updated.id}`);
    return { ok: true, message: "Customer profile updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function setCustomerArchiveAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await setCustomerArchiveStatus(supabase, session, payload);
    revalidatePath("/customers");
    revalidatePath(`/customers/${updated.id}`);
    return {
      ok: true,
      message: updated.archivedAt
        ? "Customer archived."
        : "Customer restored to active directory.",
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function addCustomerContactAction(
  customerId: string,
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await addCustomerContact(supabase, session, customerId, payload);
    revalidatePath("/customers");
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, message: "PIC contact added." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateCustomerContactAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const updated = await updateCustomerContact(supabase, session, payload);
    revalidatePath("/customers");
    revalidatePath(`/customers/${updated.customerId}`);
    return { ok: true, message: "PIC contact updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadCustomerDocumentAction(
  customerId: string,
  formData: FormData,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();

    const fileEntry = formData.get("file");
    const notesEntry = formData.get("notes");

    if (!(fileEntry instanceof File) || fileEntry.size === 0) {
      return { ok: false, error: "Select a file to upload." };
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    await attachCustomerDocument(supabase, adminClient, session, customerId, {
      fileName: fileEntry.name,
      mimeType: fileEntry.type || "application/octet-stream",
      fileBytes: new Uint8Array(arrayBuffer),
      notes: typeof notesEntry === "string" && notesEntry.trim() ? notesEntry.trim() : null,
    });

    revalidatePath(`/customers/${customerId}`);
    return { ok: true, message: `Document ${fileEntry.name} uploaded.` };
  } catch (err) {
    return toActionError(err);
  }
}

export async function archiveCustomerDocumentAction(
  customerId: string,
  documentId: string,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await removeCustomerDocument(supabase, session, documentId);
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, message: "Document archived." };
  } catch (err) {
    return toActionError(err);
  }
}
