# Product Requirement Document (PRD)
## Integrated Sales & Transaction Management System (`Transflow`)

**Version:** 1.1  
**Status:** Approved for Phased Implementation  
**Target Stack:** Next.js (App Router) + TypeScript, Tailwind CSS + shadcn/ui, PostgreSQL (Supabase), Supabase Auth, Supabase Storage, Vercel  

---

## 1. Executive Summary

`Transflow` adalah **Integrated Sales & Transaction Management System** untuk perusahaan B2B/corporate yang mengelola pengadaan dan penjualan barang maupun jasa. Aplikasi ini bukan sekadar pembuat invoice atau pencatat nota, melainkan satu **Transaction Lifecycle Hub** berbasis **Single Source of Truth** yang menghubungkan seluruh alur dokumen:

`Quotation -> Customer PO -> Sales Order -> Purchase Request (optional) -> Surat Jalan -> BAST -> Delivery Receipt -> Proforma Invoice (optional) -> Invoice -> Faktur Pajak -> Payment -> Kwitansi` (beserta `Credit Note` & `Debit Note` untuk koreksi).

User cukup membuka satu nomor transaksi (mis. `PO-2026-00125`) melalui **Transaction Workspace** untuk melihat seluruh dokumen terkait, tracking quantity tervalidasi, ringkasan finansial (`PO Value`, `Delivered`, `Invoiced`, `Paid`, `Outstanding`, `Estimated Gross Profit`), checklist kelengkapan dokumen, mismatch alerts, dan audit timeline.

### Scope Boundaries (V1)
- **In Scope:** Sales administration, corporate transaction lifecycle, quantity & partial delivery control, billing validation & override audit, upload & arsip Faktur Pajak, payment & outstanding tracking, Kwitansi & Tanda Terima, master customer & price list dengan price history + snapshot, Document Center, Global Search, Dashboard, Reports, Reminders, Audit Log, serta fondasi staging untuk Phase 17 AI/OCR Import Review.
- **Out of Scope (V1):** Full general ledger / double-entry accounting journal engine (struktur disiapkan agar mudah diintegrasikan di V2), dan penerbitan e-Faktur DJP langsung (V1 menggunakan upload & metadata arsip Faktur Pajak).

---

## 2. User Roles & Permissions

| Role | Primary Responsibilities | Allowed Domains | Restricted Actions |
| :--- | :--- | :--- | :--- |
| **Admin** | Konfigurasi perusahaan, penomoran dokumen, pajak, manajemen user & role, otorisasi override, akses penuh seluruh transaksi dan audit log | Full Access (semua modul, settings, user management, override approval) | Tidak boleh menghapus permanen audit log atau transaksi final |
| **Sales** | Mengelola customer, penawaran, input/arsip PO customer, konfirmasi SO, request PR/pengiriman, pembuatan invoice, memantau status pembayaran | Customers, Products (read), Quotations, PO, SO, PR, Delivery (create/view), Proforma, Invoices, View Payments & Document Center | Tidak dapat mengubah harga master (kecuali Admin), tidak dapat menginput/konfirmasi Payment atau mengubah Faktur Pajak |
| **Finance** | Penagihan, validasi pajak, upload Faktur Pajak, pencatatan pembayaran, penerbitan Kwitansi, Credit/Debit Note, laporan keuangan & piutang | Invoices, Proforma, Faktur Pajak, Payments, Kwitansi, Credit/Debit Notes, Reports, View PO/SJ/BAST, Override billing approval | Tidak mengubah data pengiriman gudang atau master produk tanpa otorisasi |
| **Warehouse** | Memproses Sales Order menjadi Surat Jalan, pengiriman parsial, pembuatan & pencatatan BAST & Delivery Receipt | Sales Orders (read/process items & qty), Surat Jalan, BAST, Delivery Receipts, Document Center (delivery docs), View PO (items & qty only) | **Dilarang melihat seluruh informasi harga & margin** (`unit_price`, `cost_price`, `subtotal`, `discount`, `tax`, `grand_total`) serta tidak dapat memodifikasi Invoice/Payment |

