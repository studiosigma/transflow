-- Migration 000002: Core Multi-Company, Users, Permissions, Tax Rates, Settings, Document Sequences

CREATE TABLE companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  legal_name TEXT,
  npwp TEXT,
  nib TEXT,
  address TEXT,
  city TEXT,
  province TEXT,
  postal_code TEXT,
  phone TEXT,
  email TEXT,
  website TEXT,
  logo_document_id UUID, -- FK to documents added in migration 000007
  default_currency TEXT NOT NULL DEFAULT 'IDR',
  bank_accounts JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Linked 1-to-1 with Supabase Auth users (auth.users)
CREATE TABLE users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id UUID NOT NULL REFERENCES companies(id),
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  role user_role NOT NULL DEFAULT 'sales',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, email)
);

CREATE INDEX idx_users_company_role ON users(company_id, role) WHERE is_active = true;

-- Extensible Role Permissions Matrix
CREATE TABLE role_permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID REFERENCES companies(id),
  role user_role NOT NULL,
  permission_key TEXT NOT NULL,
  is_allowed BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, role, permission_key)
);

CREATE UNIQUE INDEX uq_role_permissions_system_default
  ON role_permissions(role, permission_key)
  WHERE company_id IS NULL;

-- Configurable Tax Rates per Company (never hardcoded)
CREATE TABLE tax_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  rate_percent NUMERIC(6,4) NOT NULL CHECK (rate_percent >= 0 AND rate_percent <= 100),
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, company_id),
  UNIQUE (company_id, code)
);

CREATE UNIQUE INDEX uq_tax_rates_default_per_company
  ON tax_rates(company_id)
  WHERE is_default = true AND is_active = true;

-- Company Business Policy & Reminder Settings
CREATE TABLE settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL UNIQUE REFERENCES companies(id),
  default_tax_rate_id UUID,
  default_payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (default_payment_terms_days >= 0),
  require_delivery_before_invoice BOOLEAN NOT NULL DEFAULT true,
  allow_over_delivery_with_override BOOLEAN NOT NULL DEFAULT true,
  allow_over_invoice_with_override BOOLEAN NOT NULL DEFAULT true,
  tax_calculation_mode TEXT NOT NULL DEFAULT 'line_sum' CHECK (tax_calculation_mode IN ('line_sum', 'header_net')),
  invoice_due_reminder_days INTEGER[] NOT NULL DEFAULT ARRAY[7, 1],
  po_unprocessed_reminder_days INTEGER NOT NULL DEFAULT 2 CHECK (po_unprocessed_reminder_days >= 0),
  bast_missing_reminder_days INTEGER NOT NULL DEFAULT 3 CHECK (bast_missing_reminder_days >= 0),
  faktur_pajak_missing_reminder_days INTEGER NOT NULL DEFAULT 3 CHECK (faktur_pajak_missing_reminder_days >= 0),
  updated_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (default_tax_rate_id, company_id) REFERENCES tax_rates(id, company_id),
  FOREIGN KEY (updated_by, company_id) REFERENCES users(id, company_id)
);

-- Configurable Atomic Document Numbering Sequences
CREATE TABLE document_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id),
  sequence_type number_sequence_type NOT NULL,
  fiscal_year INTEGER NOT NULL CHECK (fiscal_year >= 0),
  prefix TEXT NOT NULL,
  format_template TEXT NOT NULL DEFAULT '{PREFIX}-{YYYY}-{SEQ:5}',
  padding_length INTEGER NOT NULL DEFAULT 5 CHECK (padding_length BETWEEN 3 AND 10),
  reset_yearly BOOLEAN NOT NULL DEFAULT true,
  last_value INTEGER NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (company_id, sequence_type, fiscal_year)
);
