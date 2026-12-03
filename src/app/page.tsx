import {
  ArrowRight,
  CheckCircle2,
  Database,
  FileText,
  Layers,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getOptionalSession } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export const dynamic = "force-dynamic";

const LIFECYCLE_CHAIN = [
  "Quotation",
  "Customer PO",
  "Sales Order",
  "Purchase Request",
  "Surat Jalan",
  "BAST",
  "Delivery Receipt",
  "Proforma Invoice",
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
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-6 px-6 py-12">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Badge variant="info">Phase 2 Ready</Badge>
          <Badge variant={supabaseReady ? "success" : "warning"}>
            {supabaseReady
              ? "Supabase Env Configured"
              : "Supabase Env Pending"}
          </Badge>
        </div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
          Transflow
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
          Integrated Sales &amp; Transaction Management System built on a
          Single Source of Truth architecture connecting pre-sales, fulfillment,
          handover, billing, tax compliance, and collections.
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          <Link href="/login">
            <Button>
              Sign in to Workspace
              <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
          <Link href="/setup">
            <Button variant="outline">First-Time Company Setup</Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Database className="h-4 w-4 text-blue-600" />
              Database &amp; Migrations
            </CardTitle>
            <CardDescription>
              9 ordered PostgreSQL migrations with RLS &amp; immutability guards
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2 text-xs text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              <span>39 domain tables &amp; 4 analytical views ready</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="h-4 w-4 text-blue-600" />
              Auth, RBAC &amp; Settings
            </CardTitle>
            <CardDescription>
              Multi-company auth, 4-role RBAC, atomic numbering &amp; audit logs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2 text-xs text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              <span>Admin, Sales, Finance &amp; Warehouse isolation</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Layers className="h-4 w-4 text-blue-600" />
              Next Milestone: Phase 3
            </CardTitle>
            <CardDescription>
              Customer Database, Multi-PIC Contacts &amp; Transaction Summary
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <FileText className="h-4 w-4" />
              <span>
                {supabaseReady
                  ? "Sign in or initialize workspace to begin"
                  : "Set Supabase env vars in .env.local or Vercel"}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Integrated Transaction Lifecycle (Single Source of Truth)
          </CardTitle>
          <CardDescription>
            Every document links via foreign key to the originating Customer PO
            workspace.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            {LIFECYCLE_CHAIN.map((step, index) => (
              <div key={step} className="flex items-center gap-2">
                <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700">
                  {step}
                </span>
                {index < LIFECYCLE_CHAIN.length - 1 ? (
                  <span className="text-xs text-slate-400">&rarr;</span>
                ) : null}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
