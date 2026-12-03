-- Migration 000007: Document Center, Audit Logs, OCR Import Staging, and Analytical Views

-- 1. Unified Document Center Metadata (binaries live in Supabase Storage, never BYTEA in DB)
CREATE TABLE documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  document_type document_category NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id UUID NOT NULL,
  purchase_order_id UUID,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  storage_bucket TEXT NOT NULL DEFAULT 'transflow-documents',
  storage_path TEXT NOT NULL,
  checksum_sha256 TEXT,
  notes TEXT,
  uploaded_by UUID,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_archived BOOLEAN NOT NULL DEFAULT false,
  archived_at TIMESTAMPTZ,
  archived_by UUID,
  UNIQUE (id, company_id),
  UNIQUE (storage_bucket, storage_path),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (uploaded_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (archived_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_documents_company_type ON documents(company_id, document_type, uploaded_at DESC) WHERE is_archived = false;
CREATE INDEX idx_documents_po ON documents(company_id, purchase_order_id) WHERE is_archived = false;
CREATE INDEX idx_documents_ref ON documents(company_id, reference_type, reference_id);

-- Wire deferred Foreign Keys pointing to documents
ALTER TABLE companies
  ADD CONSTRAINT fk_companies_logo_document
  FOREIGN KEY (logo_document_id, id) REFERENCES documents(id, company_id);

ALTER TABLE purchase_orders
  ADD CONSTRAINT fk_po_source_document
  FOREIGN KEY (source_document_id, company_id) REFERENCES documents(id, company_id);

ALTER TABLE bast
  ADD CONSTRAINT fk_bast_signature_document
  FOREIGN KEY (signature_document_id, company_id) REFERENCES documents(id, company_id),
  ADD CONSTRAINT fk_bast_attachment_document
  FOREIGN KEY (attachment_document_id, company_id) REFERENCES documents(id, company_id);

ALTER TABLE delivery_receipts
  ADD CONSTRAINT fk_delivery_receipts_document
  FOREIGN KEY (document_id, company_id) REFERENCES documents(id, company_id);

ALTER TABLE tax_invoices
  ADD CONSTRAINT fk_tax_invoices_document
  FOREIGN KEY (document_id, company_id) REFERENCES documents(id, company_id);

ALTER TABLE payments
  ADD CONSTRAINT fk_payments_attachment_document
  FOREIGN KEY (attachment_document_id, company_id) REFERENCES documents(id, company_id);

ALTER TABLE receipts
  ADD CONSTRAINT fk_receipts_document
  FOREIGN KEY (document_id, company_id) REFERENCES documents(id, company_id);

-- 2. Immutable Audit Logs
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  actor_id UUID,
  actor_name_snapshot TEXT NOT NULL,
  actor_role_snapshot TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  entity_number TEXT,
  purchase_order_id UUID,
  action TEXT NOT NULL,
  old_values JSONB,
  new_values JSONB,
  reason TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (actor_id, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id)
);

CREATE INDEX idx_audit_logs_company_time ON audit_logs(company_id, created_at DESC);
CREATE INDEX idx_audit_logs_po_time ON audit_logs(company_id, purchase_order_id, created_at ASC) WHERE purchase_order_id IS NOT NULL;
CREATE INDEX idx_audit_logs_entity ON audit_logs(company_id, entity_type, entity_id);

-- 3. Phase 17 AI / OCR Document Staging (never writes directly to PO without user confirmation)
CREATE TABLE ocr_import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  document_id UUID NOT NULL,
  target_entity_type TEXT NOT NULL DEFAULT 'customer_po' CHECK (target_entity_type IN ('customer_po', 'tax_invoice')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'extracted', 'reviewed', 'confirmed', 'rejected', 'failed')),
  raw_extraction JSONB,
  normalized_payload JSONB,
  confidence_scores JSONB,
  error_message TEXT,
  reviewed_by UUID,
  reviewed_at TIMESTAMPTZ,
  imported_entity_id UUID,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  FOREIGN KEY (document_id, company_id) REFERENCES documents(id, company_id),
  FOREIGN KEY (reviewed_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_ocr_jobs_company_status ON ocr_import_jobs(company_id, status, created_at DESC);

-- 4. Analytical Views (PostgreSQL 15+ security_invoker = true so caller RLS applies)

-- 4A. Per-PO-Item Quantity Fulfillment & Invoicing Availability
CREATE OR REPLACE VIEW v_po_item_fulfillment
WITH (security_invoker = true) AS
SELECT
  poi.company_id,
  poi.purchase_order_id,
  poi.id AS purchase_order_item_id,
  poi.line_no,
  poi.product_id,
  poi.sku_snapshot,
  poi.product_name_snapshot,
  poi.unit_snapshot,
  poi.item_type_snapshot,
  poi.quantity AS ordered_qty,
  poi.unit_price,
  poi.cost_price_snapshot,
  poi.line_total AS ordered_line_total,
  COALESCE(del.allocated_qty, 0)::NUMERIC(18,4) AS allocated_delivery_qty,
  COALESCE(del.delivered_qty, 0)::NUMERIC(18,4) AS delivered_qty,
  GREATEST(0::NUMERIC(18,4), poi.quantity - COALESCE(del.allocated_qty, 0))::NUMERIC(18,4) AS remaining_delivery_qty,
  COALESCE(bst.bast_qty, 0)::NUMERIC(18,4) AS bast_qty,
  COALESCE(inv.invoiced_qty, 0)::NUMERIC(18,4) AS invoiced_qty,
  GREATEST(0::NUMERIC(18,4), COALESCE(del.delivered_qty, 0) - COALESCE(inv.invoiced_qty, 0))::NUMERIC(18,4) AS available_to_invoice_delivered_qty,
  GREATEST(0::NUMERIC(18,4), poi.quantity - COALESCE(inv.invoiced_qty, 0))::NUMERIC(18,4) AS available_to_invoice_ordered_qty
FROM purchase_order_items poi
LEFT JOIN (
  SELECT
    doi.purchase_order_item_id,
    SUM(CASE WHEN d.status IN ('prepared', 'delivered', 'partial', 'completed') THEN doi.quantity ELSE 0 END) AS allocated_qty,
    SUM(CASE WHEN d.status IN ('delivered', 'partial', 'completed') THEN doi.quantity ELSE 0 END) AS delivered_qty
  FROM delivery_order_items doi
  JOIN delivery_orders d ON d.id = doi.delivery_order_id AND d.company_id = doi.company_id
  GROUP BY doi.purchase_order_item_id
) del ON del.purchase_order_item_id = poi.id
LEFT JOIN (
  SELECT
    bi.purchase_order_item_id,
    SUM(CASE WHEN b.status IN ('issued', 'signed', 'completed') THEN bi.quantity ELSE 0 END) AS bast_qty
  FROM bast_items bi
  JOIN bast b ON b.id = bi.bast_id AND b.company_id = bi.company_id
  GROUP BY bi.purchase_order_item_id
) bst ON bst.purchase_order_item_id = poi.id
LEFT JOIN (
  SELECT
    ii.purchase_order_item_id,
    SUM(CASE WHEN i.status IN ('issued', 'partially_paid', 'paid', 'overdue') THEN ii.quantity ELSE 0 END) AS invoiced_qty
  FROM invoice_items ii
  JOIN invoices i ON i.id = ii.invoice_id AND i.company_id = ii.company_id
  WHERE ii.purchase_order_item_id IS NOT NULL
  GROUP BY ii.purchase_order_item_id
) inv ON inv.purchase_order_item_id = poi.id;

-- 4B. Per-Invoice Financial Summary (Net Collectible, Paid, Outstanding, Effective Status)
CREATE OR REPLACE VIEW v_invoice_financials
WITH (security_invoker = true) AS
SELECT
  i.id AS invoice_id,
  i.company_id,
  i.purchase_order_id,
  i.customer_id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.status AS stored_status,
  i.grand_total AS original_total,
  COALESCE(cn.total_credit, 0)::NUMERIC(18,2) AS credit_note_total,
  COALESCE(dn.total_debit, 0)::NUMERIC(18,2) AS debit_note_total,
  (i.grand_total - COALESCE(cn.total_credit, 0) + COALESCE(dn.total_debit, 0))::NUMERIC(18,2) AS net_invoice_total,
  COALESCE(pay.total_paid, 0)::NUMERIC(18,2) AS paid_total,
  GREATEST(
    0::NUMERIC(18,2),
    (i.grand_total - COALESCE(cn.total_credit, 0) + COALESCE(dn.total_debit, 0)) - COALESCE(pay.total_paid, 0)
  )::NUMERIC(18,2) AS outstanding_amount,
  CASE
    WHEN i.status IN ('draft', 'cancelled') THEN i.status
    WHEN ((i.grand_total - COALESCE(cn.total_credit, 0) + COALESCE(dn.total_debit, 0)) - COALESCE(pay.total_paid, 0)) <= 0 THEN 'paid'::invoice_status
    WHEN i.due_date < CURRENT_DATE THEN 'overdue'::invoice_status
    WHEN COALESCE(pay.total_paid, 0) > 0 THEN 'partially_paid'::invoice_status
    ELSE 'issued'::invoice_status
  END AS effective_status
FROM invoices i
LEFT JOIN (
  SELECT invoice_id, SUM(grand_total) AS total_credit
  FROM credit_notes
  WHERE status IN ('issued', 'applied')
  GROUP BY invoice_id
) cn ON cn.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id, SUM(grand_total) AS total_debit
  FROM debit_notes
  WHERE status IN ('issued', 'applied')
  GROUP BY invoice_id
) dn ON dn.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id, SUM(amount) AS total_paid
  FROM payments
  WHERE status = 'confirmed'
  GROUP BY invoice_id
) pay ON pay.invoice_id = i.id;

