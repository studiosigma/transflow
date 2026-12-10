import type { SupabaseClient } from "@supabase/supabase-js";
import Decimal from "decimal.js";
import { assertPermission, assertRoleOrPermission } from "@/lib/auth/permissions";
import { roundMoney, toDecimal } from "@/lib/decimal/money";
import {
  DomainError,
  NotFoundError,
  ValidationError,
} from "@/lib/errors/domain-errors";
import {
  customerArchiveSchema,
  customerContactInputSchema,
  customerContactUpdateSchema,
  customerCreateSchema,
  customerUpdateSchema,
} from "@/lib/validators/customer";
import { recordAuditLog } from "@/services/audit.service";
import {
  archiveDocumentRecord,
  mapDocumentRow,
  uploadDocumentRecord,
} from "@/services/storage.service";
import type {
  CustomerContact,
  CustomerDetailData,
  CustomerInvoiceHistoryItem,
  CustomerListItem,
  CustomerPoHistoryItem,
  CustomerRecord,
  CustomerTaxStatus,
  CustomerTransactionSummary,
  InvoiceStatus,
  PoStatus,
  StoredDocumentMetadata,
  UserSessionContext,
} from "@/types/domain";

interface RawCustomerRow {
  id: string;
  company_id: string;
  customer_code: string;
  company_name: string;
  company_type: string;
  address: string;
  billing_address: string | null;
  shipping_address: string | null;
  npwp: string | null;
  nib: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  default_payment_terms_days: number;
  payment_terms_label: string;
  tax_status: CustomerTaxStatus;
  notes: string | null;
  archived_at: string | null;
  archived_by: string | null;
  created_at: string;
  updated_at: string;
}

