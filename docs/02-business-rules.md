# Business Rules & Domain Logic Specification
## Integrated Sales & Transaction Management System (`Transflow`)

Dokumen ini mendefinisikan seluruh aturan bisnis wajib agar integritas data, konsistensi finansial, validasi kuantitas, dan auditability berjalan deterministik di seluruh aplikasi.

---

## 1. Single Source of Truth & Relational Inheritance Rules

1. **PO sebagai Transaction Anchor:**
   - Setiap transaksi operasional memiliki satu record `purchase_orders` (`purchase_order_id`) sebagai jangkar utama.
   - Dokumen hilir (`sales_orders`, `purchase_requests`, `delivery_orders`, `bast`, `delivery_receipts`, `proforma_invoices`, `invoices`, `credit_notes`, `debit_notes`, `payments`, `receipts`) **wajib** membawa `purchase_order_id` (atau diturunkan konsisten dari induknya dengan constraint kesamaan `company_id` & `purchase_order_id`).
2. **Pre-fill Otomatis & Larangan Ketik Ulang:**
   - `Quotation -> PO`: `customer_id`, `tax_rate`, `payment_terms`, dan `items` (beserta snapshot harga/diskon/pajak) disalin otomatis dari Quotation.
   - `PO -> Sales Order`: `customer_id`, alamat kirim/tagih, `items`, dan harga snapshot diturunkan otomatis dari PO.
   - `PO/SO -> Surat Jalan`: `customer_id`, alamat pengiriman, nomor PO, item, dan sisa quantity yang belum terkirim terisi otomatis. User **tidak dapat mengubah harga** dari halaman Surat Jalan.
   - `Surat Jalan -> BAST`: `customer_id`, `purchase_order_id`, `sales_order_id`, `delivery_order_id`, dan item beserta quantity terkirim terisi otomatis.
   - `PO/SJ/BAST -> Invoice`: `customer_id`, `purchase_order_id`, item, dan `unit_price` snapshot diambil dari transaksi asal (PO/SO). Perubahan harga di master `products` setelah PO dibuat **tidak boleh** memengaruhi Invoice atau transaksi berjalan. Mengubah `unit_price` pada Invoice dari snapshot PO asal tidak diperbolehkan tanpa otorisasi override (`invoice.override_price` oleh `Admin` / `Finance`) beserta `override_reason`, pencatatan Audit Log, dan alert `MM-PRICE-01`.
3. **Master Price History & Snapshot Rule:**
   - Master harga pada `product_prices` tidak pernah ditimpa tanpa jejak. Setiap pembaruan `cost_price` atau `selling_price` wajib menyisipkan baris immutable baru ke `price_histories` (`old_price`, `new_price`, `effective_date`, `reason`, `changed_by`).
   - Seluruh line item transaksi menyimpan snapshot: `product_id`, `sku_snapshot`, `product_name_snapshot`, `unit_snapshot`, `unit_price`, `cost_price_snapshot`, `discount_type`, `discount_value`, `discount_amount`, `tax_rate_percent`, `tax_amount`, `line_subtotal`, `line_total`.
4. **Warehouse Price & Margin Isolation Rule (Approved — DB + Service Enforced):**
   - Pengguna dengan role `warehouse` hanya berhak melihat informasi item, SKU, deskripsi, satuan, alamat kirim, dan kuantitas (`ordered_qty`, `delivered_qty`, `remaining_qty`).
   - **Database RLS Level:** Role `warehouse` diblokir oleh PostgreSQL RLS dari membaca tabel finansial & harga (`product_prices`, `price_histories`, `quotations`, `quotation_items`, `proforma_invoices`, `proforma_invoice_items`, `invoices`, `invoice_items`, `tax_invoices`, `credit_notes`, `credit_note_items`, `debit_notes`, `debit_note_items`, `payments`, `receipts`), dan untuk operasional gudang mengakses proyeksi tanpa harga (`v_warehouse_po_items`).
   - **Service, Server Action & UI Level:** Seluruh DTO, Server Actions, API routes, dan tampilan UI untuk role `warehouse` **wajib** menyembunyikan `unit_price`, `cost_price_snapshot`, `discount`, `tax_amount`, `subtotal`, `grand_total`, dan ringkasan finansial PO (`PO Value`, `Invoiced`, `Paid`, `Gross Profit`).
   - Pada pembuatan Surat Jalan oleh role apapun, harga tidak pernah ditampilkan untuk diedit (`unit_price_snapshot` diisi otomatis oleh server dari PO asal dan disembunyikan dari tampilan `warehouse`).

