# Database Schema Specification (PostgreSQL / Supabase)
## Integrated Sales & Transaction Management System (`Transflow`)

**Database Engine:** PostgreSQL 15+ (Supabase)  
**Primary Key Strategy:** `UUID` (`gen_random_uuid()`)  
**Numeric Precision:** `NUMERIC(18,2)` untuk nilai uang, `NUMERIC(18,4)` untuk kuantitas, `NUMERIC(6,4)` untuk persentase tarif/diskon. Tidak ada tipe `FLOAT`/`DOUBLE`.  
**Tenant Isolation:** Seluruh tabel domain memiliki `company_id` NOT NULL, composite unique `(id, company_id)`, composite foreign keys, dan Row Level Security (RLS).

---

## 1. PostgreSQL Enum Types

| Enum Name | Values |
| :--- | :--- |
| `user_role` | `admin`, `sales`, `finance`, `warehouse` |
| `customer_tax_status` | `pkp`, `non_pkp`, `exempt`, `export` |
| `product_tax_category` | `taxable`, `exempt`, `zero_rated` |
| `discount_type` | `none`, `percentage`, `fixed_amount` |
| `quotation_status` | `draft`, `sent`, `negotiation`, `approved`, `rejected`, `expired` |
| `po_status` | `received`, `verified`, `processing`, `partial`, `completed`, `cancelled` |
| `sales_order_status` | `draft`, `confirmed`, `processing`, `completed`, `cancelled` |
| `purchase_request_status` | `draft`, `submitted`, `approved`, `ordered`, `received`, `cancelled` |
| `delivery_status` | `draft`, `prepared`, `delivered`, `partial`, `completed`, `cancelled` |
| `bast_status` | `draft`, `issued`, `signed`, `completed`, `cancelled` |
| `proforma_status` | `draft`, `issued`, `converted`, `cancelled` |
| `invoice_status` | `draft`, `issued`, `partially_paid`, `paid`, `overdue`, `cancelled` |
| `adjustment_note_status` | `draft`, `issued`, `applied`, `cancelled` |
| `payment_status` | `pending`, `confirmed`, `reversed`, `cancelled` |
| `payment_method` | `bank_transfer`, `virtual_account`, `cheque`, `giro`, `cash`, `other` |
| `document_category` | `quotation`, `customer_po`, `sales_order`, `purchase_request`, `surat_jalan`, `bast`, `delivery_receipt`, `proforma_invoice`, `invoice`, `faktur_pajak`, `payment_proof`, `kwitansi`, `credit_note`, `debit_note`, `other` |
| `number_sequence_type` | `QT`, `PO`, `SO`, `PR`, `SJ`, `BAST`, `DR`, `PI`, `INV`, `PAY`, `KW`, `CN`, `DN` |

---

## 2. Table Definitions by Layer

### 2.1 Core Tenant, Auth & Settings

#### `companies`
- `id` `UUID PK`
- `code` `TEXT UNIQUE NOT NULL`
- `name` `TEXT NOT NULL`
- `legal_name` `TEXT`
- `npwp`, `nib`, `address`, `city`, `province`, `postal_code`, `phone`, `email`, `website` `TEXT`
- `default_currency` `TEXT NOT NULL DEFAULT 'IDR'`
- `bank_accounts` `JSONB NOT NULL DEFAULT '[]'`
- `is_active` `BOOLEAN NOT NULL DEFAULT true`
- `created_at`, `updated_at` `TIMESTAMPTZ`

#### `users`
- `id` `UUID PK REFERENCES auth.users(id) ON DELETE CASCADE`
- `company_id` `UUID NOT NULL REFERENCES companies(id)`
- `full_name` `TEXT NOT NULL`
- `email` `TEXT NOT NULL`
- `phone` `TEXT`
- `role` `user_role NOT NULL DEFAULT 'sales'`
- `is_active` `BOOLEAN NOT NULL DEFAULT true`
- `created_at`, `updated_at` `TIMESTAMPTZ`
- **Constraints:** `UNIQUE (id, company_id)`, `UNIQUE (company_id, email)`

#### `role_permissions`
- `id` `UUID PK`
- `company_id` `UUID REFERENCES companies(id)` *(NULL = system default)*
- `role` `user_role NOT NULL`
- `permission_key` `TEXT NOT NULL` *(mis. `invoice.override_qty`, `product.update_price`, `payment.confirm`)*
- `is_allowed` `BOOLEAN NOT NULL DEFAULT true`
- `created_at` `TIMESTAMPTZ`