interface RawContactRow {
  id: string;
  company_id: string;
  customer_id: string;
  name: string;
  position: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface RawPoSummaryRow {
  id: string;
  customer_id: string;
  po_number: string;
  external_po_number: string | null;
  po_date: string;
  grand_total: string | number;
  status: PoStatus;
}

interface RawInvoiceFinancialSummaryRow {
  invoice_id: string;
  customer_id: string;
  purchase_order_id: string;
  invoice_number: string;
  invoice_date: string;
  due_date: string;
  stored_status: InvoiceStatus;
  net_invoice_total: string | number;
  paid_total: string | number;
  outstanding_amount: string | number;
  effective_status: InvoiceStatus;
}

function mapCustomerRow(row: RawCustomerRow): CustomerRecord {
  return {
    id: row.id,
    companyId: row.company_id,
    customerCode: row.customer_code,
    companyName: row.company_name,
    companyType: row.company_type,
    address: row.address,
    billingAddress: row.billing_address,
    shippingAddress: row.shipping_address,
    npwp: row.npwp,
    nib: row.nib,
    email: row.email,
    phone: row.phone,
    website: row.website,
    defaultPaymentTermsDays: row.default_payment_terms_days,
    paymentTermsLabel: row.payment_terms_label,
    taxStatus: row.tax_status,
    notes: row.notes,
    archivedAt: row.archived_at,
    archivedBy: row.archived_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapContactRow(row: RawContactRow): CustomerContact {
  return {
    id: row.id,
    companyId: row.company_id,
    customerId: row.customer_id,
    name: row.name,
    position: row.position,
    email: row.email,
    phone: row.phone,
    isPrimary: row.is_primary,
    notes: row.notes,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Computes exact decimal transaction totals for a customer using PO and Invoice rows.
 */
export function computeCustomerTransactionSummary(
  purchaseOrders: readonly {
    grandTotal: string | number;
    status: PoStatus;
  }[],
  invoices: readonly {
    storedStatus: InvoiceStatus;
    netInvoiceTotal: string | number;
    paidTotal: string | number;
    outstandingAmount: string | number;
  }[],
): CustomerTransactionSummary {
  const activePos = purchaseOrders.filter((po) => po.status !== "cancelled");
  const issuedInvoices = invoices.filter(
    (inv) => inv.storedStatus !== "draft" && inv.storedStatus !== "cancelled",
  );

  const totalSales = activePos.reduce(
    (acc, po) => acc.add(toDecimal(po.grandTotal, "poGrandTotal")),
    new Decimal(0),
  );
  const totalInvoiced = issuedInvoices.reduce(
    (acc, inv) => acc.add(toDecimal(inv.netInvoiceTotal, "netInvoiceTotal")),
    new Decimal(0),
  );
  const totalPaid = issuedInvoices.reduce(
    (acc, inv) => acc.add(toDecimal(inv.paidTotal, "paidTotal")),
    new Decimal(0),
  );
  const outstanding = issuedInvoices.reduce(
    (acc, inv) =>
      acc.add(toDecimal(inv.outstandingAmount, "outstandingAmount")),
    new Decimal(0),
  );

  return {
    totalSales: roundMoney(totalSales, "totalSales").toFixed(2),
    totalPoCount: activePos.length,
    totalInvoiceCount: issuedInvoices.length,
    totalInvoiced: roundMoney(totalInvoiced, "totalInvoiced").toFixed(2),
    totalPaid: roundMoney(totalPaid, "totalPaid").toFixed(2),
    outstanding: roundMoney(outstanding, "outstanding").toFixed(2),
  };
}

async function generateCustomerCode(
  supabase: SupabaseClient,
  companyId: string,
): Promise<string> {
  const { count } = await supabase
    .from("customers")
    .select("id", { count: "exact", head: true })
    .eq("company_id", companyId);

  let seq = (count ?? 0) + 1;
  for (let attempt = 0; attempt < 10; attempt++) {
    const candidate = `CUST-${String(seq).padStart(4, "0")}`;
    const { data: existing } = await supabase
      .from("customers")
      .select("id")
      .eq("company_id", companyId)
      .eq("customer_code", candidate)
      .maybeSingle<{ id: string }>();

    if (!existing) {
      return candidate;
    }
    seq += 1;
  }

  return `CUST-${Date.now().toString().slice(-6)}`;
}

async function assertCustomerExists(
  supabase: SupabaseClient,
  companyId: string,
  customerId: string,
): Promise<RawCustomerRow> {
  const { data, error } = await supabase
    .from("customers")
    .select("*")
    .eq("id", customerId)
    .eq("company_id", companyId)
    .maybeSingle<RawCustomerRow>();

  if (error || !data) {
    throw new NotFoundError("Customer not found.");
  }
  return data;
}

export interface ListCustomersOptions {
  search?: string;
  includeArchived?: boolean;
  taxStatus?: CustomerTaxStatus;
}

/**
 * Lists customers with primary PIC and aggregated PO/Invoice/Outstanding summaries.
 */
export async function listCustomers(
  supabase: SupabaseClient,
  session: UserSessionContext,
  options: ListCustomersOptions = {},
): Promise<CustomerListItem[]> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["customer.manage"]);

  let query = supabase
    .from("customers")
    .select("*")
    .eq("company_id", session.company.id)
    .order("company_name", { ascending: true });

  if (!options.includeArchived) {
    query = query.is("archived_at", null);
  }
  if (options.taxStatus) {
    query = query.eq("tax_status", options.taxStatus);
  }

  const search = options.search?.trim();
  if (search) {
    const safePattern = `%${search.replace(/[,%]/g, "")}%`;
    query = query.or(
      `company_name.ilike.${safePattern},customer_code.ilike.${safePattern},npwp.ilike.${safePattern}`,
    );
  }

  const { data: customerRows, error } = await query.returns<RawCustomerRow[]>();
  if (error) {
    throw new DomainError(
      `Failed to load customers: ${error.message}`,
      "CUSTOMER_READ_FAILED",
      500,
    );
  }

  const customers = customerRows ?? [];
  if (customers.length === 0) {
    return [];
  }

  const customerIds = customers.map((c) => c.id);

  const [contactsRes, poRes, invRes] = await Promise.all([
    supabase
      .from("customer_contacts")
      .select("*")
      .eq("company_id", session.company.id)
      .in("customer_id", customerIds)
      .eq("is_active", true)
      .order("is_primary", { ascending: false })
      .order("created_at", { ascending: true })
      .returns<RawContactRow[]>(),
    supabase
      .from("purchase_orders")
      .select("id, customer_id, po_number, external_po_number, po_date, grand_total, status")
      .eq("company_id", session.company.id)
      .in("customer_id", customerIds)
      .returns<RawPoSummaryRow[]>(),
    supabase
      .from("v_invoice_financials")
      .select(
        "invoice_id, customer_id, purchase_order_id, invoice_number, invoice_date, due_date, stored_status, net_invoice_total, paid_total, outstanding_amount, effective_status",
      )
      .eq("company_id", session.company.id)
      .in("customer_id", customerIds)
      .returns<RawInvoiceFinancialSummaryRow[]>(),
  ]);

  const contactsByCustomer = new Map<string, CustomerContact>();
  for (const row of contactsRes.data ?? []) {
    if (!contactsByCustomer.has(row.customer_id)) {
      contactsByCustomer.set(row.customer_id, mapContactRow(row));
    }
  }

  const posByCustomer = new Map<
    string,
    { grandTotal: string | number; status: PoStatus }[]
  >();
  for (const po of poRes.data ?? []) {
    const list = posByCustomer.get(po.customer_id) ?? [];
    list.push({ grandTotal: po.grand_total, status: po.status });
    posByCustomer.set(po.customer_id, list);
  }

  const invsByCustomer = new Map<
    string,
    {
      storedStatus: InvoiceStatus;
      netInvoiceTotal: string | number;
      paidTotal: string | number;
      outstandingAmount: string | number;
    }[]
  >();
  for (const inv of invRes.data ?? []) {
    const list = invsByCustomer.get(inv.customer_id) ?? [];
    list.push({
      storedStatus: inv.stored_status,
      netInvoiceTotal: inv.net_invoice_total,
      paidTotal: inv.paid_total,
      outstandingAmount: inv.outstanding_amount,
    });
    invsByCustomer.set(inv.customer_id, list);
  }

  return customers.map((row) => ({
    ...mapCustomerRow(row),
    primaryContact: contactsByCustomer.get(row.id) ?? null,
    summary: computeCustomerTransactionSummary(
      posByCustomer.get(row.id) ?? [],
      invsByCustomer.get(row.id) ?? [],
    ),
  }));
}

/**
 * Lists all active customer PIC contacts across the company for dropdown selectors.
 */
export async function listAllActiveCustomerContacts(
  supabase: SupabaseClient,
  session: UserSessionContext,
): Promise<CustomerContact[]> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["customer.manage"]);
  const { data, error } = await supabase
    .from("customer_contacts")
    .select("*")
    .eq("company_id", session.company.id)
    .eq("is_active", true)
    .order("is_primary", { ascending: false })
    .order("name", { ascending: true })
    .returns<RawContactRow[]>();

  if (error) {
    throw new DomainError(
      `Failed to load customer contacts: ${error.message}`,
      "CONTACT_READ_FAILED",
      500,
    );
  }
  return (data ?? []).map(mapContactRow);
}

/**
 * Loads full customer profile, PIC contacts, legal documents, financial summary, and transaction history.
 */
export async function getCustomerDetail(
  supabase: SupabaseClient,
  session: UserSessionContext,
  customerId: string,
): Promise<CustomerDetailData> {
  assertRoleOrPermission(session, ["admin", "sales", "finance"], ["customer.manage"]);

  const rawCustomer = await assertCustomerExists(
    supabase,
    session.company.id,
    customerId,
  );

  const [contactsRes, docsRes, posRes, invsRes] = await Promise.all([
    supabase
      .from("customer_contacts")
      .select("*")
      .eq("company_id", session.company.id)
      .eq("customer_id", customerId)
      .order("is_active", { ascending: false })
      .order("is_primary", { ascending: false })
      .order("name", { ascending: true })
      .returns<RawContactRow[]>(),
    supabase
      .from("documents")
      .select("*")
      .eq("company_id", session.company.id)
      .eq("reference_type", "customer")
      .eq("reference_id", customerId)
      .eq("is_archived", false)
      .order("uploaded_at", { ascending: false })
      .returns<Parameters<typeof mapDocumentRow>[0][]>(),
    supabase
      .from("purchase_orders")
      .select("id, customer_id, po_number, external_po_number, po_date, grand_total, status")
      .eq("company_id", session.company.id)
      .eq("customer_id", customerId)
      .order("po_date", { ascending: false })
      .order("created_at", { ascending: false })
      .returns<RawPoSummaryRow[]>(),
    supabase
      .from("v_invoice_financials")
      .select(
        "invoice_id, customer_id, purchase_order_id, invoice_number, invoice_date, due_date, stored_status, net_invoice_total, paid_total, outstanding_amount, effective_status",
      )
      .eq("company_id", session.company.id)
      .eq("customer_id", customerId)
      .order("invoice_date", { ascending: false })
      .returns<RawInvoiceFinancialSummaryRow[]>(),
  ]);

  const poRows = posRes.data ?? [];
  const invRows = invsRes.data ?? [];

  const summary = computeCustomerTransactionSummary(
    poRows.map((p) => ({ grandTotal: p.grand_total, status: p.status })),
    invRows.map((i) => ({
      storedStatus: i.stored_status,
      netInvoiceTotal: i.net_invoice_total,
      paidTotal: i.paid_total,
      outstandingAmount: i.outstanding_amount,
    })),
  );

  const recentPurchaseOrders: CustomerPoHistoryItem[] = poRows
    .slice(0, 20)
    .map((p) => ({
      id: p.id,
      poNumber: p.po_number,
      externalPoNumber: p.external_po_number,
      poDate: p.po_date,
      grandTotal: roundMoney(p.grand_total, "grandTotal").toFixed(2),
      status: p.status,
    }));

  const recentInvoices: CustomerInvoiceHistoryItem[] = invRows
    .filter((i) => i.stored_status !== "draft")
    .slice(0, 20)
    .map((i) => ({
      id: i.invoice_id,
      invoiceNumber: i.invoice_number,
      purchaseOrderId: i.purchase_order_id,
      invoiceDate: i.invoice_date,
      dueDate: i.due_date,
      netInvoiceTotal: roundMoney(i.net_invoice_total, "netInvoiceTotal").toFixed(2),
      paidTotal: roundMoney(i.paid_total, "paidTotal").toFixed(2),
      outstandingAmount: roundMoney(i.outstanding_amount, "outstandingAmount").toFixed(2),
      effectiveStatus: i.effective_status,
    }));

  return {
    customer: mapCustomerRow(rawCustomer),
    contacts: (contactsRes.data ?? []).map(mapContactRow),
    documents: (docsRes.data ?? []).map(mapDocumentRow),
    summary,
    recentPurchaseOrders,
    recentInvoices,
  };
}

export async function createCustomer(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<CustomerRecord> {
  assertPermission(session, "customer.manage");
  const parsed = customerCreateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid customer details.",
    );
  }
  const input = parsed.data;

