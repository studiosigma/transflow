import { DocumentsCenter } from "@/components/modules/documents/documents-center";
import { canViewPricing } from "@/lib/auth/permissions";
import { requirePageSession } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listDocumentCenterItems } from "@/services/document-center.service";

export const dynamic = "force-dynamic";

export default async function DocumentsPage() {
  const session = await requirePageSession();
  const supabase = await createSupabaseServerClient();
  const showPricing = canViewPricing(session.user.role);

  const [documents, poRes, custRes, userRes] = await Promise.all([
    listDocumentCenterItems(supabase, session),
    showPricing
      ? supabase
          .from("purchase_orders")
          .select("id, po_number")
          .eq("company_id", session.company.id)
          .order("created_at", { ascending: false })
          .limit(200)
          .returns<{ id: string; po_number: string }[]>()
      : supabase
          .from("v_warehouse_po_items")
          .select("purchase_order_id, po_number")
          .eq("company_id", session.company.id)
          .returns<{ purchase_order_id: string; po_number: string }[]>(),
    showPricing
      ? supabase
          .from("customers")
          .select("id, company_name")
          .eq("company_id", session.company.id)
          .is("archived_at", null)
          .order("company_name", { ascending: true })
          .returns<{ id: string; company_name: string }[]>()
      : Promise.resolve({ data: [] as { id: string; company_name: string }[] }),
    supabase
      .from("users")
      .select("id, full_name")
      .eq("company_id", session.company.id)
      .order("full_name", { ascending: true })
      .returns<{ id: string; full_name: string }[]>(),
  ]);

  const poMap = new Map<string, string>();
  if (showPricing) {
    for (const p of (poRes.data ?? []) as { id: string; po_number: string }[]) {
      poMap.set(p.id, p.po_number);
    }
  } else {
    for (const p of (poRes.data ?? []) as {
      purchase_order_id: string;
      po_number: string;
    }[]) {
      poMap.set(p.purchase_order_id, p.po_number);
    }
  }

  return (
    <DocumentsCenter
      documents={documents}
      poOptions={Array.from(poMap.entries()).map(([id, poNumber]) => ({
        id,
        poNumber,
      }))}
      customerOptions={(custRes.data ?? []).map((c) => ({
        id: c.id,
        companyName: c.company_name,
      }))}
      uploaderOptions={(userRes.data ?? []).map((u) => ({
        id: u.id,
        fullName: u.full_name,
      }))}
      showPricing={showPricing}
    />
  );
}
