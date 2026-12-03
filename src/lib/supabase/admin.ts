import { createClient } from "@supabase/supabase-js";
import { getSupabaseServiceEnv } from "./env";

/**
 * Creates a privileged server-only Supabase client bypassing RLS.
 * Only invoke inside trusted server services after explicit RBAC and tenant checks.
 */
export function createSupabaseAdminClient() {
  const { url, serviceRoleKey } = getSupabaseServiceEnv();

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
