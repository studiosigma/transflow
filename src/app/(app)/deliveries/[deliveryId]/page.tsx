import { notFound } from "next/navigation";
import { DeliveryDetailView } from "@/components/modules/deliveries/delivery-detail-view";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getDeliveryOrderDetail } from "@/services/delivery.service";

export const dynamic = "force-dynamic";

export default async function DeliveryDetailPage({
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

  return (
    <DeliveryDetailView
      detail={detail}
      canManage={hasPermission(session, "delivery.manage")}
      canCancelFinal={hasPermission(session, "document.cancel_final")}
      showPricing={canViewPricing(session.user.role)}
    />
  );
}
