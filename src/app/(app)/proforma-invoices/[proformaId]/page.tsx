import { ShieldAlert } from "lucide-react";
import { notFound } from "next/navigation";
import { ProformaDetailView } from "@/components/modules/invoices/proforma-detail-view";
import { Alert } from "@/components/ui/alert";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getProformaDetail } from "@/services/proforma.service";

export const dynamic = "force-dynamic";

export default async function ProformaDetailPage({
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
          <p className="font-semibold">
            Access Restricted: Financial Billing Module
          </p>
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

  return (
    <ProformaDetailView
      detail={detail}
      canManage={hasPermission(session, "invoice.manage")}
      canCancelFinal={hasPermission(session, "document.cancel_final")}
      canOverrideQty={hasPermission(session, "invoice.override_qty")}
    />
  );
}