#### `tax_rates`
- `id` `UUID PK`
- `company_id` `UUID NOT NULL REFERENCES companies(id)`
- `code` `TEXT NOT NULL` *(mis. `PPN11`, `PPN12`, `NON_PPN`)*
- `name` `TEXT NOT NULL`
- `rate_percent` `NUMERIC(6,4) NOT NULL`
- `is_default` `BOOLEAN NOT NULL DEFAULT false`
- `is_active` `BOOLEAN NOT NULL DEFAULT true`
- `created_at`, `updated_at` `TIMESTAMPTZ`
- **Constraints:** `UNIQUE (id, company_id)`, `UNIQUE (company_id, code)`

#### `settings`
- `id` `UUID PK`
- `company_id` `UUID UNIQUE NOT NULL REFERENCES companies(id)`
- `default_tax_rate_id` `UUID` *(FK -> `tax_rates`)*
- `default_payment_terms_days` `INTEGER NOT NULL DEFAULT 30`
- `require_delivery_before_invoice` `BOOLEAN NOT NULL DEFAULT true`
- `allow_over_delivery_with_override` `BOOLEAN NOT NULL DEFAULT true`
- `allow_over_invoice_with_override` `BOOLEAN NOT NULL DEFAULT true`
- `tax_calculation_mode` `TEXT NOT NULL DEFAULT 'line_sum'` (`line_sum` | `header_net`)
- `invoice_due_reminder_days` `INTEGER[] NOT NULL DEFAULT '{7,1}'`
- `po_unprocessed_reminder_days` `INTEGER NOT NULL DEFAULT 2`
- `bast_missing_reminder_days` `INTEGER NOT NULL DEFAULT 3`
- `faktur_pajak_missing_reminder_days` `INTEGER NOT NULL DEFAULT 3`
- `updated_by` `UUID`
- `created_at`, `updated_at` `TIMESTAMPTZ`

#### `document_sequences`
- `id` `UUID PK`
- `company_id` `UUID NOT NULL REFERENCES companies(id)`
- `sequence_type` `number_sequence_type NOT NULL`
- `fiscal_year` `INTEGER NOT NULL`
- `prefix` `TEXT NOT NULL`
- `format_template` `TEXT NOT NULL DEFAULT '{PREFIX}-{YYYY}-{SEQ:5}'`
- `padding_length` `INTEGER NOT NULL DEFAULT 5`
- `reset_yearly` `BOOLEAN NOT NULL DEFAULT true`
- `last_value` `INTEGER NOT NULL DEFAULT 0`
- `updated_at` `TIMESTAMPTZ`
- **Constraints:** `UNIQUE (company_id, sequence_type, fiscal_year)`

---

### 2.2 Master Data (Customers, Products & Price History)

#### `customers`
- `id` `UUID PK`, `company_id` `UUID NOT NULL`, `customer_code` `TEXT NOT NULL`
- `company_name` `TEXT NOT NULL`, `company_type` `TEXT NOT NULL DEFAULT 'PT'`
- `address` `TEXT NOT NULL`, `billing_address` `TEXT`, `shipping_address` `TEXT`
- `npwp`, `nib`, `email`, `phone`, `website` `TEXT`
- `default_payment_terms_days` `INTEGER NOT NULL DEFAULT 30`, `payment_terms_label` `TEXT NOT NULL DEFAULT 'NET 30'`
- `tax_status` `customer_tax_status NOT NULL DEFAULT 'pkp'`
- `notes` `TEXT`
- `archived_at` `TIMESTAMPTZ`, `archived_by` `UUID`, `created_by` `UUID`, `created_at`, `updated_at`
- **Indexes:** GIN trigram index pada `company_name` dan `customer_code`.

#### `customer_contacts`
- `id` `UUID PK`, `company_id` `UUID NOT NULL`, `customer_id` `UUID NOT NULL`
- `name` `TEXT NOT NULL`, `position` `TEXT`, `email` `TEXT`, `phone` `TEXT`
- `is_primary` `BOOLEAN NOT NULL DEFAULT false`, `notes` `TEXT`, `is_active` `BOOLEAN NOT NULL DEFAULT true`
- `created_at`, `updated_at`

#### `product_categories`
- `id` `UUID PK`, `company_id` `UUID NOT NULL`, `parent_id` `UUID`
- `code` `TEXT NOT NULL`, `name` `TEXT NOT NULL`, `description` `TEXT`, `is_active` `BOOLEAN NOT NULL DEFAULT true`

