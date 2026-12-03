import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { LoginForm } from "@/components/modules/auth/login-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getOptionalSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { checkWorkspaceInitialized } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const supabaseReady = isSupabaseConfigured();

  if (supabaseReady) {
    const session = await getOptionalSession();
    if (session) {
      redirect("/dashboard");
    }
  }

  let initialized = true;
  let dbCheckError: string | null = null;
  if (supabaseReady) {
    try {
      const supabase = await createSupabaseServerClient();
      initialized = await checkWorkspaceInitialized(supabase);
    } catch (err) {
      dbCheckError =
        err instanceof Error
          ? err.message
          : "Could not verify database migrations.";
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              Transflow
            </h1>
            <Badge variant="info">Enterprise</Badge>
          </div>
          <p className="text-xs text-slate-500">
            Integrated Sales &amp; Transaction Management System
          </p>
        </div>

        {!supabaseReady ? (
          <Alert variant="warning">
            <p className="font-medium">Supabase connection not configured</p>
            <p className="mt-1 text-xs">
              Add <code>NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
              <code>SUPABASE_SERVICE_ROLE_KEY</code> to{" "}
              <code>.env.local</code> (or Vercel Project Settings) and run
              migrations{" "}
              <span className="whitespace-nowrap">
                <code>000001</code>–<code>000009</code>
              </span>
              .
            </p>
          </Alert>
        ) : null}

        {dbCheckError ? (
          <Alert variant="warning">
            <p className="font-medium">Database schema check pending</p>
            <p className="mt-1 text-xs">{dbCheckError}</p>
          </Alert>
        ) : null}

        {supabaseReady && !dbCheckError && !initialized ? (
          <Alert variant="info">
            <p className="font-medium">First-time workspace setup available</p>
            <p className="mt-1 text-xs">
              No company or administrator exists yet.{" "}
              <Link
                href="/setup"
                className="font-semibold underline underline-offset-2"
              >
                Initialize Company &amp; Admin
              </Link>
              .
            </p>
          </Alert>
        ) : null}

        {params.error === "auth_callback_failed" ? (
          <Alert variant="destructive">
            Authentication callback failed or expired. Please sign in again.
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Sign in</CardTitle>
            <CardDescription>
              Access your company transaction workspace with your assigned role.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LoginForm nextPath={params.next} disabled={!supabaseReady} />
          </CardContent>
        </Card>

        <div className="text-center text-xs text-slate-500">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 hover:text-slate-800 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to platform overview</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
