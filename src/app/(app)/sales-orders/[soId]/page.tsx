import { notFound } from "next/navigation";
import { SoDetailView } from "@/components/modules/sales-orders/so-detail-view";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getSalesOrderDetail } from "@/services/sales-order.service";

export const dynamic = "force-dynamic";

export default async function SalesOrderDetailPage({
  params,
}: {
  params: Promise<{ soId: string }>;
}) {
  const { soId } = await params;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  let detail;
  try {
    detail = await getSalesOrderDetail(supabase, session, soId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  return (
    <SoDetailView
      detail={detail}
      canManageSo={hasPermission(session, "so.manage")}
      canProcessWarehouse={hasPermission(session, "so.view_and_process")}
      canCancelFinal={hasPermission(session, "document.cancel_final")}
      showPricing={canViewPricing(session.user.role)}
    />
  );
}
