import { ArrowRight, Building2 } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getOptionalSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

const WORKFLOW_STEPS = [
  "Quotation",
  "Customer PO",
  "Sales Order",
  "Surat Jalan",
  "BAST",
  "Invoice",
  "Faktur Pajak",
  "Payment",
  "Kwitansi",
];

export default async function HomePage() {
  const supabaseReady = isSupabaseConfigured();

  if (supabaseReady) {
    const session = await getOptionalSession();
    if (session) {
      redirect("/dashboard");
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-between px-6 py-10">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Building2 className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-slate-900">
            Transflow
          </span>
        </div>

        <Link
          href="/login"
          className="text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          Sign in
        </Link>
      </header>

      <section className="my-auto space-y-6 py-16">
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
            Sales, fulfillment, and billing in one workspace.
          </h1>
          <p className="max-w-xl text-sm leading-relaxed text-slate-600">
            Track every order from quotation and customer PO through delivery,
            BAST, invoicing, tax compliance, and payment collection.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link href="/login">
            <Button>
              Sign in to workspace
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/setup">
            <Button variant="outline">Set up company</Button>
          </Link>
        </div>

        <div className="border-t border-slate-200 pt-6">
          <p className="mb-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Connected document flow
          </p>
          <p className="text-xs leading-relaxed text-slate-500">
            {WORKFLOW_STEPS.join("  →  ")}
          </p>
        </div>
      </section>

      <footer className="text-xs text-slate-400">
        Transflow Operations &amp; Finance
      </footer>
    </main>
  );
}