---

## 2. Document State Machines & Lifecycle Transitions

### 2.1 Quotation (`quotations`)
- **Statuses:** `draft`, `sent`, `negotiation`, `approved`, `rejected`, `expired`
- **Transitions:**
  - `draft -> sent | approved | rejected`
  - `sent -> negotiation | approved | rejected | expired`
  - `negotiation -> sent | approved | rejected | expired`
  - `approved` -> terminal untuk penawaran (dapat dikonversi ke Customer PO).
  - `rejected`, `expired` -> terminal (tidak dapat dikonversi langsung; dapat di-duplicate sebagai quotation baru).
- **Auto-Expire Rule:** Jika `valid_until < CURRENT_DATE` dan status masih `sent` atau `negotiation`, sistem menandai/mengevaluasi sebagai `expired`.

### 2.2 Customer PO (`purchase_orders`)
- **Statuses:** `received`, `verified`, `processing`, `partial`, `completed`, `cancelled`
- **Transitions:**
  - `received -> verified | cancelled`
  - `verified -> processing | cancelled`
  - `processing -> partial | completed | cancelled`
  - `partial -> completed | cancelled`
- **Auto-Progression Rules:**
  - Saat `Sales Order` dikonfirmasi (`confirmed`), PO otomatis bertransisi dari `verified` -> `processing`.
  - Saat terdapat Surat Jalan aktif dengan sebagian item terpenuhi (`0 < total_delivered < total_ordered`), status PO menjadi `partial`.
  - PO mencapai `completed` hanya jika seluruh item `goods` terkirim (`delivered_qty >= ordered_qty`) dan seluruh item `service` memiliki `BAST` `signed`/`completed` (`bast_qty >= ordered_qty`), seluruh invoice non-cancelled telah lunas (`outstanding = 0`), dan seluruh item telah ditagihkan (`invoiced_qty >= ordered_qty` atau ditutup manual oleh Admin dengan alasan di Audit Log).
- **Lock Rule:** Begitu PO melewati status `received` (menjadi `verified`, `processing`, `partial`, `completed`, `cancelled`), header finansial, `po_number`, `customer_id`, dan `purchase_order_items` terkunci immutable.

### 2.3 Sales Order (`sales_orders`)
- **Statuses:** `draft`, `confirmed`, `processing`, `completed`, `cancelled`
- **Transitions:**
  - `draft -> confirmed | cancelled`
  - `confirmed -> processing | cancelled`
  - `processing -> completed | cancelled`
- **Guard:** SO tidak boleh dikonfirmasi jika PO masih berstatus `received` (belum diverifikasi) atau `cancelled`.

### 2.4 Purchase Request (`purchase_requests`)
- **Statuses:** `draft`, `submitted`, `approved`, `ordered`, `received`, `cancelled`
- **Transitions:** `draft -> submitted -> approved -> ordered -> received` (atau `-> cancelled` sebelum `received`).

### 2.5 Delivery Order / Surat Jalan (`delivery_orders`)
- **Statuses:** `draft`, `prepared`, `delivered`, `partial`, `completed`, `cancelled`
- **Transitions:**
  - `draft -> prepared | delivered | cancelled`
  - `prepared -> delivered | cancelled`
  - `delivered -> completed | partial | cancelled`
- **Note:** Status `partial` pada konteks delivery tracking merujuk pada SJ yang merupakan bagian dari pengiriman parsial atau penerimaan sebagian di lokasi customer, sedangkan `completed` menandakan serah terima Surat Jalan tersebut tuntas. Untuk agregasi per-PO, PO berstatus `partial` selama sebagian item masih tersisa.

