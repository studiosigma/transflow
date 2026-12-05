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
  removeCompanyLogo,
  toggleCompanyUserActive,
  updateCompanyProfile,
  updateCompanyRolePermission,
  updateCompanySettings,
  updateCompanyUserRole,
  updateTaxRate,
  uploadCompanyLogo,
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

export async function updateRolePermissionAction(
  payload: unknown,
): Promise<ActionResult> {
  try {
    const session = await requireAuth();
    const supabase = await createSupabaseServerClient();
    await updateCompanyRolePermission(supabase, session, payload);
    revalidatePath("/settings");
    return { ok: true, message: "Role permission updated." };
  } catch (err) {
    return toActionError(err);
  }
}
