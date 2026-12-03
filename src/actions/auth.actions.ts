"use server";

import { redirect } from "next/navigation";
import { DomainError } from "@/lib/errors/domain-errors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  bootstrapSetupSchema,
  loginSchema,
} from "@/lib/validators/settings";
import { initializeWorkspaceWithAdmin } from "@/services/settings.service";

export interface AuthActionState {
  error?: string;
}

function resolveSafeRedirect(rawNext: FormDataEntryValue | null): string {
  if (
    typeof rawNext === "string" &&
    rawNext.startsWith("/") &&
    !rawNext.startsWith("//")
  ) {
    return rawNext;
  }
  return "/dashboard";
}

export async function signInAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      error:
        "Supabase environment variables are missing. Configure .env.local or Vercel environment variables first.",
    };
  }

  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid login credentials.",
    };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error || !data.user) {
    return { error: error?.message ?? "Invalid email or password." };
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id, is_active")
    .eq("id", data.user.id)
    .maybeSingle<{ id: string; is_active: boolean }>();

  if (!profile || !profile.is_active) {
    await supabase.auth.signOut();
    return {
      error:
        "Your account is inactive or not assigned to an active company. Contact your Administrator.",
    };
  }

  const target = resolveSafeRedirect(formData.get("next"));
  redirect(target as "/dashboard");
}

export async function setupWorkspaceAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  if (!isSupabaseConfigured()) {
    return {
      error:
        "Supabase environment variables are missing. Configure .env.local or Vercel environment variables first.",
    };
  }

  const parsed = bootstrapSetupSchema.safeParse({
    companyCode: formData.get("companyCode"),
    companyName: formData.get("companyName"),
    legalName: formData.get("legalName"),
    npwp: formData.get("npwp"),
    defaultCurrency: formData.get("defaultCurrency") || "IDR",
    adminFullName: formData.get("adminFullName"),
    adminEmail: formData.get("adminEmail"),
    adminPassword: formData.get("adminPassword"),
  });

  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Invalid workspace setup input.",
    };
  }

  try {
    const adminClient = createSupabaseAdminClient();
    await initializeWorkspaceWithAdmin(adminClient, parsed.data);

    const supabase = await createSupabaseServerClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: parsed.data.adminEmail,
      password: parsed.data.adminPassword,
    });

    if (signInError) {
      return {
        error: `Company created, but automatic sign-in failed: ${signInError.message}`,
      };
    }
  } catch (err) {
    if (err instanceof DomainError) {
      return { error: err.message };
    }
    return {
      error:
        err instanceof Error
          ? err.message
          : "Unexpected error during workspace initialization.",
    };
  }

  redirect("/dashboard");
}

export async function signOutAction(): Promise<void> {
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }
  redirect("/login");
}
