import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PrintButton } from "@/components/shared/print-button";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getDeliveryOrderDetail } from "@/services/delivery.service";

export const dynamic = "force-dynamic";

export default async function DeliveryPrintPage({
  params,
}: {
  params: Promise<{ deliveryId: string }>;
}) {
  const { deliveryId } = await params;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  let detail;
  try {
    detail = await getDeliveryOrderDetail(supabase, session, deliveryId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const { deliveryOrder: sj, items } = detail;
  const company = session.company;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={`/deliveries/${sj.id}` as "/deliveries"}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Surat Jalan
        </Link>
        <PrintButton />
      </div>

      {/* Price-free corporate Surat Jalan layout compliant with Business Rule 1.4 */}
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
            {company.phone || company.email ? (
              <p className="mt-1 text-xs text-slate-600">
                {[company.phone, company.email].filter(Boolean).join(" · ")}
              </p>
            ) : null}
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">
              Surat Jalan / Delivery Order
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {sj.sjNumber}
            </p>
            <p className="text-xs text-slate-600">
              Date: {sj.deliveryDate} &middot; Status:{" "}
              <span className="font-medium uppercase">{sj.status}</span>
            </p>
          </div>
        </header>

        <section className="mt-5 grid gap-6 border-b border-slate-200 pb-5 sm:grid-cols-2">
          <div className="text-xs">
            <p className="font-semibold uppercase tracking-wider text-slate-400">
              Deliver To
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900">
              {sj.customerName}
            </p>
            <p className="mt-1 whitespace-pre-line text-slate-700">
              {sj.shippingAddress}
            </p>
            {sj.customerContactName ? (
              <p className="mt-1 text-slate-600">
                Attention: {sj.customerContactName}
              </p>
            ) : null}
          </div>

          <div className="space-y-1 text-xs sm:text-right">
            <p className="font-semibold uppercase tracking-wider text-slate-400">
              Order &amp; Logistics Reference
            </p>
            <p className="mt-1 text-slate-700">
              Customer PO:{" "}
              <span className="font-mono font-semibold text-slate-900">
                {sj.poNumber}
              </span>
              {sj.externalPoNumber ? ` (Ext: ${sj.externalPoNumber})` : ""}
            </p>
            {sj.soNumber ? (
              <p className="text-slate-700">
                Sales Order:{" "}
                <span className="font-mono font-medium">{sj.soNumber}</span>
              </p>
            ) : null}
            {sj.driverName || sj.vehicleNumber ? (
              <p className="text-slate-700">
                Driver / Vehicle:{" "}
                {[sj.driverName, sj.vehicleNumber].filter(Boolean).join(" · ")}
              </p>
            ) : null}
            {sj.expeditionName || sj.trackingNumber ? (
              <p className="text-slate-700">
                Courier / Tracking:{" "}
                {[sj.expeditionName, sj.trackingNumber]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            ) : null}
          </div>
        </section>

        <section className="mt-5">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b-2 border-slate-300 text-slate-600">
                <th className="py-2 pr-2">No</th>
                <th className="py-2 pr-3">SKU</th>
                <th className="py-2 pr-3">Item Description</th>
                <th className="py-2 pr-3 text-right">Quantity</th>
                <th className="py-2 pr-3">Unit</th>
                <th className="py-2">Remarks</th>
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
                  <td className="py-2.5 align-top text-slate-500">
                    {item.notes ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {sj.notes ? (
          <section className="mt-5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
            <span className="font-semibold">Delivery Notes:</span> {sj.notes}
          </section>
        ) : null}

        <footer className="mt-10 grid grid-cols-3 gap-6 pt-4 text-center text-xs text-slate-600">
          <div>
            <p className="font-medium text-slate-800">Prepared By (Warehouse)</p>
            <div className="mt-14 border-t border-slate-300 pt-1">
              Name &amp; Signature
            </div>
          </div>
          <div>
            <p className="font-medium text-slate-800">Delivered By (Driver)</p>
            <div className="mt-14 border-t border-slate-300 pt-1">
              {sj.driverName ?? "Name & Signature"}
            </div>
          </div>
          <div>
            <p className="font-medium text-slate-800">
              Received In Good Order By
            </p>
            <div className="mt-14 border-t border-slate-300 pt-1">
              Customer Stamp &amp; Signature
            </div>
          </div>
        </footer>
      </article>
    </div>
  );
}
