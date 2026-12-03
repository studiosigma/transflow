-- Migration 000006: Billing, Tax Invoices, Adjustments & Payments (Proforma, Invoices, Faktur Pajak, Credit/Debit Notes, Payments, Kwitansi)

-- 1. Proforma Invoices
CREATE TABLE proforma_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  proforma_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  sales_order_id UUID,
  customer_id UUID NOT NULL,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  payment_terms_label TEXT NOT NULL DEFAULT 'NET 30',
  currency TEXT NOT NULL DEFAULT 'IDR',
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_type discount_type NOT NULL DEFAULT 'none',
  discount_value NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  discount_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  tax_base NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_base >= 0),
  tax_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  grand_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  status proforma_status NOT NULL DEFAULT 'draft',
  converted_invoice_id UUID,
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, proforma_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (sales_order_id, company_id) REFERENCES sales_orders(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (updated_by, company_id) REFERENCES users(id, company_id),
  CHECK (due_date >= issue_date)
);

CREATE TABLE proforma_invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  proforma_invoice_id UUID NOT NULL,
  purchase_order_item_id UUID,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  product_id UUID,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  description_snapshot TEXT,
  unit_snapshot TEXT NOT NULL DEFAULT 'unit',
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
  cost_price_snapshot NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (cost_price_snapshot >= 0),
  discount_type discount_type NOT NULL DEFAULT 'none',
  discount_value NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  tax_rate_id UUID,
  tax_rate_percent NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  line_subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_subtotal >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (proforma_invoice_id, line_no),
  FOREIGN KEY (proforma_invoice_id, company_id) REFERENCES proforma_invoices(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_order_item_id, company_id) REFERENCES purchase_order_items(id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
  FOREIGN KEY (tax_rate_id, company_id) REFERENCES tax_rates(id, company_id)
);

-- 2. Invoices
CREATE TABLE invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  invoice_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  sales_order_id UUID,
  delivery_order_id UUID,
  bast_id UUID,
  proforma_invoice_id UUID,
  reissued_from_invoice_id UUID,
  customer_id UUID NOT NULL,
  customer_contact_id UUID,
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,
  payment_terms_label TEXT NOT NULL DEFAULT 'NET 30',
  payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
  currency TEXT NOT NULL DEFAULT 'IDR',
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  discount_type discount_type NOT NULL DEFAULT 'none',
  discount_value NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  discount_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_total >= 0),
  tax_base NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_base >= 0),
  tax_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  grand_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  status invoice_status NOT NULL DEFAULT 'draft',
  is_override BOOLEAN NOT NULL DEFAULT false,
  override_reason TEXT,
  override_approved_by UUID,
  override_approved_at TIMESTAMPTZ,
  issued_at TIMESTAMPTZ,
  issued_by UUID,
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, invoice_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (sales_order_id, company_id) REFERENCES sales_orders(id, company_id),
  FOREIGN KEY (delivery_order_id, company_id) REFERENCES delivery_orders(id, company_id),
  FOREIGN KEY (bast_id, company_id) REFERENCES bast(id, company_id),
  FOREIGN KEY (proforma_invoice_id, company_id) REFERENCES proforma_invoices(id, company_id),
  FOREIGN KEY (reissued_from_invoice_id, company_id) REFERENCES invoices(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (customer_contact_id, company_id) REFERENCES customer_contacts(id, company_id),
  FOREIGN KEY (override_approved_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (issued_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (updated_by, company_id) REFERENCES users(id, company_id),
  CHECK (due_date >= invoice_date),
  CHECK (NOT is_override OR (override_reason IS NOT NULL AND length(trim(override_reason)) >= 5))
);

CREATE INDEX idx_invoices_company_po ON invoices(company_id, purchase_order_id, status);
CREATE INDEX idx_invoices_company_due ON invoices(company_id, due_date, status);
CREATE INDEX idx_invoices_number_trgm ON invoices USING gin (invoice_number gin_trgm_ops);

ALTER TABLE proforma_invoices
  ADD CONSTRAINT fk_proforma_converted_invoice
  FOREIGN KEY (converted_invoice_id, company_id) REFERENCES invoices(id, company_id);

ALTER TABLE delivery_receipts
  ADD CONSTRAINT fk_delivery_receipts_invoice
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id);

CREATE TABLE invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  purchase_order_item_id UUID,
  delivery_order_item_id UUID,
  bast_item_id UUID,
  proforma_invoice_item_id UUID,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  product_id UUID,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  description_snapshot TEXT,
  unit_snapshot TEXT NOT NULL DEFAULT 'unit',
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
  cost_price_snapshot NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (cost_price_snapshot >= 0),
  discount_type discount_type NOT NULL DEFAULT 'none',
  discount_value NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  discount_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  tax_rate_id UUID,
  tax_rate_percent NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  line_subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_subtotal >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (invoice_id, line_no),
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_order_item_id, company_id) REFERENCES purchase_order_items(id, company_id),
  FOREIGN KEY (delivery_order_item_id, company_id) REFERENCES delivery_order_items(id, company_id),
  FOREIGN KEY (bast_item_id, company_id) REFERENCES bast_items(id, company_id),
  FOREIGN KEY (proforma_invoice_item_id, company_id) REFERENCES proforma_invoice_items(id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
  FOREIGN KEY (tax_rate_id, company_id) REFERENCES tax_rates(id, company_id)
);

