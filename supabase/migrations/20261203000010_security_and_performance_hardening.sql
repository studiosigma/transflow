-- Migration 000010: Security & Performance Hardening
-- Fixes mutable search_path on trigger functions, revokes anon RPC access on internal helpers,
-- and adds covering indexes on high-traffic transaction foreign keys.

-- 1. Lock search_path = public on all trigger functions
ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.prevent_row_mutation() SET search_path = public;
ALTER FUNCTION public.prevent_hard_delete() SET search_path = public;
ALTER FUNCTION public.enforce_invoice_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_invoice_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_delivery_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_delivery_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_bast_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_bast_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_payment_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_sales_and_adjustment_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_po_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_po_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_quotation_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_so_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_proforma_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_proforma_items_immutability() SET search_path = public;
ALTER FUNCTION public.enforce_adjustment_items_immutability() SET search_path = public;

-- 2. Revoke PUBLIC/anon execution on internal SECURITY DEFINER helpers (keep authenticated & service_role)
REVOKE EXECUTE ON FUNCTION public.current_user_company_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_company_id() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.generate_document_number(UUID, public.number_sequence_type, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_document_number(UUID, public.number_sequence_type, DATE) TO authenticated, service_role;

-- 3. Add indexes on high-traffic transaction foreign keys
CREATE INDEX IF NOT EXISTS idx_po_quotation_id ON public.purchase_orders(quotation_id) WHERE quotation_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_so_customer_id ON public.sales_orders(customer_id);
CREATE INDEX IF NOT EXISTS idx_do_sales_order_id ON public.delivery_orders(sales_order_id) WHERE sales_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bast_delivery_order_id ON public.bast(delivery_order_id) WHERE delivery_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_customer_id ON public.invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_bast_id ON public.invoices(bast_id) WHERE bast_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_invoices_delivery_order_id ON public.invoices(delivery_order_id) WHERE delivery_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tax_invoices_po_id ON public.tax_invoices(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_credit_notes_invoice_id ON public.credit_notes(invoice_id);
CREATE INDEX IF NOT EXISTS idx_debit_notes_invoice_id ON public.debit_notes(invoice_id);
CREATE INDEX IF NOT EXISTS idx_payments_customer_id ON public.payments(customer_id);
CREATE INDEX IF NOT EXISTS idx_receipts_invoice_id ON public.receipts(invoice_id);
CREATE INDEX IF NOT EXISTS idx_receipts_po_id ON public.receipts(purchase_order_id);
CREATE INDEX IF NOT EXISTS idx_ocr_jobs_document_id ON public.ocr_import_jobs(document_id);
