import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { QuotationPrintWrapper } from "@/components/modules/quotations/quotation-print-wrapper";
import { CompanyLetterhead } from "@/components/shared/company-letterhead";
import { Alert } from "@/components/ui/alert";
import { getNavigationAccess } from "@/lib/auth/permissions";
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

  if (!getNavigationAccess(session).quotations && session.user.role !== "finance") {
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

  const { quotation, items, customerAddress } = detail;
  const company = session.company;
  const terbilang =
    quotation.currency === "IDR"
      ? amountToIndonesianWords(quotation.grandTotal)
      : null;
  const signatureDocId =
    detail.salesPersonSignatureDocumentId ?? company.signatureDocumentId ?? null;
  const signatoryTitleDisplay =
    detail.salesPersonJobTitle ??
    company.signatoryTitle ??
    company.legalName ??
    company.name;
  const signatoryDisplay =
    (detail.salesPersonSignatureDocumentId || detail.salesPersonJobTitle
      ? quotation.salesPersonName
      : null) ??
    company.signatoryName ??
    quotation.salesPersonName ??
    company.legalName ??
    company.name;
  const qrText = [
    `DOKUMEN: Surat Penawaran (${quotation.quotationNumber})`,
    `PERUSAHAAN: ${company.legalName ?? company.name}`,
    `KEPADA: ${quotation.customerName}`,
    `TANGGAL: ${quotation.quotationDate}`,
    `TOTAL: ${formatCurrency(quotation.grandTotal, quotation.currency)}`,
    `PENANDA TANGAN: ${signatoryDisplay}`,
  ].join("\n");
  const qrDataUrl = await QRCode.toDataURL(qrText, {
    margin: 1,
    width: 140,
    errorCorrectionLevel: "M",
  });

  return (
    <QuotationPrintWrapper
      backHref={`/quotations/${quotation.id}`}
      documentTitle={quotation.quotationNumber}
      defaultShowSignature
    >
      <article className="mx-auto max-w-4xl rounded-xl border border-slate-200 bg-white p-8 text-slate-900 shadow-xs print:max-w-none print:rounded-none print:border-0 print:p-4 print:shadow-none">
        <header className="flex flex-col justify-between gap-4 border-b border-slate-300 pb-5 sm:flex-row">
          <CompanyLetterhead company={company} showContact />

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Surat Penawaran / Quotation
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
              Kepada Yth.
            </p>
            <p className="text-sm font-semibold text-slate-900">
              {quotation.customerName}
            </p>
            <p className="text-slate-600">{customerAddress ?? "—"}</p>
          </div>

          <div className="space-y-1 sm:text-right">
            <p className="font-semibold uppercase tracking-wider text-slate-500">
              Detail Penawaran
            </p>
            <p>
              <span className="text-slate-500">Tanggal:</span>{" "}
              {quotation.quotationDate}
            </p>
            <p>
              <span className="text-slate-500">Berlaku Hingga:</span>{" "}
              {quotation.validUntil}
            </p>
            <p>
              <span className="text-slate-500">Syarat Pembayaran:</span>{" "}
              {quotation.paymentTermsLabel}
            </p>
          </div>
        </section>

        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-slate-700">
              <th className="py-2 pr-2">No</th>
              <th className="py-2 pr-2">SKU / Deskripsi</th>
              <th className="py-2 pr-2 text-right">Qty</th>
              <th className="py-2 pr-2 text-right">Harga Satuan</th>
              <th className="py-2 pr-2 text-right">Diskon</th>
              <th className="py-2 pr-2 text-right">Pajak</th>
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
                  Syarat &amp; Ketentuan:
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
              <span className="text-slate-600">Total Diskon</span>
              <span className="font-mono">
                -{formatCurrency(quotation.discountTotal, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">DPP (Dasar Pengenaan Pajak)</span>
              <span className="font-mono">
                {formatCurrency(quotation.taxBase, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">PPN</span>
              <span className="font-mono">
                {formatCurrency(quotation.taxTotal, quotation.currency)}
              </span>
            </div>
            <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
              <span>Total Penawaran</span>
              <span className="font-mono">
                {formatCurrency(quotation.grandTotal, quotation.currency)}
              </span>
            </div>
          </div>
        </section>

        <footer className="mt-10 flex justify-end text-center text-xs text-slate-600">
          <div className="w-64">
            <p>Hormat Kami,</p>
            <div className="my-2 hidden items-center justify-center gap-3 group-data-[show-sig=true]:flex">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt="QR Verifikasi Tanda Tangan Elektronik"
                className="h-16 w-16 rounded border border-slate-200 bg-white p-0.5"
              />
              {signatureDocId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/documents/${signatureDocId}/download?mode=preview`}
                  alt="Tanda Tangan Digital"
                  className="h-14 w-auto max-w-32 object-contain"
                />
              ) : null}
            </div>
            <div className="h-16 group-data-[show-sig=true]:hidden" />
            <p className="font-semibold text-slate-900">{signatoryDisplay}</p>
            <p className="text-[11px] text-slate-500">
              {signatoryTitleDisplay}
            </p>
            <p className="mt-0.5 hidden text-[10px] italic text-slate-400 group-data-[show-sig=true]:block">
              Ditandatangani secara elektronik
            </p>
          </div>
        </footer>
      </article>
    </QuotationPrintWrapper>
  );
}
