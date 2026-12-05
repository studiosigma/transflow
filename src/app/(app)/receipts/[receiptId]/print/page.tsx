import { ArrowLeft, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { Alert } from "@/components/ui/alert";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { formatCurrency, toDecimal } from "@/lib/decimal/money";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getReceiptDetail } from "@/services/receipt.service";

export const dynamic = "force-dynamic";

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: "Transfer Bank",
  virtual_account: "Virtual Account",
  cheque: "Cek",
  giro: "Giro",
  cash: "Tunai",
  other: "Lainnya",
};

export default async function ReceiptPrintPage({
  params,
}: {
  params: Promise<{ receiptId: string }>;
}) {
  const { receiptId } = await params;
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <p className="font-semibold">Print Preview Restricted</p>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  let detail;
  try {
    detail = await getReceiptDetail(supabase, session, receiptId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const { receipt, paymentMethod, bankName, referenceNumber } = detail;
  const company = session.company;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={"/payments?tab=receipts" as "/payments"}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Kwitansi
        </Link>
        <PrintButton />
      </div>

      <article className="mx-auto max-w-3xl rounded-xl border-2 border-slate-300 bg-white p-8 text-slate-900 shadow-xs print:max-w-none print:rounded-none print:border print:p-6 print:shadow-none">
        {receipt.status === "cancelled" ? (
          <p className="mb-3 rounded bg-red-50 px-3 py-1.5 text-center text-sm font-bold uppercase tracking-widest text-red-700">
            Dibatalkan / Cancelled
          </p>
        ) : null}

        <header className="flex flex-col justify-between gap-3 border-b border-slate-300 pb-4 sm:flex-row">
          <div>
            <h1 className="text-lg font-bold">
              {company.legalName ?? company.name}
            </h1>
            {company.address ? (
              <p className="mt-0.5 text-xs text-slate-600">{company.address}</p>
            ) : null}
          </div>
          <div className="text-left sm:text-right">
            <p className="text-2xl font-extrabold uppercase tracking-widest text-blue-800">
              Kwitansi
            </p>
            <p className="font-mono text-sm font-bold">{receipt.receiptNumber}</p>
            <p className="text-xs text-slate-600">
              Tanggal: {receipt.receiptDate}
            </p>
          </div>
        </header>

        <section className="mt-5 space-y-3 text-sm">
          <div className="grid grid-cols-[9rem_1fr] gap-2">
            <span className="text-slate-500">Telah terima dari</span>
            <span className="font-semibold">: {receipt.customerName}</span>
          </div>
          <div className="grid grid-cols-[9rem_1fr] gap-2">
            <span className="text-slate-500">Uang sejumlah</span>
            <span className="font-semibold italic">
              : {receipt.amountInWords}
            </span>
          </div>
          <div className="grid grid-cols-[9rem_1fr] gap-2">
            <span className="text-slate-500">Untuk pembayaran</span>
            <span>: {receipt.paymentPurpose}</span>
          </div>
          <div className="grid grid-cols-[9rem_1fr] gap-2">
            <span className="text-slate-500">Metode</span>
            <span>
              : {METHOD_LABELS[paymentMethod] ?? paymentMethod}
              {bankName ? ` — ${bankName}` : ""}
              {referenceNumber ? ` (Ref: ${referenceNumber})` : ""}
            </span>
          </div>
          <div className="grid grid-cols-[9rem_1fr] gap-2">
            <span className="text-slate-500">Ref. Dokumen</span>
            <span className="font-mono text-xs">
              : {receipt.paymentNumber} · {receipt.invoiceNumber} ·{" "}
              {receipt.poNumber}
            </span>
          </div>
        </section>

        <footer className="mt-8 flex items-end justify-between gap-6">
          <div className="space-y-2">
            <div className="rounded-md border-2 border-slate-800 px-5 py-2">
              <p className="text-[11px] uppercase tracking-wider text-slate-500">
                Jumlah
              </p>
              <p className="font-mono text-xl font-extrabold">
                {formatCurrency(receipt.amount, receipt.currency, {
                  showZeroDecimals: true,
                })}
              </p>
            </div>
            {toDecimal(receipt.amount).gt(5_000_000) ? (
              <p className="text-[11px] text-slate-500">
                * Dikenakan Bea Meterai Rp 10.000 sesuai UU No. 10 Tahun 2020
                (nominal &gt; Rp 5.000.000).
              </p>
            ) : null}
          </div>
          <div className="w-56 text-center text-xs text-slate-600">
            <p>{company.city ? `${company.city}, ` : ""}{receipt.receiptDate}</p>
            <p className="font-medium text-slate-800">
              {company.legalName ?? company.name}
            </p>
            {toDecimal(receipt.amount).gt(5_000_000) ? (
              <div className="mx-auto mt-3 mb-2 flex h-12 w-24 items-center justify-center border border-dashed border-slate-400 text-[10px] font-medium text-slate-500">
                Meterai Rp 10.000
              </div>
            ) : (
              <div className="mt-14" />
            )}
            <div className="border-t border-slate-400 pt-1">
              <p className="font-semibold text-slate-900">
                {receipt.issuerName ?? "________________"}
              </p>
              {receipt.issuerPosition ? <p>{receipt.issuerPosition}</p> : null}
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}