CREATE INDEX idx_invoice_items_po_item ON invoice_items(company_id, purchase_order_item_id);

-- 3. Tax Invoices (Faktur Pajak)
CREATE TABLE tax_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  purchase_order_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  tax_invoice_number TEXT NOT NULL,
  tax_invoice_date DATE NOT NULL,
  dpp NUMERIC(18,2) NOT NULL CHECK (dpp >= 0),
  ppn NUMERIC(18,2) NOT NULL CHECK (ppn >= 0),
  tax_rate_percent NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  document_id UUID, -- FK to documents added in migration 000007
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'replaced', 'cancelled')),
  notes TEXT,
  uploaded_by UUID,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id),
  FOREIGN KEY (uploaded_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id)
);

CREATE UNIQUE INDEX uq_tax_invoice_number_active
  ON tax_invoices(company_id, tax_invoice_number)
  WHERE status <> 'cancelled';
CREATE INDEX idx_tax_invoices_invoice ON tax_invoices(company_id, invoice_id);
CREATE INDEX idx_tax_invoices_number_trgm ON tax_invoices USING gin (tax_invoice_number gin_trgm_ops);

-- 4. Credit Notes (Value Reduction / Correction)
CREATE TABLE credit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  credit_note_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_base NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_base >= 0),
  tax_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  grand_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  status adjustment_note_status NOT NULL DEFAULT 'draft',
  applied_at TIMESTAMPTZ,
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, credit_note_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE TABLE credit_note_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  credit_note_id UUID NOT NULL,
  invoice_item_id UUID,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  product_id UUID,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_snapshot TEXT NOT NULL DEFAULT 'unit',
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
  tax_rate_id UUID,
  tax_rate_percent NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  line_subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_subtotal >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (credit_note_id, line_no),
  FOREIGN KEY (credit_note_id, company_id) REFERENCES credit_notes(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_item_id, company_id) REFERENCES invoice_items(id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
  FOREIGN KEY (tax_rate_id, company_id) REFERENCES tax_rates(id, company_id)
);

-- 5. Debit Notes (Value Addition / Correction)
CREATE TABLE debit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  debit_note_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_base NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_base >= 0),
  tax_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_total >= 0),
  grand_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
  status adjustment_note_status NOT NULL DEFAULT 'draft',
  applied_at TIMESTAMPTZ,
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, debit_note_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE TABLE debit_note_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  debit_note_id UUID NOT NULL,
  invoice_item_id UUID,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  product_id UUID,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_snapshot TEXT NOT NULL DEFAULT 'unit',
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(18,2) NOT NULL CHECK (unit_price >= 0),
  tax_rate_id UUID,
  tax_rate_percent NUMERIC(6,4) NOT NULL DEFAULT 0 CHECK (tax_rate_percent >= 0 AND tax_rate_percent <= 100),
  tax_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  line_subtotal NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_subtotal >= 0),
  line_total NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (debit_note_id, line_no),
  FOREIGN KEY (debit_note_id, company_id) REFERENCES debit_notes(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (invoice_item_id, company_id) REFERENCES invoice_items(id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
  FOREIGN KEY (tax_rate_id, company_id) REFERENCES tax_rates(id, company_id)
);

-- 6. Payments (Partial & Full)
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  payment_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'IDR',
  payment_method payment_method NOT NULL DEFAULT 'bank_transfer',
  bank_name TEXT,
  bank_account TEXT,
  reference_number TEXT,
  attachment_document_id UUID, -- FK to documents added in migration 000007
  status payment_status NOT NULL DEFAULT 'confirmed',
  notes TEXT,
  confirmed_at TIMESTAMPTZ,
  confirmed_by UUID,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, payment_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (confirmed_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_payments_invoice ON payments(company_id, invoice_id, status);
CREATE INDEX idx_payments_po ON payments(company_id, purchase_order_id);
CREATE INDEX idx_payments_ref_trgm ON payments USING gin (reference_number gin_trgm_ops);
CREATE INDEX idx_payments_number_trgm ON payments USING gin (payment_number gin_trgm_ops);

-- 7. Receipts / Kwitansi
CREATE TABLE receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  receipt_number TEXT NOT NULL,
  payment_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  purchase_order_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  receipt_date DATE NOT NULL DEFAULT CURRENT_DATE,
  amount NUMERIC(18,2) NOT NULL CHECK (amount > 0),
  amount_in_words TEXT NOT NULL,
  payment_purpose TEXT NOT NULL,
  issuer_name TEXT,
  issuer_position TEXT,
  document_id UUID, -- FK to documents added in migration 000007
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled')),
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, receipt_number),
  FOREIGN KEY (payment_id, company_id) REFERENCES payments(id, company_id),
  FOREIGN KEY (invoice_id, company_id) REFERENCES invoices(id, company_id),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE UNIQUE INDEX uq_receipt_active_per_payment
  ON receipts(company_id, payment_id)
  WHERE status <> 'cancelled';