### 2.6 BAST (`bast`)
- **Statuses:** `draft`, `issued`, `signed`, `completed`, `cancelled`
- **Transitions:**
  - `draft -> issued | cancelled`
  - `issued -> signed | cancelled`
  - `signed -> completed`
- **Rule:** BAST berstatus `signed` atau `completed` wajib memiliki `receiver_name`, `handover_date`, dan bukti tanda tangan / lampiran.

### 2.7 Proforma Invoice (`proforma_invoices`)
- **Statuses:** `draft`, `issued`, `converted`, `cancelled`
- **Transitions:** `draft -> issued -> converted | cancelled`. Saat `converted`, `converted_invoice_id` wajib terisi.

### 2.8 Invoice (`invoices`)
- **Statuses:** `draft`, `issued`, `partially_paid`, `paid`, `overdue`, `cancelled`
- **Transitions:**
  - `draft -> issued | cancelled`
  - `issued -> partially_paid | paid | overdue | cancelled`
  - `overdue -> partially_paid | paid | cancelled`
  - `partially_paid -> paid | overdue | cancelled`
- **Payment & Overdue Evaluation:**
  - `Net Invoice Total = grand_total - SUM(applied credit_notes) + SUM(applied debit_notes)`
  - `Outstanding = GREATEST(0, Net Invoice Total - SUM(confirmed payments))`
  - Jika `Outstanding == 0` -> `paid`
  - Else jika `due_date < CURRENT_DATE` -> `overdue`
  - Else jika `SUM(confirmed payments) > 0` -> `partially_paid`
  - Else -> `issued`

### 2.9 Credit Note & Debit Note (`credit_notes`, `debit_notes`)
- **Statuses:** `draft`, `issued`, `applied`, `cancelled`
- **Rule:** Hanya dapat diterbitkan terhadap Invoice yang sudah `issued`, `partially_paid`, `paid`, atau `overdue` (bukan `draft` atau `cancelled`). Credit Note tidak boleh membuat `Net Invoice Total < 0`.

---

## 3. Quantity Control & Partial Delivery Rules

Untuk setiap `purchase_order_item` (`POI`):

1. **Delivery Reservation & Validation:**
   - `ordered_qty` = `POI.quantity`
   - `allocated_delivery_qty` = `SUM(DOI.quantity)` untuk semua `delivery_orders` dengan `status IN ('prepared', 'delivered', 'partial', 'completed')`.
   - `delivered_qty` = `SUM(DOI.quantity)` untuk semua `delivery_orders` dengan `status IN ('delivered', 'partial', 'completed')`.
   - `remaining_delivery_qty` = `ordered_qty - allocated_delivery_qty`.
   - **Rule D-1:** Saat membuat atau mengkonfirmasi Surat Jalan (`prepared` / `delivered`), PO harus berstatus `verified`, `processing`, atau `partial` (dan jika ada SO terkait, SO tidak boleh `cancelled` atau `draft`). Untuk setiap item:
     `DOI.quantity <= remaining_delivery_qty`
     Jika melebihi dan `is_override = false`, sistem **menolak** dengan pesan error eksplisit:
     > *"Quantity pengiriman melebihi sisa quantity PO/Sales Order yang tersedia."*
   - **Rule D-2 (Override):** Jika bisnis membutuhkan pengiriman melebihi PO (mis. bonus/tambahan resmi) dan `settings.allow_over_delivery_with_override = true`, hanya role `Admin` (atau user dengan permission `delivery.override_qty`) yang dapat mengaktifkan `is_override = true` dengan `override_reason` wajib diisi (min 5 karakter). Override otomatis dicatat ke `audit_logs` dan memicu mismatch flag (`MM-QTY-02`) pada PO Workspace.
   - **Rule D-3 (Goods vs Service):** Item bertipe `goods` wajib dikirim via Surat Jalan sebelum BAST fisik; item bertipe `service` dapat langsung dibuatkan `BAST` tanpa Surat Jalan (`delivery_order_id IS NULL`) dari `Sales Order` / `PO`.