  const customerCode = input.customerCode
    ? input.customerCode
    : await generateCustomerCode(supabase, session.company.id);

  const { data: dup } = await supabase
    .from("customers")
    .select("id")
    .eq("company_id", session.company.id)
    .eq("customer_code", customerCode)
    .maybeSingle<{ id: string }>();

  if (dup) {
    throw new ValidationError(
      `Customer code '${customerCode}' is already in use.`,
    );
  }

  const { data, error } = await supabase
    .from("customers")
    .insert({
      company_id: session.company.id,
      customer_code: customerCode,
      company_name: input.companyName,
      company_type: input.companyType,
      address: input.address,
      billing_address: input.billingAddress,
      shipping_address: input.shippingAddress,
      npwp: input.npwp,
      nib: input.nib,
      email: input.email,
      phone: input.phone,
      website: input.website,
      default_payment_terms_days: input.defaultPaymentTermsDays,
      payment_terms_label: input.paymentTermsLabel,
      tax_status: input.taxStatus,
      notes: input.notes,
      created_by: session.user.id,
    })
    .select("*")
    .single<RawCustomerRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to create customer: ${error?.message ?? "unknown"}`,
      "CUSTOMER_CREATE_FAILED",
      400,
    );
  }

  const created = mapCustomerRow(data);

  if (input.primaryPic) {
    const { error: picError } = await supabase
      .from("customer_contacts")
      .insert({
        company_id: session.company.id,
        customer_id: created.id,
        name: input.primaryPic.name,
        position: input.primaryPic.position,
        email: input.primaryPic.email,
        phone: input.primaryPic.phone,
        is_primary: true,
        notes: input.primaryPic.notes,
        is_active: true,
      });

    if (picError) {
      throw new DomainError(
        `Customer created, but failed to save primary PIC: ${picError.message}`,
        "CUSTOMER_CONTACT_CREATE_FAILED",
        500,
      );
    }
  }

  await recordAuditLog(supabase, session, {
    entityType: "customer",
    entityId: created.id,
    entityNumber: created.customerCode,
    action: "customer.created",
    newValues: {
      customerCode: created.customerCode,
      companyName: created.companyName,
      taxStatus: created.taxStatus,
      npwp: created.npwp,
      paymentTermsLabel: created.paymentTermsLabel,
    },
  });

  return created;
}

export async function updateCustomer(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<CustomerRecord> {
  assertPermission(session, "customer.manage");
  const parsed = customerUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid customer update.",
    );
  }
  const input = parsed.data;

  const existing = await assertCustomerExists(
    supabase,
    session.company.id,
    input.id,
  );

  if (existing.archived_at) {
    throw new ValidationError(
      "Archived customer cannot be edited. Restore the customer first.",
    );
  }

  if (existing.customer_code !== input.customerCode) {
    const { data: dup } = await supabase
      .from("customers")
      .select("id")
      .eq("company_id", session.company.id)
      .eq("customer_code", input.customerCode)
      .neq("id", existing.id)
      .maybeSingle<{ id: string }>();
    if (dup) {
      throw new ValidationError(
        `Customer code '${input.customerCode}' is already in use.`,
      );
    }
  }

  const { data, error } = await supabase
    .from("customers")
    .update({
      customer_code: input.customerCode,
      company_name: input.companyName,
      company_type: input.companyType,
      address: input.address,
      billing_address: input.billingAddress,
      shipping_address: input.shippingAddress,
      npwp: input.npwp,
      nib: input.nib,
      email: input.email,
      phone: input.phone,
      website: input.website,
      default_payment_terms_days: input.defaultPaymentTermsDays,
      payment_terms_label: input.paymentTermsLabel,
      tax_status: input.taxStatus,
      notes: input.notes,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawCustomerRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update customer: ${error?.message ?? "unknown"}`,
      "CUSTOMER_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapCustomerRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "customer",
    entityId: updated.id,
    entityNumber: updated.customerCode,
    action: "customer.updated",
    oldValues: {
      companyName: existing.company_name,
      taxStatus: existing.tax_status,
      npwp: existing.npwp,
      paymentTermsLabel: existing.payment_terms_label,
    },
    newValues: {
      companyName: updated.companyName,
      taxStatus: updated.taxStatus,
      npwp: updated.npwp,
      paymentTermsLabel: updated.paymentTermsLabel,
    },
  });

  return updated;
}

