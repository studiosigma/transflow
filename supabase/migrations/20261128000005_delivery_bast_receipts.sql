-- Migration 000005: Fulfillment & Handover (Delivery Orders / Surat Jalan, BAST, Delivery Receipts)

-- 1. Delivery Orders (Surat Jalan)
CREATE TABLE delivery_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  sj_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  sales_order_id UUID,
  customer_id UUID NOT NULL,
  customer_contact_id UUID,
  delivery_date DATE NOT NULL DEFAULT CURRENT_DATE,
  shipping_address TEXT NOT NULL,
  driver_name TEXT,
  vehicle_number TEXT,
  expedition_name TEXT,
  tracking_number TEXT,
  status delivery_status NOT NULL DEFAULT 'draft',
  is_override BOOLEAN NOT NULL DEFAULT false,
  override_reason TEXT,
  override_approved_by UUID,
  override_approved_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, sj_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (sales_order_id, company_id) REFERENCES sales_orders(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (customer_contact_id, company_id) REFERENCES customer_contacts(id, company_id),
  FOREIGN KEY (override_approved_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (updated_by, company_id) REFERENCES users(id, company_id),
  CHECK (NOT is_override OR (override_reason IS NOT NULL AND length(trim(override_reason)) >= 5))
);

CREATE INDEX idx_do_company_po ON delivery_orders(company_id, purchase_order_id, status);
CREATE INDEX idx_do_number_trgm ON delivery_orders USING gin (sj_number gin_trgm_ops);

CREATE TABLE delivery_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  delivery_order_id UUID NOT NULL,
  purchase_order_item_id UUID NOT NULL,
  sales_order_item_id UUID,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  product_id UUID,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_snapshot TEXT NOT NULL DEFAULT 'unit',
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  unit_price_snapshot NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_price_snapshot >= 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (delivery_order_id, line_no),
  FOREIGN KEY (delivery_order_id, company_id) REFERENCES delivery_orders(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (purchase_order_item_id, company_id) REFERENCES purchase_order_items(id, company_id),
  FOREIGN KEY (sales_order_item_id, company_id) REFERENCES sales_order_items(id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id)
);

CREATE INDEX idx_doi_po_item ON delivery_order_items(company_id, purchase_order_item_id);

-- 2. BAST (Berita Acara Serah Terima Barang / Jasa)
CREATE TABLE bast (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  bast_number TEXT NOT NULL,
  purchase_order_id UUID NOT NULL,
  sales_order_id UUID,
  delivery_order_id UUID,
  customer_id UUID NOT NULL,
  bast_date DATE NOT NULL DEFAULT CURRENT_DATE,
  handover_location TEXT,
  receiver_name TEXT NOT NULL,
  receiver_position TEXT,
  receiver_phone TEXT,
  issuer_name TEXT,
  issuer_position TEXT,
  signature_document_id UUID, -- FK to documents added in migration 000007
  attachment_document_id UUID, -- FK to documents added in migration 000007
  status bast_status NOT NULL DEFAULT 'draft',
  signed_at TIMESTAMPTZ,
  notes TEXT,
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, bast_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (sales_order_id, company_id) REFERENCES sales_orders(id, company_id),
  FOREIGN KEY (delivery_order_id, company_id) REFERENCES delivery_orders(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (updated_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_bast_company_po ON bast(company_id, purchase_order_id, status);
CREATE INDEX idx_bast_number_trgm ON bast USING gin (bast_number gin_trgm_ops);

CREATE TABLE bast_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  bast_id UUID NOT NULL,
  delivery_order_item_id UUID,
  purchase_order_item_id UUID NOT NULL,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  product_id UUID,
  sku_snapshot TEXT NOT NULL,
  product_name_snapshot TEXT NOT NULL,
  unit_snapshot TEXT NOT NULL DEFAULT 'unit',
  quantity NUMERIC(18,4) NOT NULL CHECK (quantity > 0),
  condition_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (bast_id, line_no),
  FOREIGN KEY (bast_id, company_id) REFERENCES bast(id, company_id) ON DELETE CASCADE,
  FOREIGN KEY (delivery_order_item_id, company_id) REFERENCES delivery_order_items(id, company_id),
  FOREIGN KEY (purchase_order_item_id, company_id) REFERENCES purchase_order_items(id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id)
);

-- 3. Delivery Receipts / Tanda Terima (Goods or Physical Document Handover)
CREATE TABLE delivery_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  receipt_number TEXT NOT NULL,
  receipt_kind TEXT NOT NULL DEFAULT 'goods' CHECK (receipt_kind IN ('goods', 'document')),
  purchase_order_id UUID NOT NULL,
  delivery_order_id UUID,
  bast_id UUID,
  invoice_id UUID, -- FK to invoices added in migration 000006
  customer_id UUID NOT NULL,
  received_date DATE NOT NULL DEFAULT CURRENT_DATE,
  receiver_name TEXT NOT NULL,
  receiver_position TEXT,
  document_id UUID, -- FK to documents added in migration 000007
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('draft', 'confirmed', 'cancelled')),
  cancelled_at TIMESTAMPTZ,
  cancelled_by UUID,
  cancellation_reason TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, receipt_number),
  FOREIGN KEY (purchase_order_id, company_id) REFERENCES purchase_orders(id, company_id),
  FOREIGN KEY (delivery_order_id, company_id) REFERENCES delivery_orders(id, company_id),
  FOREIGN KEY (bast_id, company_id) REFERENCES bast(id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id),
  FOREIGN KEY (cancelled_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_delivery_receipts_po ON delivery_receipts(company_id, purchase_order_id);
