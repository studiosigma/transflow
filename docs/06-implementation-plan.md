# Phased Implementation Plan (Phases 1–17)
## Integrated Sales & Transaction Management System (`Transflow`)

Setiap phase dirancang sebagai unit kerja yang **dapat dijalankan, diverifikasi, dan diuji secara otomatis/manual** sebelum melangkah ke phase berikutnya. Tidak ada phase yang hanya membuat UI tanpa database relation, validasi, permission, dan audit trail.

---

### Phase 1 — Project Setup & Foundation
- **Deliverables:**
  - Inisialisasi proyek Next.js (App Router, TypeScript, Tailwind CSS, shadcn/ui), Vitest test runner, `decimal.js`, `zod`, `@supabase/supabase-js`, `@supabase/ssr`.
  - Setup `src/lib/decimal/` (canonical financial calculation & Rupiah/currency formatting + terbilang) beserta unit test.
  - Setup `supabase/migrations/` dan environment template `.env.example`, serta helper `src/lib/supabase/`.
- **Verification Gate:** `npm run build`, `npm run lint`, dan unit test kalkulasi finansial lulus 100%.

### Phase 2 — Authentication, Company, Settings & RBAC
- **Deliverables:**
  - Login/logout via Supabase Auth + middleware session protection.
  - Halaman/modul `Settings`: profil `companies`, manajemen `users` & role (`admin`, `sales`, `finance`, `warehouse`), konfigurasi `tax_rates` (PPN configurable), konfigurasi `document_sequences` (`QT`, `PO`, `SO`, `PR`, `SJ`, `BAST`, `DR`, `PI`, `INV`, `PAY`, `KW`, `CN`, `DN`), dan kebijakan override/reminder.
  - `src/lib/auth/` RBAC guard + `src/services/numbering.service.ts` + `src/services/audit.service.ts`.
- **Verification Gate:** User dengan role berbeda hanya dapat mengakses aksi sesuai izin; numbering atomik menghasilkan nomor unik berurutan tanpa duplikat; uji RBAC lulus.

### Phase 3 — Customer Database & PIC Management
- **Deliverables:**
  - CRUD `customers` + multi-PIC `customer_contacts` + dokumen legal/NPWP customer + soft archive (`archived_at`).
  - Customer Detail page menampilkan ringkasan transaksi (`Total Sales`, `Total PO`, `Total Invoice`, `Outstanding`) dan histori transaksi.
- **Verification Gate:** Validasi NPWP/email/payment terms, soft archive berfungsi, permission Sales/Admin teruji.

### Phase 4 — Product Catalog, Price List & Immutable Price History
- **Deliverables:**
  - CRUD `product_categories`, `products`, dan `product_prices`.
  - Mekanisme update harga yang **wajib** menulis ke `price_histories` secara atomik dengan `effective_date` & `reason`.
  - Halaman Product Detail menampilkan timeline riwayat harga (`01 Jan -> 01 Mar -> ...`).
- **Verification Gate:** Automated test membuktikan update master harga menambah `price_histories` dan **tidak mengubah** unit price maupun cost snapshot pada transaksi yang sudah ada.

### Phase 5 — Quotation / Penawaran
- **Deliverables:**
  - CRUD `quotations` + `quotation_items` dengan snapshot produk, harga, cost, diskon, pajak configurable, `valid_until`, dan state transitions (`draft -> sent -> negotiation -> approved / rejected / expired`).
  - Printable/PDF preview Quotation.
- **Verification Gate:** Perhitungan DPP/PPN/Grand Total presisi; dokumen final tidak bisa diubah langsung; audit log tercatat.

### Phase 6 — Customer PO (Transaction Anchor)
- **Deliverables:**
  - Create PO baik dari **Convert Quotation** (auto-fill seluruh item & snapshot) maupun **Manual PO + Upload PDF PO Customer**.
  - Support `po_number` + `external_po_number`, status lifecycle (`received -> verified -> processing -> partial -> completed -> cancelled`), dan validasi pembatalan.
