-- Migration 000001: Extensions and Domain Enum Types
-- Integrated Sales & Transaction Management System (Transflow)

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- User & RBAC Roles
CREATE TYPE user_role AS ENUM (
  'admin',
  'sales',
  'finance',
  'warehouse'
);

-- Customer & Product Tax Classification
CREATE TYPE customer_tax_status AS ENUM (
  'pkp',
  'non_pkp',
  'exempt',
  'export'
);

CREATE TYPE product_tax_category AS ENUM (
  'taxable',
  'exempt',
  'zero_rated'
);

CREATE TYPE discount_type AS ENUM (
  'none',
  'percentage',
  'fixed_amount'
);

-- Document Status Enums (Aligned with Master Prompt Section 20)
CREATE TYPE quotation_status AS ENUM (
  'draft',
  'sent',
  'negotiation',
  'approved',
  'rejected',
  'expired'
);

CREATE TYPE po_status AS ENUM (
  'received',
  'verified',
  'processing',
  'partial',
  'completed',
  'cancelled'
);

CREATE TYPE sales_order_status AS ENUM (
  'draft',
  'confirmed',
  'processing',
  'completed',
  'cancelled'
);

CREATE TYPE purchase_request_status AS ENUM (
  'draft',
  'submitted',
  'approved',
  'ordered',
  'received',
  'cancelled'
);

CREATE TYPE delivery_status AS ENUM (
  'draft',
  'prepared',
  'delivered',
  'partial',
  'completed',
  'cancelled'
);

CREATE TYPE bast_status AS ENUM (
  'draft',
  'issued',
  'signed',
  'completed',
  'cancelled'
);

CREATE TYPE proforma_status AS ENUM (
  'draft',
  'issued',
  'converted',
  'cancelled'
);

CREATE TYPE invoice_status AS ENUM (
  'draft',
  'issued',
  'partially_paid',
  'paid',
  'overdue',
  'cancelled'
);

CREATE TYPE adjustment_note_status AS ENUM (
  'draft',
  'issued',
  'applied',
  'cancelled'
);

CREATE TYPE payment_status AS ENUM (
  'pending',
  'confirmed',
  'reversed',
  'cancelled'
);

CREATE TYPE payment_method AS ENUM (
  'bank_transfer',
  'virtual_account',
  'cheque',
  'giro',
  'cash',
  'other'
);

CREATE TYPE document_category AS ENUM (
  'quotation',
  'customer_po',
  'sales_order',
  'purchase_request',
  'surat_jalan',
  'bast',
  'delivery_receipt',
  'proforma_invoice',
  'invoice',
  'faktur_pajak',
  'payment_proof',
  'kwitansi',
  'credit_note',
  'debit_note',
  'other'
);

CREATE TYPE number_sequence_type AS ENUM (
  'QT',
  'PO',
  'SO',
  'PR',
  'SJ',
  'BAST',
  'DR',
  'PI',
  'INV',
  'PAY',
  'KW',
  'CN',
  'DN'
);
