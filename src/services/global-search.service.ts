import type { SupabaseClient } from "@supabase/supabase-js";
import { assertRole, canViewPricing } from "@/lib/auth/permissions";
import type {
  GlobalSearchEntityHit,
  GlobalSearchResult,
  GlobalSearchTransactionTree,
  TransactionChainNode,
  UserSessionContext,
} from "@/types/domain";

function escapeLike(raw: string): string {
  return raw.replace(/[%_]/g, "\\$&");
}

/**
 * Global Search (`Cmd/Ctrl + K`) across PO, External PO, QT, SO, PR, SJ, BAST,
 * Invoice, Faktur Pajak, Payment/Reference, Kwitansi, Customer, PIC, and Product/SKU.
 * Respects Business Rule 1.4 (Warehouse never queries financial/customer/pricing tables).
 */
export async function executeGlobalSearch(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawQuery: string,
): Promise<GlobalSearchResult> {
  assertRole(session, ["admin", "sales", "finance", "warehouse"]);
  const query = rawQuery.trim();
  if (query.length < 2) {
    return { query, transactionTrees: [], entityHits: [] };
  }

  const pattern = `%${escapeLike(query)}%`;
  const showPricing = canViewPricing(session.user.role);
  const companyId = session.company.id;

  const [
    poRes,
    soRes,
    prRes,
    sjRes,
    bastRes,
    prodRes,
    qtRes,
    invRes,
    fpRes,
    payRes,
    kwRes,
    custRes,
    picRes,
  ] = await Promise.all([
    showPricing
      ? supabase
          .from("purchase_orders")
          .select("id, po_number, external_po_number, customer_id, status")
          .eq("company_id", companyId)
          .or(`po_number.ilike.${pattern},external_po_number.ilike.${pattern}`)
          .limit(8)
          .returns<
            {
              id: string;
              po_number: string;
              external_po_number: string | null;
              customer_id: string;
              status: string;
            }[]
          >()
      : supabase
          .from("v_warehouse_po_items")
          .select("purchase_order_id, po_number, external_po_number, po_status")
          .eq("company_id", companyId)
          .or(`po_number.ilike.${pattern},external_po_number.ilike.${pattern}`)
          .limit(8)
          .returns<
            {
              purchase_order_id: string;
              po_number: string;
              external_po_number: string | null;
              po_status: string;
            }[]
          >(),
    supabase
      .from("sales_orders")
      .select("id, so_number, purchase_order_id, status")
      .eq("company_id", companyId)
      .ilike("so_number", pattern)
      .limit(8)
      .returns<
        { id: string; so_number: string; purchase_order_id: string; status: string }[]
      >(),
    supabase
      .from("purchase_requests")
      .select("id, pr_number, purchase_order_id, supplier_name, status")
      .eq("company_id", companyId)
      .or(`pr_number.ilike.${pattern},supplier_name.ilike.${pattern}`)
      .limit(8)
      .returns<
        {
          id: string;
          pr_number: string;
          purchase_order_id: string;
          supplier_name: string | null;
          status: string;
        }[]
      >(),
    supabase
      .from("delivery_orders")
      .select("id, sj_number, purchase_order_id, tracking_number, status")
      .eq("company_id", companyId)
      .or(`sj_number.ilike.${pattern},tracking_number.ilike.${pattern}`)
      .limit(8)
      .returns<
        {
          id: string;
          sj_number: string;
          purchase_order_id: string;
          tracking_number: string | null;
          status: string;
        }[]
      >(),
    supabase
      .from("bast")
      .select("id, bast_number, purchase_order_id, receiver_name, status")
      .eq("company_id", companyId)
      .or(`bast_number.ilike.${pattern},receiver_name.ilike.${pattern}`)
      .limit(8)
      .returns<
        {
          id: string;
          bast_number: string;
          purchase_order_id: string;
          receiver_name: string;
          status: string;
        }[]
      >(),
    supabase
      .from("products")
      .select("id, sku, name, brand, unit")
      .eq("company_id", companyId)
      .is("archived_at", null)
      .or(`sku.ilike.${pattern},name.ilike.${pattern},brand.ilike.${pattern}`)
      .limit(8)
      .returns<
        {
          id: string;
          sku: string;
          name: string;
          brand: string | null;
          unit: string;
        }[]
      >(),
    showPricing
      ? supabase
          .from("quotations")
          .select("id, quotation_number, status")
          .eq("company_id", companyId)
          .ilike("quotation_number", pattern)
          .limit(8)
          .returns<{ id: string; quotation_number: string; status: string }[]>()
      : Promise.resolve({
          data: [] as { id: string; quotation_number: string; status: string }[],
        }),
    showPricing
      ? supabase
          .from("invoices")
          .select("id, invoice_number, purchase_order_id, status")
          .eq("company_id", companyId)
          .ilike("invoice_number", pattern)
          .limit(8)
          .returns<
            {
              id: string;
              invoice_number: string;
              purchase_order_id: string;
              status: string;
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string;
            invoice_number: string;
            purchase_order_id: string;
            status: string;
          }[],
        }),
    showPricing
      ? supabase
          .from("tax_invoices")
          .select("id, tax_invoice_number, invoice_id, purchase_order_id, status")
          .eq("company_id", companyId)
          .ilike("tax_invoice_number", pattern)
          .limit(8)
          .returns<
            {
              id: string;
              tax_invoice_number: string;
              invoice_id: string;
              purchase_order_id: string;
              status: string;
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string;
            tax_invoice_number: string;
            invoice_id: string;
            purchase_order_id: string;
            status: string;
          }[],
        }),
    showPricing
      ? supabase
          .from("payments")
          .select(
            "id, payment_number, reference_number, invoice_id, purchase_order_id, status",
          )
          .eq("company_id", companyId)
          .or(`payment_number.ilike.${pattern},reference_number.ilike.${pattern}`)
          .limit(8)
          .returns<
            {
              id: string;
              payment_number: string;
              reference_number: string | null;
              invoice_id: string;
              purchase_order_id: string;
              status: string;
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string;
            payment_number: string;
            reference_number: string | null;
            invoice_id: string;
            purchase_order_id: string;
            status: string;
          }[],
        }),
    showPricing
      ? supabase
          .from("receipts")
          .select("id, receipt_number, purchase_order_id, status")
          .eq("company_id", companyId)
          .ilike("receipt_number", pattern)
          .limit(8)
          .returns<
            {
              id: string;
              receipt_number: string;
              purchase_order_id: string;
              status: string;
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string;
            receipt_number: string;
            purchase_order_id: string;
            status: string;
          }[],
        }),
    showPricing
      ? supabase
          .from("customers")
          .select("id, customer_code, company_name")
          .eq("company_id", companyId)
          .is("archived_at", null)
          .or(`company_name.ilike.${pattern},customer_code.ilike.${pattern}`)
          .limit(6)
          .returns<{ id: string; customer_code: string; company_name: string }[]>()
      : Promise.resolve({
          data: [] as { id: string; customer_code: string; company_name: string }[],
        }),
    showPricing
      ? supabase
          .from("customer_contacts")
          .select("id, customer_id, name, position, email")
          .eq("company_id", companyId)
          .or(`name.ilike.${pattern},email.ilike.${pattern}`)
          .limit(6)
          .returns<
            {
              id: string;
              customer_id: string;
              name: string;
              position: string | null;
              email: string | null;
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string;
            customer_id: string;
            name: string;
            position: string | null;
            email: string | null;
          }[],
        }),
  ]);

  const entityHits: GlobalSearchEntityHit[] = [];
  const matchedPoIds = new Set<string>();

  if (showPricing) {
    for (const p of (poRes.data ?? []) as {
      id: string;
      po_number: string;
      external_po_number: string | null;
      status: string;
    }[]) {
      matchedPoIds.add(p.id);
      entityHits.push({
        entityType: "customer_po",
        id: p.id,
        title: p.po_number,
        subtitle: p.external_po_number
          ? `Ext PO: ${p.external_po_number}`
          : "Customer Purchase Order",
        badge: p.status,
        href: `/purchase-orders/${p.id}`,
      });
    }
  } else {
    for (const p of (poRes.data ?? []) as {
      purchase_order_id: string;
      po_number: string;
      external_po_number: string | null;
      po_status: string;
    }[]) {
      matchedPoIds.add(p.purchase_order_id);
    }
  }

  for (const s of soRes.data ?? []) {
    matchedPoIds.add(s.purchase_order_id);
    entityHits.push({
      entityType: "sales_order",
      id: s.id,
      title: s.so_number,
      subtitle: "Sales Order",
      badge: s.status,
      href: `/sales-orders/${s.id}`,
    });
  }

  for (const pr of prRes.data ?? []) {
    matchedPoIds.add(pr.purchase_order_id);
    entityHits.push({
      entityType: "purchase_request",
      id: pr.id,
      title: pr.pr_number,
      subtitle: pr.supplier_name
        ? `Supplier: ${pr.supplier_name}`
        : "Purchase Request",
      badge: pr.status,
      href: `/purchase-requests/${pr.id}`,
    });
  }

  for (const sj of sjRes.data ?? []) {
    matchedPoIds.add(sj.purchase_order_id);
    entityHits.push({
      entityType: "surat_jalan",
      id: sj.id,
      title: sj.sj_number,
      subtitle: sj.tracking_number
        ? `Tracking: ${sj.tracking_number}`
        : "Surat Jalan / Delivery",
      badge: sj.status,
      href: `/deliveries/${sj.id}`,
    });
  }

  for (const b of bastRes.data ?? []) {
    matchedPoIds.add(b.purchase_order_id);
    entityHits.push({
      entityType: "bast",
      id: b.id,
      title: b.bast_number,
      subtitle: `Receiver: ${b.receiver_name}`,
      badge: b.status,
      href: `/bast/${b.id}`,
    });
  }

  for (const q of qtRes.data ?? []) {
    entityHits.push({
      entityType: "quotation",
      id: q.id,
      title: q.quotation_number,
      subtitle: "Quotation",
      badge: q.status,
      href: `/quotations/${q.id}`,
    });
  }

  for (const inv of invRes.data ?? []) {
    matchedPoIds.add(inv.purchase_order_id);
    entityHits.push({
      entityType: "invoice",
      id: inv.id,
      title: inv.invoice_number,
      subtitle: "Commercial Invoice",
      badge: inv.status,
      href: `/invoices/${inv.id}`,
    });
  }

  for (const fp of fpRes.data ?? []) {
    matchedPoIds.add(fp.purchase_order_id);
    entityHits.push({
      entityType: "faktur_pajak",
      id: fp.id,
      title: fp.tax_invoice_number,
      subtitle: "Faktur Pajak",
      badge: fp.status,
      href: `/invoices/${fp.invoice_id}`,
    });
  }

  for (const pay of payRes.data ?? []) {
    matchedPoIds.add(pay.purchase_order_id);
    entityHits.push({
      entityType: "payment",
      id: pay.id,
      title: pay.payment_number,
      subtitle: pay.reference_number
        ? `Ref: ${pay.reference_number}`
        : "Payment",
      badge: pay.status,
      href: `/payments`,
    });
  }

  for (const kw of kwRes.data ?? []) {
    matchedPoIds.add(kw.purchase_order_id);
    entityHits.push({
      entityType: "kwitansi",
      id: kw.id,
      title: kw.receipt_number,
      subtitle: "Kwitansi",
      badge: kw.status,
      href: `/receipts/${kw.id}/print`,
    });
  }

  for (const c of custRes.data ?? []) {
    entityHits.push({
      entityType: "customer",
      id: c.id,
      title: c.company_name,
      subtitle: `Customer (${c.customer_code})`,
      badge: "Customer",
      href: `/customers/${c.id}`,
    });
  }

  for (const pic of picRes.data ?? []) {
    entityHits.push({
      entityType: "customer_contact",
      id: pic.id,
      title: pic.name,
      subtitle: pic.position ?? pic.email ?? "Customer PIC",
      badge: "PIC",
      href: `/customers/${pic.customer_id}`,
    });
  }

  for (const prod of prodRes.data ?? []) {
    entityHits.push({
      entityType: "product",
      id: prod.id,
      title: `${prod.sku} — ${prod.name}`,
      subtitle: prod.brand ? `${prod.brand} (${prod.unit})` : prod.unit,
      badge: "Product",
      href: `/products/${prod.id}`,
    });
  }

  // If Quotation matched directly, resolve linked POs
  const matchedQtIds = (qtRes.data ?? []).map((q) => q.id);
  if (showPricing && matchedQtIds.length > 0) {
    const { data: qtPos } = await supabase
      .from("purchase_orders")
      .select("id")
      .eq("company_id", companyId)
      .in("quotation_id", matchedQtIds)
      .limit(5)
      .returns<{ id: string }[]>();
    for (const p of qtPos ?? []) {
      matchedPoIds.add(p.id);
    }
  }

  // Build connected transaction document trees for up to 5 matched POs
  const treePoIds = Array.from(matchedPoIds).slice(0, 5);
  const transactionTrees =
    treePoIds.length > 0
      ? await buildTransactionTrees(supabase, companyId, treePoIds, showPricing)
      : [];

  return { query, transactionTrees, entityHits };
}

