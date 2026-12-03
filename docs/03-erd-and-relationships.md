# Entity Relationship Diagram (ERD) & Table Relationships
## Integrated Sales & Transaction Management System (`Transflow`)

---

## 1. Visual Entity Relationship Diagram (Mermaid)

```mermaid
erDiagram
    companies ||--o{ users : "employs"
    companies ||--o{ settings : "configures"
    companies ||--o{ document_sequences : "sequences"
    companies ||--o{ tax_rates : "defines"
    companies ||--o{ customers : "owns"
    companies ||--o{ product_categories : "organizes"
    companies ||--o{ products : "catalogs"
    companies ||--o{ documents : "stores metadata"
    companies ||--o{ audit_logs : "records"

    customers ||--o{ customer_contacts : "has PICs"
    customers ||--o{ quotations : "receives"
    customers ||--o{ purchase_orders : "issues"
    customers ||--o{ sales_orders : "orders"
    customers ||--o{ delivery_orders : "receives goods"
    customers ||--o{ bast : "signs handover"
    customers ||--o{ invoices : "billed to"
    customers ||--o{ payments : "pays"

    product_categories ||--o{ products : "categorizes"
    products ||--o{ product_prices : "current price"
    products ||--o{ price_histories : "immutable price log"

    quotations ||--|{ quotation_items : "contains"
    quotations ||--o{ purchase_orders : "converts to"

    purchase_orders ||--|{ purchase_order_items : "contains"
    purchase_orders ||--o{ sales_orders : "confirmed by"
    purchase_orders ||--o{ purchase_requests : "triggers"
    purchase_orders ||--o{ delivery_orders : "fulfilled by"
    purchase_orders ||--o{ bast : "handed over via"
    purchase_orders ||--o{ delivery_receipts : "acknowledged by"
    purchase_orders ||--o{ proforma_invoices : "proforma billed"
    purchase_orders ||--o{ invoices : "billed via"
    purchase_orders ||--o{ credit_notes : "adjusted down"
    purchase_orders ||--o{ debit_notes : "adjusted up"
    purchase_orders ||--o{ documents : "anchors files"

    sales_orders ||--|{ sales_order_items : "contains"
    sales_orders ||--o{ purchase_requests : "requests procurement"
    sales_orders ||--o{ delivery_orders : "dispatched via"

    purchase_requests ||--|{ purchase_request_items : "contains"

    delivery_orders ||--|{ delivery_order_items : "contains"
    delivery_orders ||--o{ bast : "referenced by"
    delivery_orders ||--o{ delivery_receipts : "receipt for"

    bast ||--|{ bast_items : "contains"

    proforma_invoices ||--|{ proforma_invoice_items : "contains"
    proforma_invoices ||--o| invoices : "converted into"

    invoices ||--|{ invoice_items : "contains"
    invoices ||--o{ tax_invoices : "taxed via Faktur Pajak"
    invoices ||--o{ payments : "settled by"
    invoices ||--o{ credit_notes : "reduced by"
    invoices ||--o{ debit_notes : "increased by"

    credit_notes ||--|{ credit_note_items : "contains"
    debit_notes ||--|{ debit_note_items : "contains"

    payments ||--o| receipts : "evidenced by Kwitansi"
```

---

## 2. Core Relationship Rules (Foreign Keys & Multi-Company Integrity)