export async function setCustomerArchiveStatus(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<CustomerRecord> {
  assertPermission(session, "customer.manage");
  const parsed = customerArchiveSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid archive request.",
    );
  }
  const input = parsed.data;

  const existing = await assertCustomerExists(
    supabase,
    session.company.id,
    input.customerId,
  );

  const { data, error } = await supabase
    .from("customers")
    .update({
      archived_at: input.archive ? new Date().toISOString() : null,
      archived_by: input.archive ? session.user.id : null,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawCustomerRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update customer archive status: ${error?.message ?? "unknown"}`,
      "CUSTOMER_ARCHIVE_FAILED",
      500,
    );
  }

  const updated = mapCustomerRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "customer",
    entityId: updated.id,
    entityNumber: updated.customerCode,
    action: input.archive ? "customer.archived" : "customer.restored",
    reason: input.reason ?? null,
  });

  return updated;
}

export async function addCustomerContact(
  supabase: SupabaseClient,
  session: UserSessionContext,
  customerId: string,
  rawInput: unknown,
): Promise<CustomerContact> {
  assertPermission(session, "customer.manage");
  await assertCustomerExists(supabase, session.company.id, customerId);

  const parsed = customerContactInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid PIC contact input.",
    );
  }
  const input = parsed.data;

  if (input.isPrimary) {
    await supabase
      .from("customer_contacts")
      .update({ is_primary: false })
      .eq("company_id", session.company.id)
      .eq("customer_id", customerId)
      .eq("is_primary", true);
  }

  const { data, error } = await supabase
    .from("customer_contacts")
    .insert({
      company_id: session.company.id,
      customer_id: customerId,
      name: input.name,
      position: input.position,
      email: input.email,
      phone: input.phone,
      is_primary: input.isPrimary,
      notes: input.notes,
      is_active: true,
    })
    .select("*")
    .single<RawContactRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to add customer contact: ${error?.message ?? "unknown"}`,
      "CONTACT_CREATE_FAILED",
      400,
    );
  }

  const created = mapContactRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "customer_contact",
    entityId: created.id,
    entityNumber: created.name,
    action: "customer_contact.created",
    newValues: {
      customerId,
      name: created.name,
      position: created.position,
      isPrimary: created.isPrimary,
    },
  });

  return created;
}

