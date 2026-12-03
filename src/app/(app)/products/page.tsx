import { ProductsCatalog } from "@/components/modules/products/products-catalog";
import { canViewPricing, hasPermission } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  listProductCategories,
  listProducts,
} from "@/services/product-price.service";
import { getCompanySettings, listTaxRates } from "@/services/settings.service";

export const dynamic = "force-dynamic";

export default async function ProductsPage() {
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();
  const showPricing = canViewPricing(session.user.role);
  const canManagePrices = hasPermission(session, "product.manage_prices");

  const [products, categories, taxRates, settings] = await Promise.all([
    listProducts(supabase, session, { includeArchived: true }),
    listProductCategories(supabase, session),
    showPricing ? listTaxRates(supabase, session) : Promise.resolve([]),
    showPricing
      ? getCompanySettings(supabase, session)
      : Promise.resolve(null),
  ]);

  return (
    <ProductsCatalog
      products={products}
      categories={categories}
      taxRates={taxRates}
      defaultTaxRateId={settings?.defaultTaxRateId ?? null}
      currency={session.company.defaultCurrency}
      canManagePrices={canManagePrices}
      showPricing={showPricing}
    />
  );
}