#### `products`
- `id` `UUID PK`, `company_id` `UUID NOT NULL`, `category_id` `UUID`
- `sku` `TEXT NOT NULL`, `name` `TEXT NOT NULL`, `brand` `TEXT`, `description` `TEXT`
- `unit` `TEXT NOT NULL DEFAULT 'unit'`, `item_type` `TEXT NOT NULL DEFAULT 'goods'` (`goods` | `service`)
- `tax_category` `product_tax_category NOT NULL DEFAULT 'taxable'`, `default_tax_rate_id` `UUID`
- `is_active` `BOOLEAN NOT NULL DEFAULT true`, `archived_at` `TIMESTAMPTZ`, `archived_by` `UUID`, `created_by` `UUID`, `created_at`, `updated_at`

#### `product_prices`
- `id` `UUID PK`, `company_id` `UUID NOT NULL`, `product_id` `UUID NOT NULL`
- `currency` `TEXT NOT NULL DEFAULT 'IDR'`
- `cost_price` `NUMERIC(18,2) NOT NULL DEFAULT 0`, `selling_price` `NUMERIC(18,2) NOT NULL DEFAULT 0`
- `effective_from` `DATE NOT NULL DEFAULT CURRENT_DATE`, `effective_to` `DATE`
- `is_current` `BOOLEAN NOT NULL DEFAULT true`, `updated_by` `UUID`, `created_at`, `updated_at`
- **Partial Unique Index:** `(company_id, product_id) WHERE is_current = true`

#### `price_histories` *(Immutable Append-Only)*
- `id` `UUID PK`, `company_id` `UUID NOT NULL`, `product_id` `UUID NOT NULL`
- `currency` `TEXT NOT NULL DEFAULT 'IDR'`
- `old_cost_price` `NUMERIC(18,2)`, `new_cost_price` `NUMERIC(18,2) NOT NULL`
- `old_selling_price` `NUMERIC(18,2)`, `new_selling_price` `NUMERIC(18,2) NOT NULL`
- `effective_date` `DATE NOT NULL`, `reason` `TEXT`, `changed_by` `UUID`, `created_at` `TIMESTAMPTZ`

---

### 2.3 Sales & Transaction Anchor Tables

> Seluruh tabel line item (`quotation_items`, `purchase_order_items`, `sales_order_items`, `proforma_invoice_items`, `invoice_items`, `credit_note_items`, `debit_note_items`) menggunakan struktur snapshot standar:
> `product_id`, `sku_snapshot`, `product_name_snapshot`, `description_snapshot`, `unit_snapshot`, `quantity NUMERIC(18,4)`, `unit_price NUMERIC(18,2)`, `cost_price_snapshot NUMERIC(18,2)`, `discount_type`, `discount_value NUMERIC(18,2)`, `discount_amount NUMERIC(18,2)`, `tax_rate_id`, `tax_rate_percent NUMERIC(6,4)`, `tax_amount NUMERIC(18,2)`, `line_subtotal NUMERIC(18,2)`, `line_total NUMERIC(18,2)`.

#### `quotations` & `quotation_items`
- Header: `id`, `company_id`, `quotation_number` (`UNIQUE(company_id, quotation_number)`), `revision_no`, `customer_id`, `customer_contact_id`, `sales_person_id`, `quotation_date`, `valid_until`, `payment_terms_label`, `payment_terms_days`, `currency`, `subtotal`, `discount_type`, `discount_value`, `discount_total`, `tax_base`, `tax_total`, `grand_total`, `status` (`quotation_status`), `terms_and_conditions`, `notes`, `approved_at`, `approved_by`, `rejected_reason`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.

#### `purchase_orders` & `purchase_order_items` *(Transaction Workspace Anchor)*
- Header: `id`, `company_id`, `po_number` (`UNIQUE(company_id, po_number)`), `external_po_number` (`TEXT`), `quotation_id`, `customer_id`, `customer_contact_id`, `sales_person_id`, `po_date`, `expected_delivery_date`, `shipping_address`, `billing_address`, `payment_terms_label`, `payment_terms_days`, `currency`, `subtotal`, `discount_type`, `discount_value`, `discount_total`, `tax_base`, `tax_total`, `grand_total`, `status` (`po_status`), `source_document_id` (FK -> `documents`), `notes`, `verified_at`, `verified_by`, `completed_at`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.
- Items menambah `quotation_item_id` (nullable FK -> `quotation_items`).

#### `sales_orders` & `sales_order_items`
- Header: `id`, `company_id`, `so_number` (`UNIQUE(company_id, so_number)`), `purchase_order_id` (`NOT NULL`), `customer_id`, `customer_contact_id`, `sales_person_id`, `so_date`, `expected_delivery_date`, `shipping_address`, `payment_terms_label`, `payment_terms_days`, `currency`, `subtotal`, `discount_total`, `tax_base`, `tax_total`, `grand_total`, `status` (`sales_order_status`), `confirmed_at`, `confirmed_by`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.
- Items menambah `purchase_order_item_id`.