export async function updateCustomerContact(
  supabase: SupabaseClient,
  session: UserSessionContext,
  rawInput: unknown,
): Promise<CustomerContact> {
  assertPermission(session, "customer.manage");
  const parsed = customerContactUpdateSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "Invalid PIC update input.",
    );
  }
  const input = parsed.data;

  const { data: existing, error: findErr } = await supabase
    .from("customer_contacts")
    .select("*")
    .eq("id", input.id)
    .eq("customer_id", input.customerId)
    .eq("company_id", session.company.id)
    .maybeSingle<RawContactRow>();

  if (findErr || !existing) {
    throw new NotFoundError("Customer contact not found.");
  }

  const effectivePrimary = input.isActive ? input.isPrimary : false;

  if (effectivePrimary && !existing.is_primary) {
    await supabase
      .from("customer_contacts")
      .update({ is_primary: false })
      .eq("company_id", session.company.id)
      .eq("customer_id", input.customerId)
      .eq("is_primary", true)
      .neq("id", existing.id);
  }

  const { data, error } = await supabase
    .from("customer_contacts")
    .update({
      name: input.name,
      position: input.position,
      email: input.email,
      phone: input.phone,
      is_primary: effectivePrimary,
      notes: input.notes,
      is_active: input.isActive,
    })
    .eq("id", existing.id)
    .eq("company_id", session.company.id)
    .select("*")
    .single<RawContactRow>();

  if (error || !data) {
    throw new DomainError(
      `Failed to update customer contact: ${error?.message ?? "unknown"}`,
      "CONTACT_UPDATE_FAILED",
      500,
    );
  }

  const updated = mapContactRow(data);
  await recordAuditLog(supabase, session, {
    entityType: "customer_contact",
    entityId: updated.id,
    entityNumber: updated.name,
    action: "customer_contact.updated",
    oldValues: {
      name: existing.name,
      isPrimary: existing.is_primary,
      isActive: existing.is_active,
    },
    newValues: {
      name: updated.name,
      isPrimary: updated.isPrimary,
      isActive: updated.isActive,
    },
  });

  return updated;
}

export async function attachCustomerDocument(
  supabase: SupabaseClient,
  adminStorageClient: SupabaseClient,
  session: UserSessionContext,
  customerId: string,
  file: {
    fileName: string;
    mimeType: string;
    fileBytes: Uint8Array;
    notes?: string | null;
  },
): Promise<StoredDocumentMetadata> {
  assertPermission(session, "customer.manage");
  await assertCustomerExists(supabase, session.company.id, customerId);

  return uploadDocumentRecord(supabase, adminStorageClient, session, {
    documentType: "other",
    referenceType: "customer",
    referenceId: customerId,
    purchaseOrderId: null,
    fileName: file.fileName,
    mimeType: file.mimeType,
    fileBytes: file.fileBytes,
    notes: file.notes ?? null,
  });
}

export async function removeCustomerDocument(
  supabase: SupabaseClient,
  session: UserSessionContext,
  documentId: string,
): Promise<void> {
  assertPermission(session, "customer.manage");
  await archiveDocumentRecord(
    supabase,
    session,
    documentId,
    "Archived from Customer Detail",
  );
}