async function buildTransactionTrees(
  supabase: SupabaseClient,
  companyId: string,
  poIds: string[],
  showPricing: boolean,
): Promise<GlobalSearchTransactionTree[]> {
  const [posRes, sosRes, prsRes, sjsRes, bastsRes, invsRes, fpsRes, paysRes, kwsRes] =
    await Promise.all([
      showPricing
        ? supabase
            .from("purchase_orders")
            .select(
              "id, po_number, external_po_number, quotation_id, customer_id, status",
            )
            .eq("company_id", companyId)
            .in("id", poIds)
            .returns<
              {
                id: string;
                po_number: string;
                external_po_number: string | null;
                quotation_id: string | null;
                customer_id: string;
                status: string;
              }[]
            >()
        : supabase
            .from("v_warehouse_po_items")
            .select("purchase_order_id, po_number, external_po_number, po_status")
            .eq("company_id", companyId)
            .in("purchase_order_id", poIds)
            .returns<
              {
                purchase_order_id: string;
                po_number: string;
                external_po_number: string | null;
                po_status: string;
              }[]
            >(),
      supabase
        .from("sales_orders")
        .select("id, so_number, purchase_order_id, status")
        .eq("company_id", companyId)
        .in("purchase_order_id", poIds)
        .returns<
          { id: string; so_number: string; purchase_order_id: string; status: string }[]
        >(),
      supabase
        .from("purchase_requests")
        .select("id, pr_number, purchase_order_id, status")
        .eq("company_id", companyId)
        .in("purchase_order_id", poIds)
        .returns<
          { id: string; pr_number: string; purchase_order_id: string; status: string }[]
        >(),
      supabase
        .from("delivery_orders")
        .select("id, sj_number, purchase_order_id, status")
        .eq("company_id", companyId)
        .in("purchase_order_id", poIds)
        .returns<
          { id: string; sj_number: string; purchase_order_id: string; status: string }[]
        >(),
      supabase
        .from("bast")
        .select("id, bast_number, purchase_order_id, status")
        .eq("company_id", companyId)
        .in("purchase_order_id", poIds)
        .returns<
          { id: string; bast_number: string; purchase_order_id: string; status: string }[]
        >(),
      showPricing
        ? supabase
            .from("invoices")
            .select("id, invoice_number, purchase_order_id, status")
            .eq("company_id", companyId)
            .in("purchase_order_id", poIds)
            .returns<
              {
                id: string;
                invoice_number: string;
                purchase_order_id: string;
                status: string;
              }[]
            >()
        : Promise.resolve({
            data: [] as {
              id: string;
              invoice_number: string;
              purchase_order_id: string;
              status: string;
            }[],
          }),
      showPricing
        ? supabase
            .from("tax_invoices")
            .select(
              "id, tax_invoice_number, invoice_id, purchase_order_id, status",
            )
            .eq("company_id", companyId)
            .in("purchase_order_id", poIds)
            .returns<
              {
                id: string;
                tax_invoice_number: string;
                invoice_id: string;
                purchase_order_id: string;
                status: string;
              }[]
            >()
        : Promise.resolve({
            data: [] as {
              id: string;
              tax_invoice_number: string;
              invoice_id: string;
              purchase_order_id: string;
              status: string;
            }[],
          }),
      showPricing
        ? supabase
            .from("payments")
            .select("id, payment_number, purchase_order_id, status")
            .eq("company_id", companyId)
            .in("purchase_order_id", poIds)
            .returns<
              {
                id: string;
                payment_number: string;
                purchase_order_id: string;
                status: string;
              }[]
            >()
        : Promise.resolve({
            data: [] as {
              id: string;
              payment_number: string;
              purchase_order_id: string;
              status: string;
            }[],
          }),
      showPricing
        ? supabase
            .from("receipts")
            .select("id, receipt_number, purchase_order_id, status")
            .eq("company_id", companyId)
            .in("purchase_order_id", poIds)
            .returns<
              {
                id: string;
                receipt_number: string;
                purchase_order_id: string;
                status: string;
              }[]
            >()
        : Promise.resolve({
            data: [] as {
              id: string;
              receipt_number: string;
              purchase_order_id: string;
              status: string;
            }[],
          }),
    ]);

  const poMetaMap = new Map<
    string,
    {
      id: string;
      poNumber: string;
      externalPoNumber: string | null;
      quotationId: string | null;
      customerId: string | null;
      status: string;
    }
  >();

  if (showPricing) {
    for (const p of (posRes.data ?? []) as {
      id: string;
      po_number: string;
      external_po_number: string | null;
      quotation_id: string | null;
      customer_id: string;
      status: string;
    }[]) {
      poMetaMap.set(p.id, {
        id: p.id,
        poNumber: p.po_number,
        externalPoNumber: p.external_po_number,
        quotationId: p.quotation_id,
        customerId: p.customer_id,
        status: p.status,
      });
    }
  } else {
    for (const p of (posRes.data ?? []) as {
      purchase_order_id: string;
      po_number: string;
      external_po_number: string | null;
      po_status: string;
    }[]) {
      if (!poMetaMap.has(p.purchase_order_id)) {
        poMetaMap.set(p.purchase_order_id, {
          id: p.purchase_order_id,
          poNumber: p.po_number,
          externalPoNumber: p.external_po_number,
          quotationId: null,
          customerId: null,
          status: p.po_status,
        });
      }
    }
  }

  const qtIds = showPricing
    ? Array.from(
        new Set(
          Array.from(poMetaMap.values())
            .map((p) => p.quotationId)
            .filter(Boolean) as string[],
        ),
      )
    : [];
  const custIds = showPricing
    ? Array.from(
        new Set(
          Array.from(poMetaMap.values())
            .map((p) => p.customerId)
            .filter(Boolean) as string[],
        ),
      )
    : [];

  const [qtsRes, custsRes] = await Promise.all([
    qtIds.length > 0
      ? supabase
          .from("quotations")
          .select("id, quotation_number, status")
          .eq("company_id", companyId)
          .in("id", qtIds)
          .returns<{ id: string; quotation_number: string; status: string }[]>()
      : Promise.resolve({
          data: [] as { id: string; quotation_number: string; status: string }[],
        }),
    custIds.length > 0
      ? supabase
          .from("customers")
          .select("id, company_name")
          .eq("company_id", companyId)
          .in("id", custIds)
          .returns<{ id: string; company_name: string }[]>()
      : Promise.resolve({ data: [] as { id: string; company_name: string }[] }),
  ]);

  const qtMap = new Map((qtsRes.data ?? []).map((q) => [q.id, q]));
  const custMap = new Map(
    (custsRes.data ?? []).map((c) => [c.id, c.company_name]),
  );

  return Array.from(poMetaMap.values()).map((po) => {
    const nodes: TransactionChainNode[] = [];

    if (showPricing && po.quotationId && qtMap.has(po.quotationId)) {
      const qt = qtMap.get(po.quotationId)!;
      nodes.push({
        entityType: "quotation",
        id: qt.id,
        label: "Quotation",
        docNumber: qt.quotation_number,
        status: qt.status,
        href: `/quotations/${qt.id}`,
      });
    }

    if (showPricing) {
      nodes.push({
        entityType: "customer_po",
        id: po.id,
        label: "PO",
        docNumber: po.poNumber,
        status: po.status,
        href: `/purchase-orders/${po.id}`,
      });
    }

    for (const so of (sosRes.data ?? []).filter(
      (s) => s.purchase_order_id === po.id,
    )) {
      nodes.push({
        entityType: "sales_order",
        id: so.id,
        label: "SO",
        docNumber: so.so_number,
        status: so.status,
        href: `/sales-orders/${so.id}`,
      });
    }

    for (const pr of (prsRes.data ?? []).filter(
      (p) => p.purchase_order_id === po.id,
    )) {
      nodes.push({
        entityType: "purchase_request",
        id: pr.id,
        label: "PR",
        docNumber: pr.pr_number,
        status: pr.status,
        href: `/purchase-requests/${pr.id}`,
      });
    }

    for (const sj of (sjsRes.data ?? []).filter(
      (d) => d.purchase_order_id === po.id,
    )) {
      nodes.push({
        entityType: "surat_jalan",
        id: sj.id,
        label: "SJ",
        docNumber: sj.sj_number,
        status: sj.status,
        href: `/deliveries/${sj.id}`,
      });
    }

    for (const b of (bastsRes.data ?? []).filter(
      (x) => x.purchase_order_id === po.id,
    )) {
      nodes.push({
        entityType: "bast",
        id: b.id,
        label: "BAST",
        docNumber: b.bast_number,
        status: b.status,
        href: `/bast/${b.id}`,
      });
    }

    if (showPricing) {
      for (const inv of (invsRes.data ?? []).filter(
        (i) => i.purchase_order_id === po.id,
      )) {
        nodes.push({
          entityType: "invoice",
          id: inv.id,
          label: "Invoice",
          docNumber: inv.invoice_number,
          status: inv.status,
          href: `/invoices/${inv.id}`,
        });
      }

      for (const fp of (fpsRes.data ?? []).filter(
        (f) => f.purchase_order_id === po.id,
      )) {
        nodes.push({
          entityType: "faktur_pajak",
          id: fp.id,
          label: "Faktur Pajak",
          docNumber: fp.tax_invoice_number,
          status: fp.status,
          href: `/invoices/${fp.invoice_id}`,
        });
      }

      for (const pay of (paysRes.data ?? []).filter(
        (p) => p.purchase_order_id === po.id,
      )) {
        nodes.push({
          entityType: "payment",
          id: pay.id,
          label: "Payment",
          docNumber: pay.payment_number,
          status: pay.status,
          href: `/payments`,
        });
      }

      for (const kw of (kwsRes.data ?? []).filter(
        (k) => k.purchase_order_id === po.id,
      )) {
        nodes.push({
          entityType: "kwitansi",
          id: kw.id,
          label: "Kwitansi",
          docNumber: kw.receipt_number,
          status: kw.status,
          href: `/receipts/${kw.id}/print`,
        });
      }
    }

    return {
      purchaseOrderId: po.id,
      poNumber: po.poNumber,
      externalPoNumber: po.externalPoNumber,
      customerName: po.customerId ? (custMap.get(po.customerId) ?? null) : null,
      poStatus: po.status,
      nodes,
    };
  });
}