2. **BAST Quantity Validation:**
   - Untuk BAST yang dibuat dari Surat Jalan (`delivery_order_id IS NOT NULL`):
   - `bast_allocated_qty` = `SUM(BI.quantity)` untuk semua BAST pada `delivery_order_item_id` dengan `bast.status IN ('issued', 'signed', 'completed')`.
   - **Rule B-1:** `BI.quantity <= DOI.quantity - bast_allocated_qty`. BAST dilarang memiliki quantity lebih besar dari quantity pada Surat Jalan yang direferensikan.
   - Untuk BAST jasa murni tanpa pengiriman fisik (`delivery_order_id IS NULL`), validasi mengacu ke `POI.quantity` dikurangi BAST sebelumnya untuk `purchase_order_item_id` tersebut.

3. **Invoice Quantity Validation & Override:**
   - `invoiced_qty` = `SUM(II.quantity)` untuk semua `invoices` dengan `status IN ('issued', 'partially_paid', 'paid', 'overdue')` (dan validasi juga dijalankan saat menyimpan draft agar user langsung mendapat peringatan).
   - `delivered_available_to_invoice` = `delivered_qty - invoiced_qty`.
   - `ordered_available_to_invoice` = `ordered_qty - invoiced_qty`.
   - **Rule I-1 (Default Strict Validation):** Secara default (ketika kebijakan perusahaan `require_delivery_before_invoice = true` dan `is_override = false`):
     Jika `requested_invoice_qty > delivered_available_to_invoice` (atau jika `requested_invoice_qty > ordered_available_to_invoice`), sistem memblokir penerbitan dan menampilkan error:
     > *"Quantity invoice melebihi quantity yang tersedia berdasarkan transaksi."*
   - **Rule I-2 (Invoice Before Delivery / Override):** Jika bisnis membutuhkan penagihan sebelum pengiriman (mis. DP berbasis termin/progress atau pre-delivery billing) dan `settings.allow_over_invoice_with_override = true`, user berwenang (`Admin` / `Finance` dengan permission `invoice.override_qty`) dapat mencentang **Override Validation** + mengisi `override_reason` (min 5 karakter di DB, direkomendasikan >= 10 karakter di form UI). Sistem tetap mengizinkan penyimpanan dengan flag `is_override = true`, mencatat ke `audit_logs`, dan memunculkan indikator mismatch (`MM-QTY-01`) pada Transaction Workspace sampai pengiriman menyusul.

---

## 4. Financial Calculation Rules

Seluruh perhitungan finansial wajib dievaluasi menggunakan aritmetika desimal (`NUMERIC` di DB, `decimal.js` / integer minor units / server-side canonical calculation di TypeScript — **dilarang** IEEE-754 floating point arithmetic mentah).

### Per Line Item:
$$\text{line\_subtotal} = \text{ROUND}(\text{quantity} \times \text{unit\_price},\; 2)$$

- Jika `discount_type = 'none'`: $\text{discount\_amount} = 0$
- Jika `discount_type = 'percentage'`: $\text{discount\_amount} = \text{ROUND}(\text{line\_subtotal} \times \frac{\text{discount\_value}}{100},\; 2)$
- Jika `discount_type = 'fixed_amount'`: $\text{discount\_amount} = \text{ROUND}(\text{discount\_value},\; 2)$ (validasi: $\text{discount\_amount} \le \text{line\_subtotal}$)

$$\text{tax\_base} = \text{line\_subtotal} - \text{discount\_amount}$$
$$\text{tax\_amount} = \text{ROUND}\left(\text{tax\_base} \times \frac{\text{tax\_rate\_percent}}{100},\; 2\right)$$
$$\text{line\_total} = \text{tax\_base} + \text{tax\_amount}$$

### Per Document Header:
- `subtotal = SUM(line_subtotal)`
- `line_discount_total = SUM(discount_amount)`
- `net_after_line_discounts = subtotal - line_discount_total`
- `header_discount_total` dihitung dari `net_after_line_discounts` (percentage atau fixed amount, tidak boleh melebihi `net_after_line_discounts`)
- `discount_total = line_discount_total + header_discount_total`
- `tax_base = subtotal - discount_total`
- `tax_total`:
  - Pada mode `'line_sum'` (default) tanpa header discount: `SUM(tax_amount)`
  - Pada mode `'line_sum'` dengan `header_discount_total > 0`: proporsional terhadap diskon header, `ROUND(SUM(tax_amount) * tax_base / net_after_line_discounts, 2)`
  - Pada mode `'header_net'`: `ROUND(tax_base * header_tax_rate_percent / 100, 2)`