#### `purchase_requests` & `purchase_request_items`
- Header: `id`, `company_id`, `pr_number` (`UNIQUE(company_id, pr_number)`), `purchase_order_id` (`NOT NULL`), `sales_order_id`, `requester_id`, `pr_date`, `required_date`, `supplier_name`, `supplier_contact`, `currency`, `estimated_total`, `status` (`purchase_request_status`), `approved_at`, `approved_by`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.
- Items: `purchase_order_item_id`, `sales_order_item_id`, `product_id`, `sku_snapshot`, `product_name_snapshot`, `unit_snapshot`, `quantity`, `estimated_unit_cost`, `line_total`, `notes`.

---

### 2.4 Fulfillment & Handover Tables

#### `delivery_orders` (Surat Jalan) & `delivery_order_items`
- Header: `id`, `company_id`, `sj_number` (`UNIQUE(company_id, sj_number)`), `purchase_order_id` (`NOT NULL`), `sales_order_id`, `customer_id`, `customer_contact_id`, `delivery_date`, `shipping_address`, `driver_name`, `vehicle_number`, `expedition_name`, `tracking_number`, `status` (`delivery_status`), `is_override`, `override_reason`, `override_approved_by`, `override_approved_at`, `dispatched_at`, `delivered_at`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.
- Items: `purchase_order_item_id` (`NOT NULL`), `sales_order_item_id`, `product_id`, `sku_snapshot`, `product_name_snapshot`, `unit_snapshot`, `quantity`, `unit_price_snapshot` (read-only mirror dari PO untuk kalkulasi nilai terkirim), `notes`.

#### `bast` & `bast_items`
- Header: `id`, `company_id`, `bast_number` (`UNIQUE(company_id, bast_number)`), `purchase_order_id` (`NOT NULL`), `sales_order_id`, `delivery_order_id`, `customer_id`, `bast_date`, `handover_location`, `receiver_name`, `receiver_position`, `receiver_phone`, `issuer_name`, `issuer_position`, `signature_document_id`, `attachment_document_id`, `status` (`bast_status`), `signed_at`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.
- Items: `delivery_order_item_id`, `purchase_order_item_id` (`NOT NULL`), `product_id`, `sku_snapshot`, `product_name_snapshot`, `unit_snapshot`, `quantity`, `condition_notes`.

#### `delivery_receipts`
- `id`, `company_id`, `receipt_number` (`UNIQUE(company_id, receipt_number)`), `receipt_kind` (`goods` | `document`), `purchase_order_id` (`NOT NULL`), `delivery_order_id`, `bast_id`, `invoice_id`, `customer_id`, `received_date`, `receiver_name`, `receiver_position`, `document_id`, `notes`, `status` (`draft` | `confirmed` | `cancelled`), `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `created_at`, `updated_at`.

---

### 2.5 Billing, Tax, Adjustments & Payment Tables

#### `proforma_invoices` & `proforma_invoice_items`
- Header: `id`, `company_id`, `proforma_number`, `purchase_order_id` (`NOT NULL`), `sales_order_id`, `customer_id`, `issue_date`, `due_date`, `payment_terms_label`, `currency`, `subtotal`, `discount_total`, `tax_base`, `tax_total`, `grand_total`, `status` (`proforma_status`), `converted_invoice_id`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.

#### `invoices` & `invoice_items`
- Header: `id`, `company_id`, `invoice_number` (`UNIQUE(company_id, invoice_number)`), `purchase_order_id` (`NOT NULL`), `sales_order_id`, `delivery_order_id`, `bast_id`, `proforma_invoice_id`, `reissued_from_invoice_id`, `customer_id`, `customer_contact_id`, `invoice_date`, `due_date`, `payment_terms_label`, `payment_terms_days`, `currency`, `subtotal`, `discount_type`, `discount_value`, `discount_total`, `tax_base`, `tax_total`, `grand_total`, `status` (`invoice_status`), `is_override`, `override_reason`, `override_approved_by`, `override_approved_at`, `issued_at`, `issued_by`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `updated_by`, `created_at`, `updated_at`.
- Items menambah `purchase_order_item_id`, `delivery_order_item_id`, `bast_item_id`, `proforma_invoice_item_id`.

#### `tax_invoices` (Faktur Pajak)
- `id`, `company_id`, `purchase_order_id` (`NOT NULL`), `invoice_id` (`NOT NULL`), `tax_invoice_number` (`UNIQUE(company_id, tax_invoice_number)`), `tax_invoice_date`, `dpp NUMERIC(18,2)`, `ppn NUMERIC(18,2)`, `tax_rate_percent NUMERIC(6,4)`, `document_id`, `status` (`active` | `replaced` | `cancelled`), `notes`, `uploaded_by`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_at`, `updated_at`.

