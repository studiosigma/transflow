import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { SetupForm } from "@/components/modules/auth/setup-form";
import { Alert } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { checkWorkspaceInitialized } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const supabaseReady = isSupabaseConfigured();
  const hasServiceRole = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);

  if (supabaseReady) {
    try {
      const supabase = await createSupabaseServerClient();
      const initialized = await checkWorkspaceInitialized(supabase);
      if (initialized) {
        redirect("/login");
      }
    } catch {
      // Allow rendering setup diagnostic notice if schema isn't migrated yet
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-lg space-y-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white shadow-xs">
            <Building2 className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Initialize Transflow Workspace
          </h1>
          <p className="text-xs text-slate-500">
            Create your first corporate entity, default PPN tax rates, document
            sequences, and Administrator account.
          </p>
        </div>

        {!supabaseReady || !hasServiceRole ? (
          <Alert variant="warning">
            <p className="font-medium">Required Supabase keys missing</p>
            <p className="mt-1 text-xs">
              Configure <code>NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
              <code>SUPABASE_SERVICE_ROLE_KEY</code> before initializing.
            </p>
          </Alert>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Company &amp; Administrator Setup</CardTitle>
            <CardDescription>
              This one-time bootstrap automatically locks once the first admin
              account is created.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SetupForm disabled={!supabaseReady || !hasServiceRole} />
          </CardContent>
        </Card>

        <div className="text-center text-xs text-slate-500">
          Already initialized?{" "}
          <Link href="/login" className="font-medium text-slate-800 underline">
            Sign in instead
          </Link>
        </div>
      </div>
    </main>
  );
}
