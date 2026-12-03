import { ArrowLeft, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { Alert } from "@/components/ui/alert";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { formatCurrency } from "@/lib/decimal/money";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getProformaDetail } from "@/services/proforma.service";

export const dynamic = "force-dynamic";

export default async function ProformaPrintPage({
  params,
}: {
  params: Promise<{ proformaId: string }>;
}) {
  const { proformaId } = await params;
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">Print Preview Restricted</p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  let detail;
  try {
    detail = await getProformaDetail(supabase, session, proformaId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const { proforma, items, customerAddress, customerNpwp } = detail;
  const company = session.company;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={`/proforma-invoices/${proforma.id}` as "/invoices"}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Proforma
        </Link>
        <PrintButton />
      </div>

      <article className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 text-slate-900 shadow-xs print:max-w-none print:rounded-none print:border-0 print:p-4 print:shadow-none">
        <header className="flex flex-col justify-between gap-4 border-b border-slate-300 pb-5 sm:flex-row">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {company.legalName ?? company.name}
            </h1>
            {company.address ? (
              <p className="mt-1 text-xs text-slate-600">{company.address}</p>
            ) : null}
            {company.npwp ? (
              <p className="mt-1 text-xs text-slate-600">NPWP: {company.npwp}</p>
            ) : null}
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Proforma Invoice
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {proforma.proformaNumber}
            </p>
            <p className="text-xs text-slate-600">
              Date: {proforma.issueDate} &middot; Due: {proforma.dueDate}
            </p>
          </div>
        </header>

        <section className="mt-5 grid gap-6 border-b border-slate-200 pb-5 sm:grid-cols-2 text-xs">
          <div>
            <p className="font-semibold uppercase tracking-wider text-slate-400">
              Customer
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {proforma.customerName}
            </p>
            <p className="mt-1 whitespace-pre-line text-slate-600">
              {customerAddress ?? "—"}
            </p>
            {customerNpwp ? (
              <p className="mt-1 text-slate-600">NPWP: {customerNpwp}</p>
            ) : null}
          </div>

          <div className="space-y-1 sm:text-right">
            <p>
              <span className="text-slate-500">PO Reference:</span>{" "}
              <span className="font-mono font-semibold">{proforma.poNumber}</span>
            </p>
            <p>
              <span className="text-slate-500">Terms:</span>{" "}
              <span className="font-medium">{proforma.paymentTermsLabel}</span>
            </p>
          </div>
        </section>

        <section className="mt-5">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-slate-300 text-slate-600">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-3">SKU &amp; Item</th>
                <th className="py-2 pr-3 text-right">Qty</th>
                <th className="py-2 pr-3 text-right">Unit Price</th>
                <th className="py-2 pr-3 text-right">Tax</th>
                <th className="py-2 text-right">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-2 text-slate-500">{item.lineNo}</td>
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-slate-900">
                      {item.productNameSnapshot}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      {item.skuSnapshot}
                    </p>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {Number(item.quantity)} {item.unitSnapshot}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {formatCurrency(item.unitPrice, proforma.currency)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {formatCurrency(item.taxAmount, proforma.currency)}
                  </td>
                  <td className="py-2.5 text-right font-mono font-semibold">
                    {formatCurrency(item.lineTotal, proforma.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-6 flex justify-end border-t border-slate-300 pt-4 text-xs">
          <div className="w-64 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-600">DPP (Tax Base)</span>
              <span className="font-mono">
                {formatCurrency(proforma.taxBase, proforma.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">PPN (Tax Total)</span>
              <span className="font-mono">
                {formatCurrency(proforma.taxTotal, proforma.currency)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold text-slate-900">
              <span>Proforma Total</span>
              <span className="font-mono">
                {formatCurrency(proforma.grandTotal, proforma.currency)}
              </span>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
}
