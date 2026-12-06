-- Support optional PPh Pasal 23 withholding tax (e.g. 2% on IT services) on invoices.
-- PPN (tax_total) and grand_total remain unchanged for Faktur Pajak; net_invoice_total deducts pph23_amount.

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS pph23_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pph23_amount NUMERIC(18,2) NOT NULL DEFAULT 0;

ALTER TABLE invoices
  DROP CONSTRAINT IF EXISTS chk_invoices_pph23_non_negative;

ALTER TABLE invoices
  ADD CONSTRAINT chk_invoices_pph23_non_negative
  CHECK (pph23_rate_percent >= 0 AND pph23_rate_percent <= 100 AND pph23_amount >= 0);

CREATE OR REPLACE VIEW v_invoice_financials
WITH (security_invoker = true) AS
SELECT
  i.id AS invoice_id,
  i.company_id,
  i.purchase_order_id,
  i.customer_id,
  i.invoice_number,
  i.invoice_date,
  i.due_date,
  i.status AS stored_status,
  i.grand_total AS original_total,
  COALESCE(cn.total_credit, 0)::NUMERIC(18,2) AS credit_note_total,
  COALESCE(dn.total_debit, 0)::NUMERIC(18,2) AS debit_note_total,
  GREATEST(
    0::NUMERIC(18,2),
    i.grand_total - i.pph23_amount - COALESCE(cn.total_credit, 0) + COALESCE(dn.total_debit, 0)
  )::NUMERIC(18,2) AS net_invoice_total,
  COALESCE(pay.total_paid, 0)::NUMERIC(18,2) AS paid_total,
  GREATEST(
    0::NUMERIC(18,2),
    GREATEST(
      0::NUMERIC(18,2),
      i.grand_total - i.pph23_amount - COALESCE(cn.total_credit, 0) + COALESCE(dn.total_debit, 0)
    ) - COALESCE(pay.total_paid, 0)
  )::NUMERIC(18,2) AS outstanding_amount,
  CASE
    WHEN i.status IN ('draft', 'cancelled') THEN i.status
    WHEN (
      GREATEST(
        0::NUMERIC(18,2),
        i.grand_total - i.pph23_amount - COALESCE(cn.total_credit, 0) + COALESCE(dn.total_debit, 0)
      ) - COALESCE(pay.total_paid, 0)
    ) <= 0 THEN 'paid'::invoice_status
    WHEN i.due_date < CURRENT_DATE THEN 'overdue'::invoice_status
    WHEN COALESCE(pay.total_paid, 0) > 0 THEN 'partially_paid'::invoice_status
    ELSE 'issued'::invoice_status
  END AS effective_status
FROM invoices i
LEFT JOIN (
  SELECT invoice_id, SUM(grand_total) AS total_credit
  FROM credit_notes
  WHERE status IN ('issued', 'applied')
  GROUP BY invoice_id
) cn ON cn.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id, SUM(grand_total) AS total_debit
  FROM debit_notes
  WHERE status IN ('issued', 'applied')
  GROUP BY invoice_id
) dn ON dn.invoice_id = i.id
LEFT JOIN (
  SELECT invoice_id, SUM(amount) AS total_paid
  FROM payments
  WHERE status = 'confirmed'
  GROUP BY invoice_id
) pay ON pay.invoice_id = i.id;
