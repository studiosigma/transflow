import { ShieldAlert } from "lucide-react";
import { OcrImportWorkspace } from "@/components/modules/ocr/ocr-import-workspace";
import { Alert } from "@/components/ui/alert";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listCustomers } from "@/services/customer.service";
import { listInvoices } from "@/services/invoice.service";
import { listOcrImportJobs } from "@/services/ocr-import.service";

export const dynamic = "force-dynamic";

export default async function OcrImportPage() {
  const session = await requirePageSession();

  if (!canViewPricing(session.user.role)) {
    return (
      <Alert variant="warning" className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
        <div>
          <p className="font-semibold">OCR Import Restricted</p>
          <p className="mt-1 text-xs">
            Warehouse accounts cannot access Customer PO or Faktur Pajak OCR
            imports.
          </p>
        </div>
      </Alert>
    );
  }

  const supabase = await createSupabaseServerClient();
  const [jobs, customers, invoices] = await Promise.all([
    listOcrImportJobs(supabase, session),
    listCustomers(supabase, session, { includeArchived: false }),
    listInvoices(supabase, session),
  ]);

  return (
    <OcrImportWorkspace
      initialJobs={jobs}
      customers={customers.map((c) => ({
        id: c.id,
        companyName: c.companyName,
      }))}
      invoices={invoices.map((i) => ({
        id: i.id,
        invoiceNumber: i.invoiceNumber,
        grandTotal: i.grandTotal,
      }))}
    />
  );
}
