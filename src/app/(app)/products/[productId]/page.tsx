import { notFound } from "next/navigation";
import { ProductDetailView } from "@/components/modules/products/product-detail-view";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { NotFoundError } from "@/lib/errors/domain-errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getProductDetail,
  listProductCategories,
} from "@/services/product-price.service";
import { listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ productId: string }>;
}) {
  const { productId } = await params;
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();
  const showPricing = canViewPricing(session.user.role);
  const canManagePrices = hasPermission(session, "product.manage_prices");

  let detail;
  try {
    detail = await getProductDetail(supabase, session, productId);
  } catch (err) {
    if (err instanceof NotFoundError) {
      notFound();
    }
    throw err;
  }

  const [categories, taxRates] = await Promise.all([
    listProductCategories(supabase, session),
    showPricing ? listTaxRates(supabase, session) : Promise.resolve([]),
  ]);

  return (
    <ProductDetailView
      detail={detail}
      categories={categories}
      taxRates={taxRates}
      currency={session.company.defaultCurrency}
      canManagePrices={canManagePrices}
      showPricing={showPricing}
    />
  );
}