#### `credit_notes` & `credit_note_items` / `debit_notes` & `debit_note_items`
- Header: `id`, `company_id`, `credit_note_number` / `debit_note_number`, `purchase_order_id` (`NOT NULL`), `invoice_id` (`NOT NULL`), `customer_id`, `issue_date`, `reason`, `currency`, `subtotal`, `tax_base`, `tax_total`, `grand_total`, `status` (`adjustment_note_status`), `applied_at`, `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `created_at`, `updated_at`.
- Items: `invoice_item_id`, `product_id`, `sku_snapshot`, `product_name_snapshot`, `unit_snapshot`, `quantity`, `unit_price`, `tax_rate_id`, `tax_rate_percent`, `tax_amount`, `line_subtotal`, `line_total`, `notes`.

#### `payments`
- `id`, `company_id`, `payment_number` (`UNIQUE(company_id, payment_number)`), `purchase_order_id` (`NOT NULL`), `invoice_id` (`NOT NULL`), `customer_id`, `payment_date`, `amount NUMERIC(18,2) CHECK (amount > 0)`, `currency`, `payment_method`, `bank_name`, `bank_account`, `reference_number`, `attachment_document_id`, `status` (`payment_status`), `notes`, `confirmed_at`, `confirmed_by`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `created_at`, `updated_at`.

#### `receipts` (Kwitansi)
- `id`, `company_id`, `receipt_number` (`UNIQUE(company_id, receipt_number)`), `payment_id` (`UNIQUE` untuk kwitansi aktif), `invoice_id` (`NOT NULL`), `purchase_order_id` (`NOT NULL`), `customer_id`, `receipt_date`, `amount NUMERIC(18,2) CHECK (amount > 0)`, `amount_in_words`, `payment_purpose`, `issuer_name`, `issuer_position`, `document_id`, `status` (`issued` | `cancelled`), `notes`, `cancelled_at`, `cancelled_by`, `cancellation_reason`, `created_by`, `created_at`, `updated_at`.

---

### 2.6 Document Center, Audit Log, OCR Staging & Views

#### `documents`
- `id`, `company_id`, `document_type` (`document_category`), `reference_type`, `reference_id`, `purchase_order_id`, `file_name`, `mime_type`, `file_size_bytes`, `storage_bucket`, `storage_path`, `checksum_sha256`, `notes`, `uploaded_by`, `uploaded_at`, `is_archived`, `archived_at`, `archived_by`.

#### `audit_logs` *(Immutable Append-Only)*
- `id`, `company_id`, `actor_id`, `actor_name_snapshot`, `actor_role_snapshot`, `entity_type`, `entity_id`, `entity_number`, `purchase_order_id`, `action`, `old_values JSONB`, `new_values JSONB`, `reason`, `metadata JSONB`, `created_at`.

#### `ocr_import_jobs` *(Phase 17)*
- `id`, `company_id`, `document_id`, `target_entity_type` (`customer_po` | `tax_invoice`), `status` (`pending` | `extracted` | `reviewed` | `confirmed` | `rejected` | `failed`), `raw_extraction JSONB`, `normalized_payload JSONB`, `confidence_scores JSONB`, `error_message`, `reviewed_by`, `reviewed_at`, `imported_entity_id`, `created_by`, `created_at`, `updated_at`.

#### Computed Analytical Views
- `v_po_item_fulfillment`: Rekap `ordered_qty`, `allocated_delivery_qty`, `delivered_qty`, `remaining_delivery_qty`, `bast_qty`, `invoiced_qty`, `available_to_invoice_delivered_qty`, `available_to_invoice_ordered_qty` per item PO.
- `v_invoice_financials`: Rekap `grand_total`, `credit_note_total`, `debit_note_total`, `net_invoice_total`, `paid_total`, `outstanding_amount`, dan `effective_status` (termasuk evaluasi `overdue`).
- `v_po_financial_summary`: Rekap `po_value`, `delivered_value`, `invoiced_value`, `credit_adjusted_value`, `debit_adjusted_value`, `paid_value`, `outstanding_value`, dan `estimated_gross_profit` per PO.
