import { ArrowLeft, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { Alert } from "@/components/ui/alert";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import {
  amountToIndonesianWords,
  formatCurrency,
  toDecimal,
} from "@/lib/decimal/money";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getInvoiceDetail } from "@/services/invoice.service";

export const dynamic = "force-dynamic";

export default async function InvoicePrintPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const { invoiceId } = await params;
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
    detail = await getInvoiceDetail(supabase, session, invoiceId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const {
    invoice,
    items,
    customerAddress,
    customerBillingAddress,
    customerNpwp,
  } = detail;
  const company = session.company;
  const terbilang =
    invoice.currency === "IDR"
      ? amountToIndonesianWords(invoice.netInvoiceTotal)
      : null;
  const requiresMeterai =
    invoice.currency === "IDR" && toDecimal(invoice.netInvoiceTotal).gt(5_000_000);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={`/invoices/${invoice.id}` as "/invoices"}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Invoice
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
              <p className="mt-1 text-xs text-slate-600">NPWP: {company.npwp}</p>
            ) : null}
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Commercial Invoice / Tagihan
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {invoice.invoiceNumber}
            </p>
            <p className="text-xs text-slate-600">
              Status:{" "}
              <span className="font-medium uppercase">
                {invoice.effectiveStatus}
              </span>
            </p>
          </div>
        </header>

        <section className="mt-5 grid gap-6 border-b border-slate-200 pb-5 sm:grid-cols-2 text-xs">
          <div>
            <p className="font-semibold uppercase tracking-wider text-slate-400">
              Bill To
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {invoice.customerName}
            </p>
            <p className="mt-1 whitespace-pre-line text-slate-600">
              {customerBillingAddress ?? customerAddress ?? "—"}
            </p>
            {customerNpwp ? (
              <p className="mt-1 text-slate-600">NPWP: {customerNpwp}</p>
            ) : null}
          </div>

          <div className="space-y-1 sm:text-right">
            <p>
              <span className="text-slate-500">Invoice Date:</span>{" "}
              <span className="font-medium">{invoice.invoiceDate}</span>
            </p>
            <p>
              <span className="text-slate-500">Due Date:</span>{" "}
              <span className="font-medium">{invoice.dueDate}</span>
            </p>
            <p>
              <span className="text-slate-500">Terms:</span>{" "}
              <span className="font-medium">{invoice.paymentTermsLabel}</span>
            </p>
            <p>
              <span className="text-slate-500">PO Reference:</span>{" "}
              <span className="font-mono font-semibold">{invoice.poNumber}</span>
              {invoice.externalPoNumber ? ` (${invoice.externalPoNumber})` : ""}
            </p>
            {invoice.sjNumber ? (
              <p>
                <span className="text-slate-500">Surat Jalan:</span>{" "}
                <span className="font-mono">{invoice.sjNumber}</span>
              </p>
            ) : null}
          </div>
        </section>

        <section className="mt-5">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-slate-300 text-slate-600">
                <th className="py-2 pr-2">#</th>
                <th className="py-2 pr-3">SKU &amp; Item Description</th>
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
                    {formatCurrency(item.unitPrice, invoice.currency)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-mono">
                    {formatCurrency(item.taxAmount, invoice.currency)}
                  </td>
                  <td className="py-2.5 text-right font-mono font-semibold">
                    {formatCurrency(item.lineTotal, invoice.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-6 flex flex-col justify-between gap-6 border-t border-slate-300 pt-5 sm:flex-row">
          <div className="space-y-2 text-xs text-slate-600 sm:max-w-sm">
            {terbilang ? (
              <div className="rounded-md bg-slate-50 p-3">
                <p className="font-semibold text-slate-700">Terbilang:</p>
                <p className="mt-0.5 italic text-slate-800">{terbilang}</p>
              </div>
            ) : null}

            {company.bankAccounts.length > 0 ? (
              <div className="rounded-md border border-slate-200 p-3">
                <p className="font-semibold text-slate-800">
                  Payment Remittance Account:
                </p>
                {company.bankAccounts.map((bank, i) => (
                  <p key={i} className="mt-1">
                    {bank.bankName} &middot;{" "}
                    <span className="font-mono font-semibold">
                      {bank.accountNumber}
                    </span>{" "}
                    a/n {bank.accountHolder}
                  </p>
                ))}
              </div>
            ) : null}
          </div>

          <div className="w-full space-y-1.5 text-xs sm:w-72">
            <div className="flex justify-between">
              <span className="text-slate-600">Subtotal</span>
              <span className="font-mono">
                {formatCurrency(invoice.subtotal, invoice.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Discount</span>
              <span className="font-mono">
                - {formatCurrency(invoice.discountTotal, invoice.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">DPP (Tax Base)</span>
              <span className="font-mono">
                {formatCurrency(invoice.taxBase, invoice.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">PPN (Tax Total)</span>
              <span className="font-mono">
                {formatCurrency(invoice.taxTotal, invoice.currency)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold">
              <span>Invoice Total</span>
              <span className="font-mono">
                {formatCurrency(invoice.grandTotal, invoice.currency)}
              </span>
            </div>
            {Number(invoice.creditNoteTotal) > 0 ? (
              <div className="flex justify-between text-amber-700">
                <span>Credit Notes (-)</span>
                <span className="font-mono">
                  - {formatCurrency(invoice.creditNoteTotal, invoice.currency)}
                </span>
              </div>
            ) : null}
            {Number(invoice.debitNoteTotal) > 0 ? (
              <div className="flex justify-between text-blue-700">
                <span>Debit Notes (+)</span>
                <span className="font-mono">
                  + {formatCurrency(invoice.debitNoteTotal, invoice.currency)}
                </span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
              <span>Net Payable</span>
              <span className="font-mono">
                {formatCurrency(invoice.netInvoiceTotal, invoice.currency)}
              </span>
            </div>
          </div>
        </section>

        <footer className="mt-10 flex items-end justify-between gap-6 text-xs text-slate-600">
          <div>
            {requiresMeterai ? (
              <p className="text-[11px] text-slate-500">
                * Dikenakan Bea Meterai Rp 10.000 sesuai UU No. 10 Tahun 2020
                (nominal &gt; Rp 5.000.000).
              </p>
            ) : null}
          </div>
          <div className="w-56 text-center">
            <p className="font-medium text-slate-800">Authorized Finance</p>
            {requiresMeterai ? (
              <>
                <div className="mx-auto mt-3 mb-2 flex h-12 w-24 items-center justify-center border border-dashed border-slate-400 text-[10px] font-medium text-slate-500">
                  Meterai Rp 10.000
                </div>
                <div className="border-t border-slate-300 pt-1">
                  {company.legalName ?? company.name}
                </div>
              </>
            ) : (
              <div className="mt-16 border-t border-slate-300 pt-1">
                {company.legalName ?? company.name}
              </div>
            )}
          </div>
        </footer>
      </article>
    </div>
  );
}
