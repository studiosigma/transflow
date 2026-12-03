export interface SupabasePublicEnv {
  url: string;
  anonKey: string;
}

export interface SupabaseServiceEnv extends SupabasePublicEnv {
  serviceRoleKey: string;
}

/**
 * Checks whether public Supabase environment variables are configured.
 */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  );
}

/**
 * Returns validated public Supabase configuration for browser/SSR clients.
 */
export function getSupabasePublicEnv(): SupabasePublicEnv {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing Supabase public configuration. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }

  return { url, anonKey };
}

/**
 * Returns validated service-role Supabase configuration (server-only).
 */
export function getSupabaseServiceEnv(): SupabaseServiceEnv {
  const { url, anonKey } = getSupabasePublicEnv();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_SERVICE_ROLE_KEY environment variable for privileged server operations.",
    );
  }

  return { url, anonKey, serviceRoleKey };
}
