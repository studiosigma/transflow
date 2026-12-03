import { notFound } from "next/navigation";
import { BastDetailView } from "@/components/modules/bast/bast-detail-view";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getBastDetail } from "@/services/bast.service";

export const dynamic = "force-dynamic";

export default async function BastDetailPage({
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

  return (
    <BastDetailView
      detail={detail}
      canManage={hasPermission(session, "bast.manage")}
      canCancelFinal={hasPermission(session, "document.cancel_final")}
      showPricing={canViewPricing(session.user.role)}
    />
  );
}
