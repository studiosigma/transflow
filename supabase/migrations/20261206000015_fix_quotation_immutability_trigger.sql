-- Fix PL/pgSQL enum literal cast error in shared trigger function enforce_sales_and_adjustment_immutability().
-- When triggered on `quotations`, `OLD.status` has type `quotation_status`; comparing `OLD.status`
-- directly to `'confirmed'` in the `sales_orders` ELSIF branch raised:
-- "invalid input value for enum quotation_status: confirmed".
-- Casting `OLD.status::TEXT` makes the comparison safe across all 5 tables.

CREATE OR REPLACE FUNCTION enforce_sales_and_adjustment_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_TABLE_NAME = 'quotations' AND OLD.status::TEXT IN ('approved', 'rejected', 'expired') THEN
    IF NEW.quotation_number IS DISTINCT FROM OLD.quotation_number
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized quotation % (status: %) cannot be mutated directly', OLD.quotation_number, OLD.status;
    END IF;
  ELSIF TG_TABLE_NAME = 'sales_orders' AND OLD.status::TEXT IN ('confirmed', 'processing', 'completed', 'cancelled') THEN
    IF NEW.so_number IS DISTINCT FROM OLD.so_number
       OR NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id
       OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Confirmed Sales Order % (status: %) cannot be mutated directly', OLD.so_number, OLD.status;
    END IF;
  ELSIF TG_TABLE_NAME = 'credit_notes' AND OLD.status::TEXT IN ('issued', 'applied', 'cancelled') THEN
    IF NEW.credit_note_number IS DISTINCT FROM OLD.credit_note_number
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized Credit Note % cannot be mutated directly', OLD.credit_note_number;
    END IF;
  ELSIF TG_TABLE_NAME = 'debit_notes' AND OLD.status::TEXT IN ('issued', 'applied', 'cancelled') THEN
    IF NEW.debit_note_number IS DISTINCT FROM OLD.debit_note_number
       OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
       OR NEW.grand_total IS DISTINCT FROM OLD.grand_total THEN
      RAISE EXCEPTION 'Finalized Debit Note % cannot be mutated directly', OLD.debit_note_number;
    END IF;
  ELSIF TG_TABLE_NAME = 'receipts' AND OLD.status::TEXT = 'issued' THEN
    IF NEW.receipt_number IS DISTINCT FROM OLD.receipt_number
       OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
       OR NEW.amount IS DISTINCT FROM OLD.amount THEN
      RAISE EXCEPTION 'Issued Kwitansi % cannot be mutated directly', OLD.receipt_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