### Language & UI Terminology Standard (Approved)
- **Primary UI Language:** English (labels, navigation, buttons, validation messages, filters, tables).
- **Local Corporate Document Terms (Preserved):** `Surat Jalan`, `BAST`, `Faktur Pajak`, `Kwitansi`, `Tanda Terima`, `NPWP`, `NIB`, `DPP`, `PPN`, `PKP` / `Non-PKP`.
- **Example UI phrasing:** *"Create Surat Jalan"*, *"Upload Faktur Pajak"*, *"Issue Kwitansi"*, *"Invoice quantity exceeds available transaction quantity"*.

---

## 3. Core Principles

1. **Accuracy > Data Integrity > Business Logic > Usability > Visual Design.**
2. **Single Source of Truth:** Data turunan (customer, alamat, nomor PO, item, snapshot harga, pajak) otomatis diturunkan dari dokumen hulu via `Foreign Key`, bukan input ulang manual.
3. **Immutability Dokumen Final:** Dokumen yang sudah diterbitkan/final tidak bisa diedit sembarangan; koreksi wajib melalui mekanisme resmi (`Cancel + Reissue`, `Credit Note`, `Debit Note`).
4. **No Silent Errors / Explicit Conflict Detection:** Over-delivery, over-invoicing, atau selisih nilai antara PO dan Invoice wajib memunculkan peringatan eksplisit (`⚠️ Transaction mismatch detected`) dan memerlukan otorisasi override yang tercatat di Audit Log.
5. **Exact Financial Precision:** Seluruh nilai uang dan kuantitas disimpan dengan tipe `NUMERIC/DECIMAL`, bukan floating point.
6. **Multi-Company Ready & Soft Delete:** Setiap entitas bisnis terikat `company_id`; tidak ada hard delete pada dokumen transaksi maupun audit log.

---

## 4. Functional Requirements

### FR-1: Master Data & Price Governance
- **Customers & Contacts:** Data perusahaan (`company_name`, `company_type`, `npwp`, `nib`, `address`, `email`, `phone`, `website`, `payment_terms`, `tax_status`, `notes`), multi-PIC (`customer_contacts`), dokumen pendukung customer, arsip/soft-archive, dan ringkasan histori transaksi (`Total Sales`, `Total PO`, `Total Invoice`, `Outstanding`).
- **Products, Categories & Price History:** Master produk (`SKU`, `name`, `category`, `brand`, `description`, `unit`, `cost_price`, `selling_price`, `tax_category`, `is_active`). Perubahan harga selalu menghasilkan baris baru di `price_histories` secara immutable tanpa mengubah harga pada transaksi lama.
- **Price & Cost Snapshot:** Setiap baris item pada Quotation, PO, SO, Proforma, Invoice, Credit/Debit Note menyimpan snapshot `product_id`, `sku`, `product_name`, `unit`, `unit_price`, `cost_price_snapshot`, `discount`, `tax_rate`, `subtotal`, `total`.

### FR-2: Pre-Sales & Order Commitment
- **Quotation (`QT`):** Penawaran dengan line items, diskon, pajak configurable, syarat pembayaran, masa berlaku (`valid_until`), dan status lifecycle (`Draft -> Sent -> Negotiation -> Approved / Rejected / Expired`).
- **Customer PO (`PO`):** Dokumen jangkar transaksi. Bisa dibuat dari Quotation yang disetujui atau diinput manual dengan lampiran PDF/file PO dari customer. Menyimpan `po_number` internal/utama dan opsional `external_po_number` (nomor PO fisik dari customer) agar keduanya terlacak.
- **Sales Order (`SO`):** Konfirmasi internal atas Customer PO sebagai dasar operasional gudang dan pengadaan.
- **Purchase Request (`PR`):** Opsional, dibuat dari PO/SO jika perusahaan perlu membeli barang/jasa ke supplier terlebih dahulu.

### FR-3: Fulfillment & Handover
- **Surat Jalan (`SJ`):** Dibuat dari PO/SO. Mendukung **partial delivery** multi-tahap dengan kontrol ketat `ordered_qty - delivered_or_allocated_qty`. Mencegah pengiriman melebihi sisa quantity tanpa otorisasi override.
- **BAST (`BAST`):** Dibuat berdasarkan Surat Jalan (atau SO untuk jasa murni), mendukung penerima, jabatan, tanggal serah terima, tanda tangan digital/upload, dan lampiran. Quantity BAST tidak boleh melebihi quantity yang dikirim pada Surat Jalan terkait.
- **Delivery Receipt / Tanda Terima (`DR`):** Bukti serah terima barang atau penyerahan berkas fisik (mis. hardcopy invoice & faktur pajak).