- `grand_total = tax_base + tax_total`

### Configurable Tax:
- Tarif pajak diambil dari tabel `tax_rates` milik `company_id` (mis. `PPN 11%`, `PPN 12%`, `PPN 0%`, `Non-Taxable 0%`). Tidak ada angka tarif pajak yang di-hardcode di kode aplikasi.

---

## 5. Immutability, Cancellation & Correction Rules

1. **Document Number Freeze & Atomic Sequence Guard:** Nomor dokumen tergenerate secara atomik di PostgreSQL melalui `generate_document_number(company_id, sequence_type, doc_date)` saat dokumen dibuat (dan fungsi menolak panggilan lintas `company_id` ketika dipanggil oleh user terautentikasi). Begitu dokumen keluar dari `draft` (atau PO melewati `received`), `document_number` terkunci permanen dan tidak pernah diubah saat `Cancel` maupun `Reissue`.
2. **Final Document Immutability (DB Trigger + Service Guard):**
   - **Quotation** dengan status `approved | rejected | expired`: header dan `quotation_items` terkunci immutable.
   - **Customer PO** dengan status `!= 'received'` (`verified`, `processing`, `partial`, `completed`, `cancelled`): `po_number`, `customer_id`, total finansial, dan `purchase_order_items` terkunci immutable.
   - **Sales Order** dengan status `confirmed | processing | completed | cancelled`: header dan `sales_order_items` terkunci immutable.
   - **Surat Jalan** dengan status `delivered | partial | completed | cancelled`: `sj_number`, tanggal, dan `delivery_order_items` terkunci.
   - **BAST** dengan status `signed | completed | cancelled`: `bast_number`, penerima, tanggal serah terima, dan `bast_items` terkunci.
   - **Proforma Invoice** dengan status `issued | converted | cancelled`: header finansial dan `proforma_invoice_items` terkunci.
   - **Invoice** dengan status `!= 'draft'`: dilarang mengubah `invoice_number`, `customer_id`, `purchase_order_id`, `subtotal`, `discount_total`, `tax_base`, `tax_total`, `grand_total`, maupun mengubah/menghapus/menambah `invoice_items`.
   - **Credit Note / Debit Note** dengan status `issued | applied | cancelled`: header dan `credit_note_items` / `debit_note_items` terkunci.
   - **Payment** dengan status `confirmed | reversed | cancelled` & **Kwitansi (`receipts`)** dengan status `issued`: nominal, tanggal bayar, invoice tujuan, dan nomor dokumen terkunci.
3. **Correction Mechanisms:**
   - Salah input sebelum pembayaran/faktur pajak: lakukan `Cancel` (isi `cancellation_reason`, catat `cancelled_at` & `cancelled_by`) -> buat dokumen pengganti (`Reissue`) dengan referensi `replaces_document_id` (atau `reissued_from_id`).
   - Pengurangan nilai setelah Invoice final (retur, diskon tambahan, selisih qty): terbitkan **Credit Note (`CN`)**.
   - Penambahan nilai setelah Invoice final (biaya tambahan, koreksi naik): terbitkan **Debit Note (`DN`)**.
4. **Cancellation Guardrails:**
   - Customer PO tidak bisa di-`cancelled` jika masih memiliki Delivery Order, BAST, Invoice, atau Payment aktif (non-cancelled). User harus membatalkan/menutup dokumen hilir terlebih dahulu.
   - Invoice tidak bisa di-`cancelled` jika sudah memiliki `confirmed` Payment (kecuali payment dibalik/cancelled terlebih dahulu) atau Faktur Pajak aktif belum ditandai void/cancelled.
