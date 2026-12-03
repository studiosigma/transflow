# Folder Architecture
## Integrated Sales & Transaction Management System (`Transflow`)

Arsitektur memakai **Next.js App Router + TypeScript** sebagai modular monolith yang rapi dan mudah dipelihara tanpa kompleksitas microservices. Seluruh business rule, validasi quantity, kalkulasi desimal, dan otorisasi dipusatkan di `src/lib/` dan `src/services/` agar tidak ada duplikasi logika antar route atau komponen UI.

```text
Transflow/
├── docs/                                  # PRD, Business Rules, ERD, Schema, Plan
├── supabase/
│   ├── config.toml                        # Supabase local/project configuration
│   ├── migrations/                        # Ordered PostgreSQL DDL, functions, triggers, RLS
│   │   ├── 20261128000001_extensions_and_enums.sql
│   │   ├── 20261128000002_core_company_auth_settings.sql
│   │   ├── 20261128000003_master_data_customers_products.sql
│   │   ├── 20261128000004_quotations_po_so_pr.sql
│   │   ├── 20261128000005_delivery_bast_receipts.sql
│   │   ├── 20261128000006_invoicing_tax_payments_adjustments.sql
│   │   ├── 20261128000007_documents_audit_ocr_and_views.sql
│   │   ├── 20261128000008_functions_triggers_and_rls.sql
│   │   └── 20261129000009_business_rules_hardening.sql
│   └── seed.sql                           # Optional seed data (company, tax rates, sequences, demo data)
├── src/
│   ├── app/
│   │   ├── (auth)/                        # Public auth routes (login, forgot-password)
│   │   ├── (app)/                         # Authenticated workspace layout (Sidebar + Top Search + Reminders)
│   │   │   ├── dashboard/                 # KPI overview, recent transactions, upcoming due invoices
│   │   │   ├── transactions/
│   │   │   │   ├── page.tsx               # All POs / Transaction directory
│   │   │   │   └── [poId]/page.tsx        # ★ TRANSACTION WORKSPACE (Single Source of Truth hub)
│   │   │   ├── customers/                 # Customer list, detail + transaction history + PICs
│   │   │   ├── products/                  # Product catalog, price list & immutable price history
│   │   │   ├── quotations/                # Quotations CRUD + workflow + Convert to PO
│   │   │   ├── purchase-orders/           # Customer POs CRUD + PDF upload + OCR staging (Ph 17)
│   │   │   ├── sales-orders/              # Sales Orders + Purchase Requests
│   │   │   ├── deliveries/                # Surat Jalan (partial delivery control), BAST, Delivery Receipts
│   │   │   ├── invoices/                  # Invoices, Proforma, Faktur Pajak, Credit/Debit Notes
│   │   │   ├── payments/                  # Payments (partial/full) + Kwitansi
│   │   │   ├── documents/                 # Document Center (unified file explorer & preview)
│   │   │   ├── reports/                   # Sales, Outstanding/Aging, Product Margin, Customer Reports
│   │   │   ├── audit-logs/                # Immutable audit trail viewer
│   │   │   └── settings/                  # Company profile, users/roles, document numbering, tax rates
│   │   ├── api/                           # Route Handlers (auth callbacks, PDF/print, signed URLs, OCR webhook/upload, export)
│   │   ├── layout.tsx
│   │   └── globals.css
│   ├── components/
│   │   ├── ui/                            # shadcn/ui primitives (Table, Dialog, Sheet/Drawer, Badge, Command, etc.)
│   │   ├── layout/                        # AppSidebar, TopSearchCommand (Cmd+K), NotificationBell, Breadcrumbs
│   │   ├── shared/                        # MoneyDisplay, StatusBadge, LineItemsEditor, DocumentPreviewDrawer, OverrideModal, MismatchBanner
│   │   ├── workspace/                     # TransactionFlowDiagram, DocumentChecklistCard, FinancialSummaryCard, TransactionTimeline
│   │   └── modules/                       # Feature-specific forms & tables (customers, products, quotations, po, sj, bast, invoices, payments)
│   ├── lib/
│   │   ├── supabase/                      # client.ts (browser), server.ts (RSC/actions), admin.ts (service role when strictly needed)
│   │   ├── database.types.ts              # Generated Supabase TypeScript types
│   │   ├── decimal/                       # Canonical decimal math engine (line totals, discount, tax, rounding, terbilang)
│   │   ├── auth/                          # Session context, RBAC permission matrix & guard helpers
│   │   ├── validators/                    # Zod schemas for every form/action/API input
│   │   └── errors/                        # Typed domain errors (QuantityExceededError, ImmutableDocumentError, PermissionError, MismatchWarning)
│   ├── proxy.ts                           # Next.js 16 Proxy for Supabase SSR session refresh & route auth protection
│   ├── services/                          # Pure server-side business logic & transactional orchestration
│   │   ├── audit.service.ts               # Write & query immutable audit logs
│   │   ├── numbering.service.ts           # Wrapper over PostgreSQL atomic sequence generator
│   │   ├── customer.service.ts
│   │   ├── product-price.service.ts       # Product CRUD + atomic price_histories append
│   │   ├── quotation.service.ts
│   │   ├── purchase-order.service.ts      # PO lifecycle + Transaction Workspace aggregator
│   │   ├── sales-order.service.ts
│   │   ├── purchase-request.service.ts
│   │   ├── delivery.service.ts            # Partial delivery validation + override logic
│   │   ├── bast.service.ts                # BAST creation from SJ + qty guard
│   │   ├── delivery-receipt.service.ts
│   │   ├── invoice.service.ts             # Invoice qty validation + override + Proforma conversion + Reissue
│   │   ├── tax-invoice.service.ts         # Faktur Pajak upload & DPP/PPN mismatch check
│   │   ├── adjustment-note.service.ts     # Credit Note & Debit Note application
│   │   ├── payment.service.ts             # Partial/full payment, outstanding calculation, Kwitansi generation
│   │   ├── document.service.ts            # Supabase Storage upload + signed URLs + metadata registry
│   │   ├── search.service.ts              # Global Search across all doc numbers, customer, SKU, PIC, payment ref
│   │   ├── reminder.service.ts            # Due date, overdue, unprocessed PO, missing doc checks
│   │   ├── report.service.ts              # Sales, Outstanding, Product Margin, Customer reports
│   │   └── ocr-import.service.ts          # Phase 17 AI/OCR extraction & Review-Before-Import confirmation
│   ├── actions/                           # Next.js Server Actions (thin auth + Zod validation + service delegation + revalidatePath)
│   └── types/                             # Shared domain DTOs & Transaction Workspace types
├── tests/
│   ├── unit/                              # Financial math, quantity allocation, invoice validation, state machine, mismatch rules
│   ├── integration/                       # End-to-end DB/service lifecycle tests (PO -> Partial Delivery -> Invoice -> Payment -> Cancel)
│   └── setup.ts
├── next.config.ts
├── package.json
├── tsconfig.json
└── vitest.config.ts
```

### Key Architecture Rules
1. **Thin UI & Server Actions, Thick Services:** Komponen UI dan Server Actions tidak boleh berisi SQL mentah atau rumus kalkulasi finansial ad-hoc. Semua logika transaksi wajib lewat `src/services/` dan `src/lib/decimal/`.
2. **Single Canonical Financial Module (`src/lib/decimal/`):** Perhitungan line item, diskon, DPP, PPN, grand total, dan outstanding memakai satu modul deterministik berbasis `decimal.js` agar angka di form preview, API, dan database identik hingga 2 desimal.
3. **Database-Backed Guards:** Validasi tidak hanya di client/server JS, tetapi juga dijaga oleh PostgreSQL constraints, composite foreign keys, dan immutability triggers.