- **Verification Gate:** Relasi `quotation_id` dan `purchase_order_items.quotation_item_id` tersimpan; PDF PO tersimpan di Supabase Storage dan terdaftar di `documents`.

### Phase 7 — Sales Order & Purchase Request
- **Deliverables:**
  - Create `sales_orders` dari verified PO (auto-fill customer, alamat, item, harga snapshot) + konfirmasi SO yang menggerakkan status PO ke `processing`.
  - Modul `purchase_requests` opsional dari PO/SO untuk pengadaan barang ke supplier.
- **Verification Gate:** SO tidak dapat dibuat/dikonfirmasi jika PO berstatus `cancelled`; PR terhubung ke `purchase_order_id` & `sales_order_id`.

### Phase 8 — Delivery Order / Surat Jalan & Partial Delivery Control
- **Deliverables:**
  - Create `delivery_orders` dari PO/SO dengan auto-fill customer, alamat, nomor PO, dan sisa quantity tersedia. Harga terkunci (read-only).
  - Partial delivery tracking per SKU (`ordered`, `delivered`, `remaining`) dan status PO otomatis (`partial` / `completed`).
  - Enforcement: tolak pengiriman melebihi sisa qty kecuali override terotorisasi dengan alasan + audit log.
- **Verification Gate:** Automated tests wajib lulus skenario `PO 10 -> Delivery 4 (rem 6) -> Delivery 6 (rem 0) -> Tolak Delivery 11`.

### Phase 9 — BAST & Delivery Receipt / Tanda Terima
- **Deliverables:**
  - Create `bast` langsung dari Surat Jalan (atau SO untuk jasa) dengan auto-fill item & quantity terkirim; input penerima, jabatan, tanggal, tanda tangan/lampiran.
  - Guard quantity: BAST tidak boleh melebihi quantity pada Surat Jalan sumber.
  - Create `delivery_receipts` untuk tanda terima barang atau serah terima berkas dokumen.
- **Verification Gate:** Validasi qty BAST <= qty SJ lulus uji; BAST final (`signed`/`completed`) terkunci immutable.

### Phase 10 — Proforma Invoice, Invoice, Credit Note & Debit Note
- **Deliverables:**
  - `proforma_invoices` dan konversi ke `invoices`.
  - Create `invoices` dari transaksi (PO/SJ/BAST) dengan snapshot harga dari transaksi asal dan **Invoice Quantity Validation**: menolak `invoice_qty > available_qty` dengan pesan `"Quantity invoice melebihi quantity yang tersedia berdasarkan transaksi"`, disertai opsi **Authorized Override** ber-audit log.
  - Immutability Invoice `issued` + alur koreksi resmi: `Cancel + Reissue`, `Credit Note (CN)`, dan `Debit Note (DN)`.
  - Deteksi `⚠️ Transaction mismatch detected` jika total tagihan berbeda dari PO.
- **Verification Gate:** Automated tests untuk over-invoicing block, override logging, immutability invoice issued, dan perhitungan net collectible setelah Credit/Debit Note.

### Phase 11 — Faktur Pajak (Upload & Link)
- **Deliverables:**
  - Upload file Faktur Pajak (`PDF`/gambar) terhubung ke `invoice_id`, menyimpan `tax_invoice_number`, `tax_invoice_date`, `dpp`, `ppn`, dan file di Storage.
  - Validasi mismatch DPP/PPN antara Faktur Pajak vs Invoice terkait.
- **Verification Gate:** Faktur Pajak terhubung ke Invoice & Document Center; selisih DPP/PPN memicu warning mismatch.