5. **No Hard Delete:** Trigger PostgreSQL menolak perintah `DELETE` pada seluruh tabel transaksi dan `audit_logs` / `price_histories`.

---

## 6. Mismatch Detection Rules (`⚠️ Transaction mismatch detected`)

Sistem secara otomatis mengevaluasi dan menampilkan banner/alert mismatch pada Transaction Workspace apabila terjadi kondisi berikut:

| Code | Condition | Severity | Message Pattern |
| :--- | :--- | :--- | :--- |
| `MM-VAL-01` | `Total Invoiced (Net) > PO Grand Total` | Warning / Critical | `⚠️ Transaction mismatch detected: Nilai total tagihan (RpX) melebihi nilai PO (RpY) sebesar RpZ.` |
| `MM-QTY-01` | `Invoiced Qty > Delivered Qty` (terjadi karena override billing) | Warning | `⚠️ Transaction mismatch detected: Qty ditagihkan (A) melebihi Qty terkirim (B) untuk SKU [X].` |
| `MM-QTY-02` | `Delivered Qty > Ordered Qty` (terjadi karena override delivery) | Warning | `⚠️ Transaction mismatch detected: Qty terkirim (A) melebihi Qty PO (B) untuk SKU [X].` |
| `MM-TAX-01` | `Faktur Pajak DPP != Invoice Tax Base` atau `PPN != Invoice Tax Total` (selisih > Rp1 pembulatan) | Critical | `⚠️ Transaction mismatch detected: Nilai DPP/PPN pada Faktur Pajak tidak sesuai dengan Invoice terkait.` |
| `MM-PRICE-01` | Unit price item pada Invoice berbeda dari snapshot PO (hanya mungkin via override khusus) | Warning | `⚠️ Transaction mismatch detected: Harga satuan pada dokumen hilir berbeda dari PO asal.` |

---

## 7. Document Checklist & Reminders Engine Rules

### Document Checklist per PO
Setiap PO mengevaluasi status 11 komponen:
1. `Quotation` (`✓` jika terhubung ke QT approved, `N/A` jika direct PO tanpa QT)
2. `Customer PO` (`✓` jika PO sudah `verified` / `processing` / `partial` / `completed`)
3. `Sales Order` (`✓` jika ada SO `confirmed` / `processing` / `completed`, `Pending` jika belum)
4. `Purchase Request` (`✓` jika ada PR selesai/ordered, `N/A` jika tidak ada PR)
5. `Surat Jalan` (`Completed` jika semua qty terkirim, `Partial` jika sebagian, `Pending` jika belum)
6. `BAST` (`✓` jika BAST untuk seluruh item terkirim sudah `signed`/`completed`, `Partial`, atau `Pending`)
7. `Delivery Receipt` (`✓` jika ada tanda terima, opsional/pending sesuai kebijakan)
8. `Invoice` (menampilkan total nilai ditagihkan, mis. `Rp100.000.000` / `Completed` / `Partial`)
9. `Faktur Pajak` (`✓` jika semua Invoice non-cancelled yang dikenai pajak sudah memiliki Faktur Pajak valid, `Partial`/`Missing` jika belum, `N/A` jika non-PKP/exempt)
10. `Payment` (menampilkan nominal terbayar, mis. `Rp50.000.000` / `Paid` / `Partial`)
11. `Kwitansi` (`✓` jika setiap payment confirmed memiliki Kwitansi terbit)

### Automated Reminders
- **Due Soon (H-7 & H-1):** Invoice `issued` / `partially_paid` dengan `due_date` dalam 7 hari ke depan atau besok.
- **Overdue:** Invoice dengan `due_date < TODAY` dan `outstanding > 0`.
- **Unprocessed PO:** PO `received` > 2 hari kerja belum `verified`, atau `verified` belum dibuatkan `Sales Order`.
- **Pending Delivery:** SO `confirmed` melewati `expected_delivery_date` namun masih ada `remaining_delivery_qty > 0`.
- **Missing Compliance Docs:** Surat Jalan `delivered` > 3 hari tanpa BAST; Invoice `issued` > 3 hari tanpa Faktur Pajak; Payment `confirmed` tanpa Kwitansi.
