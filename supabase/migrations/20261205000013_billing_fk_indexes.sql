-- Add covering indexes for high-traffic composite foreign keys on core billing & document tables
-- Improves tenant-scoped joins, cascade checks, and billing packet lookups.

CREATE INDEX IF NOT EXISTS idx_po_customer_company
  ON purchase_orders (customer_id, company_id);
CREATE INDEX IF NOT EXISTS idx_po_quotation_company
  ON purchase_orders (quotation_id, company_id);
CREATE INDEX IF NOT EXISTS idx_po_source_doc_company
  ON purchase_orders (source_document_id, company_id);

CREATE INDEX IF NOT EXISTS idx_do_po_company
  ON delivery_orders (purchase_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_do_so_company
  ON delivery_orders (sales_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_do_customer_company
  ON delivery_orders (customer_id, company_id);

CREATE INDEX IF NOT EXISTS idx_dr_po_company
  ON delivery_receipts (purchase_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_dr_do_company
  ON delivery_receipts (delivery_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_dr_doc_company
  ON delivery_receipts (document_id, company_id);

CREATE INDEX IF NOT EXISTS idx_inv_po_company
  ON invoices (purchase_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_inv_do_company
  ON invoices (delivery_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_inv_customer_company
  ON invoices (customer_id, company_id);
CREATE INDEX IF NOT EXISTS idx_inv_bast_company
  ON invoices (bast_id, company_id);
CREATE INDEX IF NOT EXISTS idx_inv_proforma_company
  ON invoices (proforma_invoice_id, company_id);

CREATE INDEX IF NOT EXISTS idx_tax_inv_invoice_company
  ON tax_invoices (invoice_id, company_id);
CREATE INDEX IF NOT EXISTS idx_tax_inv_po_company
  ON tax_invoices (purchase_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_tax_inv_doc_company
  ON tax_invoices (document_id, company_id);

CREATE INDEX IF NOT EXISTS idx_pay_invoice_company
  ON payments (invoice_id, company_id);
CREATE INDEX IF NOT EXISTS idx_pay_po_company
  ON payments (purchase_order_id, company_id);
CREATE INDEX IF NOT EXISTS idx_pay_customer_company
  ON payments (customer_id, company_id);

CREATE INDEX IF NOT EXISTS idx_docs_po_company
  ON documents (purchase_order_id, company_id);