### Phase 12 — Payment & Kwitansi
- **Deliverables:**
  - Pencatatan `payments` (Full & Partial Payment) terhubung ke `invoice_id`.
  - Kalkulasi otomatis `Outstanding = Net Invoice Total - Total Confirmed Payments`, update status Invoice (`partially_paid` / `paid` / `overdue`), serta pencegahan overpayment.
  - Penerbitan `receipts` (Kwitansi `KW-...`) otomatis/satu-klik dari payment confirmed dengan nominal terbilang & PDF preview.
- **Verification Gate:** Automated test `Invoice 100jt -> Pay 50jt (Outstanding 50jt, Partially Paid) -> Pay 50jt (Outstanding 0, Paid)`.

### Phase 13 — Document Center & Global Search
- **Deliverables:**
  - Halaman `Document Center` (`/documents`) dengan filter tipe dokumen, nomor PO, customer, tanggal, uploader, dan secure drawer preview (signed URL).
  - Global Search bar (`Cmd/Ctrl + K`) lintas PO, External PO, QT, SO, PR, SJ, BAST, Invoice, Faktur Pajak, Customer, Produk/SKU, PIC, dan Payment Reference yang menampilkan pohon ringkas dokumen terkait.
- **Verification Gate:** Pencarian nomor PO atau nomor dokumen mana pun langsung menemukan transaksi terkait dengan latensi cepat.

### Phase 14 — Transaction Workspace (Unified Lifecycle View)
- **Deliverables:**
  - Halaman utama `/transactions/[poId]` menampilkan: identitas Customer, Transaction Value, visual Document Flow (`Quotation -> PO -> SO -> PR -> Delivery -> BAST -> Invoice -> Faktur Pajak -> Payment -> Kwitansi`), Financial Summary (`PO Value`, `Delivered`, `Invoiced`, `Paid`, `Outstanding`, `Margin`), Document Checklist (`[x]` / `[ ]`), Mismatch Banner (`⚠️`), daftar dokumen terhubung dengan quick actions (Create SJ / Create BAST / Create Invoice / Record Payment), dan Chronological Transaction Timeline.
- **Verification Gate:** Seluruh angka ringkasan finansial dan checklist sinkron 100% dengan dokumen aktual di database.

### Phase 15 — Dashboard, Reminders & Reports
- **Deliverables:**
  - Dashboard eksekutif (`Total Sales`, `Outstanding`, `Overdue`, `PO Active`, `Quotation Active`, `Invoice This Month`, `Gross Profit`, `Recent Transactions`, `Upcoming Due Invoices`, `Action Reminders`).
  - 4 Laporan lengkap + Export CSV/XLSX: `Sales Report`, `Outstanding Report`, `Product Report` (profit & margin berbasis `cost_price_snapshot`), dan `Customer Report`.
- **Verification Gate:** Angka Dashboard dan Reports konsisten dengan data transaksi dan akurat untuk periode filter.

### Phase 16 — Audit Log & Hardening
- **Deliverables:**
  - Halaman `Audit Logs` dengan filter aktor, entity, PO, action, rentang waktu, dan diff view (`old_values` vs `new_values` + `reason`).
  - Pengujian integrasi menyeluruh: soft-delete/cancellation cascade guards, RBAC penetration checks, concurrent document numbering test, dan immutability trigger verification.
- **Verification Gate:** Seluruh test suite (unit + integration) lulus tanpa error; zero hard-delete pada dokumen transaksi & audit log.

### Phase 17 — AI / OCR Document Processing (Customer PO Import)
- **Deliverables:**
  - Upload `PO Customer.pdf` -> background/async extraction job ke `ocr_import_jobs` -> parsing PO Number, Customer match, Date, Items, Quantity, Price, Tax, Total.
  - Layar **Review Before Import** dengan highlight confidence & matching produk/customer; tidak ada data masuk ke tabel `purchase_orders` sebelum user menekan **[Confirm Import]**.
- **Verification Gate:** Upload PDF contoh menghasilkan draft preview yang dapat diedit dan baru membuat record `purchase_orders` + `audit_logs` setelah konfirmasi eksplisit user.
