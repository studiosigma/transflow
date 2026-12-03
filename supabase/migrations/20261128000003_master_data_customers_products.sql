-- Migration 000003: Master Data (Customers, Contacts, Categories, Products, Prices, Price History)

CREATE TABLE customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  customer_code TEXT NOT NULL,
  company_name TEXT NOT NULL,
  company_type TEXT NOT NULL DEFAULT 'PT',
  address TEXT NOT NULL,
  billing_address TEXT,
  shipping_address TEXT,
  npwp TEXT,
  nib TEXT,
  email TEXT,
  phone TEXT,
  website TEXT,
  default_payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (default_payment_terms_days >= 0),
  payment_terms_label TEXT NOT NULL DEFAULT 'NET 30',
  tax_status customer_tax_status NOT NULL DEFAULT 'pkp',
  notes TEXT,
  archived_at TIMESTAMPTZ,
  archived_by UUID,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, customer_code),
  FOREIGN KEY (archived_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_customers_company_active ON customers(company_id, company_name) WHERE archived_at IS NULL;
CREATE INDEX idx_customers_name_trgm ON customers USING gin (company_name gin_trgm_ops);
CREATE INDEX idx_customers_code_trgm ON customers USING gin (customer_code gin_trgm_ops);

CREATE TABLE customer_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  customer_id UUID NOT NULL,
  name TEXT NOT NULL,
  position TEXT,
  email TEXT,
  phone TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  FOREIGN KEY (customer_id, company_id) REFERENCES customers(id, company_id)
);

CREATE INDEX idx_customer_contacts_customer ON customer_contacts(company_id, customer_id) WHERE is_active = true;
CREATE INDEX idx_customer_contacts_name_trgm ON customer_contacts USING gin (name gin_trgm_ops);
CREATE UNIQUE INDEX uq_customer_primary_contact
  ON customer_contacts(company_id, customer_id)
  WHERE is_primary = true AND is_active = true;

CREATE TABLE product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  parent_id UUID,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, code),
  FOREIGN KEY (parent_id, company_id) REFERENCES product_categories(id, company_id)
);

CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  category_id UUID,
  sku TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  description TEXT,
  unit TEXT NOT NULL DEFAULT 'unit',
  item_type TEXT NOT NULL DEFAULT 'goods' CHECK (item_type IN ('goods', 'service')),
  tax_category product_tax_category NOT NULL DEFAULT 'taxable',
  default_tax_rate_id UUID,
  is_active BOOLEAN NOT NULL DEFAULT true,
  archived_at TIMESTAMPTZ,
  archived_by UUID,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, sku),
  FOREIGN KEY (category_id, company_id) REFERENCES product_categories(id, company_id),
  FOREIGN KEY (default_tax_rate_id, company_id) REFERENCES tax_rates(id, company_id),
  FOREIGN KEY (archived_by, company_id) REFERENCES users(id, company_id),
  FOREIGN KEY (created_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_products_company_active ON products(company_id, name) WHERE archived_at IS NULL AND is_active = true;
CREATE INDEX idx_products_name_trgm ON products USING gin (name gin_trgm_ops);
CREATE INDEX idx_products_sku_trgm ON products USING gin (sku gin_trgm_ops);

-- Active & Scheduled Product Prices
CREATE TABLE product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL,
  product_id UUID NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  cost_price NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (cost_price >= 0),
  selling_price NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  effective_from DATE NOT NULL DEFAULT CURRENT_DATE,
  effective_to DATE,
  is_current BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
  FOREIGN KEY (updated_by, company_id) REFERENCES users(id, company_id),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE UNIQUE INDEX uq_product_current_price
  ON product_prices(company_id, product_id)
  WHERE is_current = true;

-- Immutable Price History Log (append-only, protected by trigger)
CREATE TABLE price_histories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  product_id UUID NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  old_cost_price NUMERIC(18,2),
  new_cost_price NUMERIC(18,2) NOT NULL CHECK (new_cost_price >= 0),
  old_selling_price NUMERIC(18,2),
  new_selling_price NUMERIC(18,2) NOT NULL CHECK (new_selling_price >= 0),
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT,
  changed_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (product_id, company_id) REFERENCES products(id, company_id),
  FOREIGN KEY (changed_by, company_id) REFERENCES users(id, company_id)
);

CREATE INDEX idx_price_histories_product_date ON price_histories(company_id, product_id, effective_date DESC, created_at DESC);
