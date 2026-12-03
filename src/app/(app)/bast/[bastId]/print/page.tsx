import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getBastDetail } from "@/services/bast.service";

export const dynamic = "force-dynamic";

export default async function BastPrintPage({
  params,
}: {
  params: Promise<{ bastId: string }>;
}) {
  const { bastId } = await params;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  let detail;
  try {
    detail = await getBastDetail(supabase, session, bastId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const { bast, items, signatureDocument, attachmentDocument } = detail;
  const company = session.company;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={`/bast/${bast.id}` as "/deliveries"}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to BAST
        </Link>
        <PrintButton />
      </div>

      {/* Price-free corporate Indonesian BAST handover certificate */}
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
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Berita Acara Serah Terima (BAST)
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {bast.bastNumber}
            </p>
            <p className="text-xs text-slate-600">
              Tanggal: {bast.bastDate} &middot; Status:{" "}
              <span className="font-medium uppercase">{bast.status}</span>
            </p>
          </div>
        </header>

        <section className="mt-5 grid gap-6 border-b border-slate-200 pb-5 sm:grid-cols-2 text-xs">
          <div className="space-y-1">
            <p className="font-semibold uppercase tracking-wider text-slate-400">
              Pihak Pertama (Yang Menyerahkan)
            </p>
            <p className="text-sm font-semibold text-slate-900">
              {company.legalName ?? company.name}
            </p>
            <p className="text-slate-700">
              Nama PIC: {bast.issuerName ?? "—"}
              {bast.issuerPosition ? ` (${bast.issuerPosition})` : ""}
            </p>
          </div>

          <div className="space-y-1">
            <p className="font-semibold uppercase tracking-wider text-slate-400">
              Pihak Kedua (Yang Menerima)
            </p>
            <p className="text-sm font-semibold text-slate-900">
              {bast.customerName}
            </p>
            <p className="text-slate-700">
              Nama Penerima: {bast.receiverName}
              {bast.receiverPosition ? ` (${bast.receiverPosition})` : ""}
            </p>
            {bast.receiverPhone ? (
              <p className="text-slate-600">Telp: {bast.receiverPhone}</p>
            ) : null}
          </div>
        </section>

        <section className="mt-4 space-y-2 text-xs text-slate-700">
          <p>
            Berdasarkan Purchase Order{" "}
            <span className="font-mono font-semibold text-slate-900">
              {bast.poNumber}
            </span>
            {bast.externalPoNumber ? ` (${bast.externalPoNumber})` : ""}
            {bast.sjNumber ? (
              <>
                {" "}
                dan Surat Jalan{" "}
                <span className="font-mono font-semibold text-slate-900">
                  {bast.sjNumber}
                </span>
              </>
            ) : null}
            , telah dilakukan serah terima barang/jasa bertempat di{" "}
            <span className="font-medium">
              {bast.handoverLocation ?? "lokasi tujuan"}
            </span>{" "}
            dengan rincian sebagai berikut:
          </p>
        </section>

        <section className="mt-4">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-slate-300 text-slate-600">
                <th className="py-2 pr-2">No</th>
                <th className="py-2 pr-3">SKU</th>
                <th className="py-2 pr-3">Nama Barang / Jasa</th>
                <th className="py-2 pr-3 text-right">Qty</th>
                <th className="py-2 pr-3">Satuan</th>
                <th className="py-2">Kondisi / Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2.5 pr-2 align-top text-slate-500">
                    {item.lineNo}
                  </td>
                  <td className="py-2.5 pr-3 align-top font-mono text-slate-700">
                    {item.skuSnapshot}
                  </td>
                  <td className="py-2.5 pr-3 align-top font-medium text-slate-900">
                    {item.productNameSnapshot}
                  </td>
                  <td className="py-2.5 pr-3 align-top text-right font-mono font-semibold text-slate-900">
                    {Number(item.quantity)}
                  </td>
                  <td className="py-2.5 pr-3 align-top text-slate-700">
                    {item.unitSnapshot}
                  </td>
                  <td className="py-2.5 align-top text-slate-600">
                    {item.conditionNotes ?? "Baik / Lengkap"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="mt-5 text-xs text-slate-700">
          <p>
            Demikian Berita Acara Serah Terima ini dibuat dengan sebenarnya
            untuk dapat dipergunakan sebagaimana mestinya.
          </p>
          {bast.notes ? (
            <p className="mt-2 rounded border border-slate-200 bg-slate-50 p-2.5">
              <span className="font-semibold">Catatan:</span> {bast.notes}
            </p>
          ) : null}
          {signatureDocument || attachmentDocument ? (
            <p className="mt-2 text-[11px] text-slate-500">
              Arsip Bukti Digital:{" "}
              {[signatureDocument?.fileName, attachmentDocument?.fileName]
                .filter(Boolean)
                .join(", ")}
            </p>
          ) : null}
        </section>

        <footer className="mt-10 grid grid-cols-2 gap-10 pt-4 text-center text-xs text-slate-600">
          <div>
            <p className="font-medium text-slate-800">
              Pihak Pertama (Yang Menyerahkan)
            </p>
            <div className="mt-16 border-t border-slate-300 pt-1">
              <p className="font-semibold text-slate-900">
                {bast.issuerName ?? "________________________"}
              </p>
              {bast.issuerPosition ? <p>{bast.issuerPosition}</p> : null}
            </div>
          </div>

          <div>
            <p className="font-medium text-slate-800">
              Pihak Kedua (Yang Menerima)
            </p>
            <div className="mt-16 border-t border-slate-300 pt-1">
              <p className="font-semibold text-slate-900">
                {bast.receiverName}
              </p>
              {bast.receiverPosition ? <p>{bast.receiverPosition}</p> : null}
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}