### FR-4: Billing, Tax, Adjustments & Collections
- **Proforma Invoice (`PI`):** Tagihan sementara sebelum Invoice final diterbitkan; dapat dikonversi menjadi Invoice final.
- **Invoice (`INV`):** Terhubung ke `purchase_order_id` (dan opsional `sales_order_id`, `delivery_order_id`, `bast_id`, `proforma_invoice_id`). Mendukung term pembayaran & `due_date`. Validasi kuantitas terhadap qty terkirim/transaksi; mendukung override terotorisasi yang tercatat di audit log.
- **Faktur Pajak:** Upload file PDF/gambar faktur pajak + metadata (`tax_invoice_number`, `tax_invoice_date`, `dpp`, `ppn`, `notes`) terhubung ke `invoice_id`. Validasi mismatch jika DPP/PPN Faktur Pajak berbeda dari Invoice.
- **Credit Note (`CN`) & Debit Note (`DN`):** Koreksi pengurangan atau penambahan nilai atas Invoice final tanpa merusak immutability Invoice asal.
- **Payment (`PAY`) & Kwitansi (`KW`):** Mendukung Full Payment dan Partial Payment terhubung ke Invoice. Otomatis menghitung `Outstanding = Net Invoice Total - Total Confirmed Payments`, memperbarui status menjadi `Partially Paid`, `Paid`, atau `Overdue`, serta memungkinkan penerbitan Kwitansi bernomor otomatis.

### FR-5: Transaction Workspace, Document Center & Global Search
- **Transaction Workspace (`/transactions/[poId]`):** Satu halaman terpusat per PO menampilkan identitas customer, nilai transaksi, visual flow checklist dokumen, ringkasan finansial (`PO Value`, `Delivered`, `Invoiced`, `Paid`, `Outstanding`, `Margin`), daftar & pratinjau semua dokumen terkait, mismatch alerts, dan chronological transaction timeline.
- **Document Center (`/documents`):** Repositori terpusat seluruh file lampiran dengan filter tipe dokumen, PO, customer, tanggal upload, uploader, dan preview/download aman via signed URL.
- **Global Search:** Pencarian instan lintas `PO Number`, `External PO Number`, `Quotation`, `SO`, `PR`, `SJ`, `BAST`, `Invoice`, `Faktur Pajak`, `Customer Name`, `Product/SKU`, `PIC`, dan `Payment Reference`.

### FR-6: Dashboard, Reports, Reminders & Audit
- **Dashboard:** KPI real-time (`Total Sales`, `Outstanding`, `Overdue`, `PO Active`, `Quotation Active`, `Invoice This Month`, `Gross Profit`), `Recent Transactions`, `Upcoming Due & Overdue Invoices`, dan `Action Reminders`.
- **Reports:** Sales Report (per tanggal, customer, produk, sales person), Outstanding/Aging Report, Product Margin Report, Customer Summary Report (mendukung export CSV/XLSX).
- **Audit Log:** Pencatatan immutable atas perubahan status, override, koreksi, pembatalan, dan perubahan harga.
- **Phase 17 AI/OCR Staging:** Upload PO Customer PDF -> ekstraksi terstruktur -> layar **Review Before Import** -> konfirmasi user sebelum masuk ke tabel PO.

---

## 5. Non-Functional Requirements

- **Security & Isolation:** Supabase Auth + JWT session + Row Level Security (RLS) berbasis `company_id` dan role; bucket storage private dengan signed URL berbatas waktu.
- **Concurrency & Data Integrity:** Penomoran dokumen atomik di PostgreSQL; validasi stok pengiriman & qty invoice dijalankan di dalam database transaction / RPC agar bebas race condition.
- **UX & Responsiveness:** Desain modern terinspirasi Linear, Stripe Dashboard, dan HubSpot—sidebar navigation, command/top search (`Cmd/Ctrl + K`), status badges konsisten, slide-over drawers untuk quick preview, responsive desktop & tablet/mobile.
- **Maintainability:** Monolith modular Next.js (tanpa microservices di V1), domain services terisolasi di `src/services/` dan teruji dengan automated unit + integration tests.