Sesuai prinsip database pada Section 32 & 35:
1. **ID-Based Foreign Keys:** Setiap relasi antar dokumen menggunakan kolom UUID Foreign Key (mis. `purchase_order_id`, `sales_order_id`, `delivery_order_id`, `invoice_id`), **bukan** sekadar string nomor dokumen. Nomor dokumen tetap disimpan/di-display untuk pencarian dan audit tampilan.
2. **Composite Tenant Foreign Keys:** Tabel-tabel utama mengekspos constraint `UNIQUE (id, company_id)`. Tabel hilir mereferensikan parent dengan `FOREIGN KEY (parent_id, company_id) REFERENCES parent(id, company_id)`. Ini memastikan secara fisik di level PostgreSQL bahwa transaksi milik Company A **tidak pernah bisa** tertaut ke customer, produk, atau dokumen milik Company B.
3. **Line-Item Lineage:** Selain relasi di header, line items memiliki FK ke line item sumbernya agar quantity tracking presisi per SKU/baris:
   - `purchase_order_items.quotation_item_id -> quotation_items.id`
   - `sales_order_items.purchase_order_item_id -> purchase_order_items.id`
   - `purchase_request_items.purchase_order_item_id -> purchase_order_items.id` (dan `sales_order_item_id`)
   - `delivery_order_items.purchase_order_item_id -> purchase_order_items.id` (dan `sales_order_item_id`)
   - `bast_items.delivery_order_item_id -> delivery_order_items.id` (dan `purchase_order_item_id`)
   - `proforma_invoice_items.purchase_order_item_id -> purchase_order_items.id`
   - `invoice_items.purchase_order_item_id -> purchase_order_items.id` (serta opsional `delivery_order_item_id`, `bast_item_id`, `proforma_invoice_item_id`)
   - `credit_note_items.invoice_item_id -> invoice_items.id`
   - `debit_note_items.invoice_item_id -> invoice_items.id`

---

## 3. Penjelasan Lengkap Relationship Antar Tabel

### A. Tenant, Auth & Configuration Layer
- **`companies` (1) -> (N) `users`:** Setiap user aplikasi terikat ke satu perusahaan aktif (`company_id`) dengan role (`admin`, `sales`, `finance`, `warehouse`). Kolom `users.id` terhubung 1-to-1 ke `auth.users(id)` milik Supabase Auth.
- **`role_permissions`:** Tabel konfigurasi izin granular per role (dapat diperluas tanpa migrasi besar jika menambah role baru).
- **`companies` (1) -> (1) `settings`:** Menyimpan konfigurasi kebijakan perusahaan (default tax rate, kebijakan invoice-before-delivery, batas hari pengingat jatuh tempo, mode kalkulasi pajak, mata uang default).
- **`companies` (1) -> (N) `document_sequences`:** Menyimpan format dan counter penomoran otomatis per `(company_id, sequence_type, fiscal_year)` agar nomor seperti `PO-2026-00001` tergenerate secara atomik dan dapat dikustomisasi per perusahaan.
- **`companies` (1) -> (N) `tax_rates`:** Menyimpan daftar tarif pajak yang dapat dikonfigurasi (PPN 11%, PPN 12%, PPN 0%, Non-PPN) sehingga tidak ada tarif hardcoded.

### B. Master Data Layer (Customer & Catalog)
- **`customers` (1) -> (N) `customer_contacts`:** Satu perusahaan customer dapat memiliki beberapa PIC (`customer_contacts`) dengan penanda `is_primary`.
- **`product_categories` (1) -> (N) `products`:** Pengelompokan produk (mendukung hierarki kategori via `parent_id`).
- **`products` (1) -> (N) `product_prices`:** Menyimpan harga beli (`cost_price`) dan harga jual (`selling_price`) aktif/terjadwal.
- **`products` (1) -> (N) `price_histories`:** Catatan append-only immutable setiap perubahan harga produk. Saat harga berubah, record `product_prices` diperbarui/ditutup dan entri baru masuk ke `price_histories`.

### C. Pre-Sales & Transaction Anchor Layer
- **`customers` (1) -> (N) `quotations` -> (N) `quotation_items`:** Penawaran awal ke customer. Item mengambil referensi `products.id` dan menyimpan **snapshot harga, cost, diskon, pajak**.
- **`quotations` (1) -> (0..N) `purchase_orders`:** Satu Quotation yang disetujui dapat dikonversi menjadi satu atau lebih Customer PO (atau PO dibuat langsung tanpa Quotation jika customer langsung kirim PO).
- **`purchase_orders` (1) -> (N) `purchase_order_items`:** **Jangkar utama seluruh siklus transaksi (`Transaction Workspace`).** Seluruh dokumen operasional dan keuangan membawa `purchase_order_id` agar penelusuran end-to-end dapat dilakukan dalam satu query/halaman. `purchase_orders` juga dapat mereferensikan `source_document_id` pada `documents` untuk PDF PO asli dari customer.
- **`purchase_orders` (1) -> (0..N) `sales_orders` -> (N) `sales_order_items`:** Konfirmasi internal bahwa PO siap dijalankan. Mendukung 1 PO = 1 SO (umum) maupun split SO jika perlu.
- **`purchase_orders` / `sales_orders` (1) -> (0..N) `purchase_requests` -> (N) `purchase_request_items`:** Dibuat apabila pemenuhan PO memerlukan pengadaan ke supplier.

