import { notFound } from "next/navigation";
import { PrDetailView } from "@/components/modules/sales-orders/pr-detail-view";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getPurchaseRequestDetail } from "@/services/purchase-request.service";

export const dynamic = "force-dynamic";

export default async function PurchaseRequestDetailPage({
  params,
}: {
  params: Promise<{ prId: string }>;
}) {
  const { prId } = await params;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();

  let detail;
  try {
    detail = await getPurchaseRequestDetail(supabase, session, prId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  return (
    <PrDetailView
      detail={detail}
      userRole={session.user.role}
      showPricing={canViewPricing(session.user.role)}
    />
  );
}
