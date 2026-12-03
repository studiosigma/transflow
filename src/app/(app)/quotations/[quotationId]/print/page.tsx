import { ArrowLeft, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { Alert } from "@/components/ui/alert";
import { requirePageSession } from "@/lib/auth/session";
import {
  amountToIndonesianWords,
  formatCurrency,
} from "@/lib/decimal/money";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getQuotationDetail } from "@/services/quotation.service";

export const dynamic = "force-dynamic";

export default async function QuotationPrintPage({
  params,
}: {
  params: Promise<{ quotationId: string }>;
}) {
  const { quotationId } = await params;
  const session = await requirePageSession();

  if (session.user.role === "warehouse") {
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
    detail = await getQuotationDetail(supabase, session, quotationId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const { quotation, items, customerAddress, customerNpwp } = detail;
  const company = session.company;
  const terbilang =
    quotation.currency === "IDR"
      ? amountToIndonesianWords(quotation.grandTotal)
      : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={`/quotations/${quotation.id}`}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Quotation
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
            <p className="text-xs text-slate-600">
              {[company.city, company.province, company.postalCode]
                .filter(Boolean)
                .join(", ")}
            </p>
            {company.npwp ? (
              <p className="mt-1 text-xs text-slate-600">
                NPWP: {company.npwp}
              </p>
            ) : null}
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Quotation / Surat Penawaran
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {quotation.quotationNumber}
            </p>
            <p className="text-xs text-slate-600">
              Rev. {quotation.revisionNo} &middot; Status:{" "}
              <span className="uppercase font-medium">
                {quotation.effectiveStatus}
              </span>
            </p>
          </div>
        </header>

        <section className="grid gap-6 py-5 text-xs sm:grid-cols-2">
          <div className="space-y-1">
            <p className="font-semibold uppercase tracking-wider text-slate-500">
              To Customer
            </p>
            <p className="text-sm font-semibold text-slate-900">
              {quotation.customerName}
            </p>
            <p className="text-slate-600">{customerAddress ?? "—"}</p>
            {customerNpwp ? (
              <p className="text-slate-600">NPWP: {customerNpwp}</p>
            ) : null}
            {quotation.customerContactName ? (
              <p className="text-slate-600">
                Attn: {quotation.customerContactName}
              </p>
            ) : null}
          </div>

          <div className="space-y-1 sm:text-right">
            <p className="font-semibold uppercase tracking-wider text-slate-500">
              Quotation Metadata
            </p>
            <p>
              <span className="text-slate-500">Date:</span>{" "}
              {quotation.quotationDate}
            </p>
            <p>
              <span className="text-slate-500">Valid Until:</span>{" "}
              {quotation.validUntil}
            </p>
            <p>
              <span className="text-slate-500">Payment Terms:</span>{" "}
              {quotation.paymentTermsLabel}
            </p>
            <p>
              <span className="text-slate-500">Prepared By:</span>{" "}
              {quotation.salesPersonName ?? "Sales Team"}
            </p>
          </div>
        </section>

        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
              <th className="py-2 pr-2">No</th>
              <th className="py-2 pr-2">SKU / Description</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">Unit Price</th>
              <th className="py-2 pr-2 text-right">Discount</th>
              <th className="py-2 pr-2 text-right">Tax</th>
              <th className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {items.map((item) => (
              <tr key={item.id}>
                <td className="py-2 pr-2">{item.lineNo}</td>
                <td className="py-2 pr-2">
                  <p className="font-medium">{item.productNameSnapshot}</p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {item.skuSnapshot}
                  </p>
                  {item.descriptionSnapshot ? (
                    <p className="text-[11px] text-slate-600">
                      {item.descriptionSnapshot}
                    </p>
                  ) : null}
                </td>
                <td className="py-2 pr-2 text-right font-mono">
                  {Number(item.quantity)} {item.unitSnapshot}
                </td>
                <td className="py-2 pr-2 text-right font-mono">
                  {formatCurrency(item.unitPrice, quotation.currency)}
                </td>
                <td className="py-2 pr-2 text-right font-mono">
                  {formatCurrency(item.discountAmount, quotation.currency)}
                </td>
                <td className="py-2 pr-2 text-right font-mono">
                  {formatCurrency(item.taxAmount, quotation.currency)}
                </td>
                <td className="py-2 text-right font-mono font-semibold">
                  {formatCurrency(item.lineTotal, quotation.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <section className="mt-6 flex flex-col justify-between gap-6 border-t border-slate-300 pt-4 sm:flex-row">
          <div className="max-w-md space-y-2 text-xs text-slate-600">
            {terbilang ? (
              <p>
                <span className="font-semibold text-slate-800">Terbilang:</span>{" "}
                <em>{terbilang}</em>
              </p>
            ) : null}
            {quotation.termsAndConditions ? (
              <div className="whitespace-pre-line">
                <p className="font-semibold text-slate-800">
                  Terms &amp; Conditions:
                </p>
                <p>{quotation.termsAndConditions}</p>
              </div>
            ) : null}
          </div>

          <div className="w-full space-y-1.5 text-xs sm:w-72">
            <div className="flex justify-between">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-mono">
                {formatCurrency(quotation.subtotal, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Discount Total</span>
              <span className="font-mono">
                -{formatCurrency(quotation.discountTotal, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Tax Base (DPP)</span>
              <span className="font-mono">
                {formatCurrency(quotation.taxBase, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Tax Total (PPN)</span>
              <span className="font-mono">
                {formatCurrency(quotation.taxTotal, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
              <span>Grand Total</span>
              <span className="font-mono">
                {formatCurrency(quotation.grandTotal, quotation.currency)}
              </span>
            </div>
          </div>
        </section>

        <footer className="mt-10 grid grid-cols-2 gap-8 text-center text-xs text-slate-600">
          <div>
            <p>Prepared By,</p>
            <div className="h-16" />
            <p className="font-semibold text-slate-900">
              {quotation.salesPersonName ?? company.name}
            </p>
          </div>
          <div>
            <p>Customer Acceptance,</p>
            <div className="h-16" />
            <p className="font-semibold text-slate-900">
              {quotation.customerName}
            </p>
          </div>
        </footer>
      </article>
    </div>
  );
}