### D. Fulfillment & Handover Layer
- **`purchase_orders` / `sales_orders` (1) -> (0..N) `delivery_orders` -> (N) `delivery_order_items`:** Surat Jalan mendukung pengiriman parsial bertahap (Delivery 1, Delivery 2, dst.). Setiap `delivery_order_items` mengunci `purchase_order_item_id` agar total quantity pengiriman terkontrol terhadap PO.
- **`delivery_orders` (1) -> (0..N) `bast` -> (N) `bast_items`:** Berita Acara Serah Terima barang/jasa yang menarik data dari Surat Jalan (`delivery_order_id`). Untuk jasa murni tanpa Surat Jalan, BAST tetap terhubung ke `purchase_order_id` dan `sales_order_id`.
- **`purchase_orders` / `delivery_orders` / `invoices` (1) -> (0..N) `delivery_receipts`:** Tanda terima barang atau tanda terima penyerahan berkas fisik (Invoice + Faktur Pajak) yang ditandatangani penerima di pihak customer.

### E. Billing, Tax, Payment & Adjustments Layer
- **`purchase_orders` (1) -> (0..N) `proforma_invoices` -> (N) `proforma_invoice_items`:** Dokumen tagihan awal sebelum invoice final. Jika dikonversi, mencatat `converted_invoice_id`.
- **`purchase_orders` (1) -> (0..N) `invoices` -> (N) `invoice_items`:** Tagihan resmi terhubung ke `purchase_order_id` dan opsional ke `sales_order_id`, `delivery_order_id`, `bast_id`, serta `proforma_invoice_id`. Item dapat mengaitkan ke `purchase_order_item_id` dan `delivery_order_item_id` untuk validasi qty terkirim vs qty tertagih.
- **`invoices` (1) -> (0..N) `tax_invoices`:** Arsip Faktur Pajak (`010.xxx...`) yang terhubung ke Invoice. Menyimpan DPP, PPN, nomor faktur pajak, tanggal, dan `document_id` (file PDF di Supabase Storage).
- **`invoices` (1) -> (0..N) `credit_notes` -> (N) `credit_note_items`:** Koreksi pengurangan nilai Invoice tanpa memodifikasi Invoice yang sudah issued.
- **`invoices` (1) -> (0..N) `debit_notes` -> (N) `debit_note_items`:** Koreksi penambahan nilai Invoice tanpa memodifikasi Invoice yang sudah issued.
- **`invoices` (1) -> (0..N) `payments`:** Mendukung multi-payment / partial payment. Setiap `confirmed` payment mengurangi `outstanding` pada Invoice terkait.
- **`payments` (1) -> (0..1) `receipts`:** Kwitansi resmi (`KW-YYYY-NNNNN`) sebagai bukti sah pembayaran yang terhubung ke `payment_id`, `invoice_id`, dan `purchase_order_id`.

### F. Document Center, Audit & OCR Staging Layer
- **`documents`:** Tabel metadata terpusat untuk semua file di Object Storage (`storage_path`, `storage_bucket`, `document_type`, `reference_type`, `reference_id`, `purchase_order_id`, `uploaded_by`). File binary tidak pernah masuk ke PostgreSQL.
- **`audit_logs`:** Catatan immutable seluruh aksi bisnis penting (create, status change, override qty/billing, cancel, reissue, price update) yang ditautkan ke `entity_type`, `entity_id`, dan `purchase_order_id` untuk membangun **Transaction Timeline**.
- **`ocr_import_jobs`:** Tabel staging untuk Phase 17 (AI/OCR upload PO PDF) sebelum user melakukan konfirmasi manual di layar *Review Before Import*.
