"use server";

import { revalidatePath } from "next/cache";
import { requireAuth } from "@/lib/auth/session";
import { DomainError } from "@/lib/errors/domain-errors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { upsertDocumentSequence } from "@/services/numbering.service";
import {
  createCompanyUser,
  createTaxRate,
  deleteCompanyUser,
  removeCompanyLogo,
  removeCompanySignature,
  removeCompanyUserSignature,
  toggleCompanyUserActive,
  updateCompanyProfile,
  updateCompanyRolePermission,
  updateCompanySettings,
  updateCompanyUserName,
  updateCompanyUserRole,
  updateTaxRate,
  uploadCompanyLogo,
  uploadCompanySignature,
  uploadCompanyUserSignature,
} from "@/services/settings.service";

export interface ActionResult {
  ok: boolean;
  message?: string;
  error?: string;
}

function toActionError(err: unknown): ActionResult {
  if (err instanceof DomainError) {
    return { ok: false, error: err.message };
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : "Unexpected server error.",
  };
}

export async function updateCompanyProfileAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateCompanyProfile(supabase, session, payload);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return { ok: true, message: "Company profile updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadCompanyLogoAction(
  formData: FormData,
): Promise<ActionResult & { logoDocumentId?: string | null }> {
  try {
    const session = await requireAuth();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, error: "Please select an image file to upload." };
    }
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    const updated = await uploadCompanyLogo(supabase, adminClient, session, {
      fileName: file.name,
      mimeType: file.type,
      fileBytes,
    });
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: "Company logo uploaded.",
      logoDocumentId: updated.logoDocumentId ?? null,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function removeCompanyLogoAction(): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await removeCompanyLogo(supabase, session);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return { ok: true, message: "Company logo removed." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadCompanySignatureAction(
  formData: FormData,
): Promise<ActionResult & { signatureDocumentId?: string | null }> {
  try {
    const session = await requireAuth();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return { ok: false, error: "Please select an image file to upload." };
    }
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    const updated = await uploadCompanySignature(supabase, adminClient, session, {
      fileName: file.name,
      mimeType: file.type,
      fileBytes,
    });
    revalidatePath("/settings");
    revalidatePath("/quotations");
    return {
      ok: true,
      message: "Digital signature uploaded.",
      signatureDocumentId: updated.signatureDocumentId ?? null,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function removeCompanySignatureAction(): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await removeCompanySignature(supabase, session);
    revalidatePath("/settings");
    revalidatePath("/quotations");
    return { ok: true, message: "Digital signature removed." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateCompanySettingsAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateCompanySettings(supabase, session, payload);
    revalidatePath("/settings");
    revalidatePath("/dashboard");
    return { ok: true, message: "Company policies & settings updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createTaxRateAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await createTaxRate(supabase, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "Tax rate created." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateTaxRateAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateTaxRate(supabase, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "Tax rate updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function upsertDocumentSequenceAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await upsertDocumentSequence(supabase, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "Document numbering format saved." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createCompanyUserAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();
    await createCompanyUser(supabase, adminClient, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "Team member created." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateCompanyUserRoleAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateCompanyUserRole(supabase, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "User role updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateCompanyUserNameAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateCompanyUserName(supabase, session, payload);
    revalidatePath("/settings");
    revalidatePath("/quotations");
    revalidatePath("/", "layout");
    return { ok: true, message: "User profile updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function uploadCompanyUserSignatureAction(
  formData: FormData,
): Promise<ActionResult & { signatureDocumentId?: string | null }> {
  try {
    const session = await requireAuth();
    const userId = formData.get("userId");
    const file = formData.get("file");
    if (typeof userId !== "string" || !userId) {
      return { ok: false, error: "Target user ID is required." };
    }
    if (!(file instanceof File)) {
      return { ok: false, error: "Please select an image file to upload." };
    }
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();
    const fileBytes = new Uint8Array(await file.arrayBuffer());
    const updated = await uploadCompanyUserSignature(
      supabase,
      adminClient,
      session,
      userId,
      {
        fileName: file.name,
        mimeType: file.type,
        fileBytes,
      },
    );
    revalidatePath("/settings");
    revalidatePath("/quotations");
    revalidatePath("/", "layout");
    return {
      ok: true,
      message: "User signature uploaded.",
      signatureDocumentId: updated.signatureDocumentId ?? null,
    };
  } catch (err) {
    return toActionError(err);
  }
}

export async function removeCompanyUserSignatureAction(
  userId: string,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await removeCompanyUserSignature(supabase, session, userId);
    revalidatePath("/settings");
    revalidatePath("/quotations");
    revalidatePath("/", "layout");
    return { ok: true, message: "User signature removed." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function toggleCompanyUserActiveAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await toggleCompanyUserActive(supabase, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "User status updated." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteCompanyUserAction(
  userId: string,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    const adminClient = createSupabaseAdminClient();
    await deleteCompanyUser(supabase, adminClient, session, userId);
    revalidatePath("/settings");
    return { ok: true, message: "User deleted." };
  } catch (err) {
    return toActionError(err);
  }
}

export async function updateRolePermissionAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateCompanyRolePermission(supabase, session, payload);
    revalidatePath("/settings");
    revalidatePath("/", "layout");
    return { ok: true, message: "Role permission updated." };
  } catch (err) {
    return toActionError(err);
  }
}