-- 4C. Per-PO Transaction Workspace Financial Rollup
CREATE OR REPLACE VIEW v_po_financial_summary
WITH (security_invoker = true) AS
SELECT
  po.id AS purchase_order_id,
  po.company_id,
  po.po_number,
  po.external_po_number,
  po.customer_id,
  po.status AS po_status,
  po.grand_total AS po_value,
  COALESCE(del.delivered_value, 0)::NUMERIC(18,2) AS delivered_value,
  COALESCE(inv.invoiced_value, 0)::NUMERIC(18,2) AS invoiced_value,
  COALESCE(inv.paid_value, 0)::NUMERIC(18,2) AS paid_value,
  COALESCE(inv.outstanding_value, 0)::NUMERIC(18,2) AS outstanding_value,
  (po.tax_base - COALESCE(cogs.total_cost, 0))::NUMERIC(18,2) AS estimated_gross_profit
FROM purchase_orders po
LEFT JOIN (
  SELECT
    f.purchase_order_id,
    ROUND(SUM((f.delivered_qty / NULLIF(f.ordered_qty, 0)) * f.ordered_line_total), 2) AS delivered_value
  FROM v_po_item_fulfillment f
  GROUP BY f.purchase_order_id
) del ON del.purchase_order_id = po.id
LEFT JOIN (
  SELECT
    purchase_order_id,
    SUM(net_invoice_total) AS invoiced_value,
    SUM(paid_total) AS paid_value,
    SUM(outstanding_amount) AS outstanding_value
  FROM v_invoice_financials
  WHERE stored_status NOT IN ('draft', 'cancelled')
  GROUP BY purchase_order_id
) inv ON inv.purchase_order_id = po.id
LEFT JOIN (
  SELECT
    purchase_order_id,
    ROUND(SUM(quantity * cost_price_snapshot), 2) AS total_cost
  FROM purchase_order_items
  GROUP BY purchase_order_id
) cogs ON cogs.purchase_order_id = po.id;
