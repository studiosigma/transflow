-- Make Supabase RLS SELECT and WRITE policies respect company Role Permission Matrix

CREATE OR REPLACE FUNCTION public.current_user_has_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT rp.is_allowed
      FROM public.role_permissions rp
      JOIN public.users u ON u.id = auth.uid()
      WHERE rp.role = u.role
        AND rp.permission_key = p_permission
        AND (rp.company_id = u.company_id OR rp.company_id IS NULL)
      ORDER BY (rp.company_id IS NULL) ASC
      LIMIT 1
    ),
    false
  );
$$;

REVOKE EXECUTE ON FUNCTION public.current_user_has_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_has_permission(TEXT) TO authenticated, service_role;

-- ============================================================================
-- 1. SELECT policies (allow role overrides from role_permissions)
-- ============================================================================

DROP POLICY IF EXISTS product_prices_select ON product_prices;
CREATE POLICY product_prices_select ON product_prices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('product.manage_prices')
      OR current_user_has_permission('quotation.manage')
      OR current_user_has_permission('po.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS price_histories_select ON price_histories;
CREATE POLICY price_histories_select ON price_histories
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('product.manage_prices')
      OR current_user_has_permission('quotation.manage')
      OR current_user_has_permission('po.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS quotations_select ON quotations;
CREATE POLICY quotations_select ON quotations
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('quotation.manage')
    )
  );

DROP POLICY IF EXISTS quotation_items_select ON quotation_items;
CREATE POLICY quotation_items_select ON quotation_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('quotation.manage')
    )
  );

DROP POLICY IF EXISTS pi_select ON proforma_invoices;
CREATE POLICY pi_select ON proforma_invoices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS pi_items_select ON proforma_invoice_items;
CREATE POLICY pi_items_select ON proforma_invoice_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS invoices_select ON invoices;
CREATE POLICY invoices_select ON invoices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS invoice_items_select ON invoice_items;
CREATE POLICY invoice_items_select ON invoice_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS tax_invoices_select ON tax_invoices;
CREATE POLICY tax_invoices_select ON tax_invoices
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('tax_invoice.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS cn_select ON credit_notes;
CREATE POLICY cn_select ON credit_notes
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('adjustment_note.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS cn_items_select ON credit_note_items;
CREATE POLICY cn_items_select ON credit_note_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('adjustment_note.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS dn_select ON debit_notes;
CREATE POLICY dn_select ON debit_notes
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('adjustment_note.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS dn_items_select ON debit_note_items;
CREATE POLICY dn_items_select ON debit_note_items
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('adjustment_note.manage')
      OR current_user_has_permission('invoice.manage')
    )
  );

DROP POLICY IF EXISTS payments_select ON payments;
CREATE POLICY payments_select ON payments
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('payment.view')
      OR current_user_has_permission('payment.manage')
      OR current_user_has_permission('receipt.manage')
    )
  );

DROP POLICY IF EXISTS receipts_select ON receipts;
CREATE POLICY receipts_select ON receipts
  FOR SELECT USING (
    company_id = current_user_company_id()
    AND (
      current_user_role() IN ('admin', 'sales', 'finance')
      OR current_user_has_permission('receipt.manage')
      OR current_user_has_permission('payment.view')
      OR current_user_has_permission('payment.manage')
    )
  );

-- ============================================================================
-- 2. WRITE policies (respect role_permissions overrides)
-- ============================================================================

DROP POLICY IF EXISTS customers_write ON customers;
CREATE POLICY customers_write ON customers FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('customer.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('customer.manage')));

DROP POLICY IF EXISTS customer_contacts_write ON customer_contacts;
CREATE POLICY customer_contacts_write ON customer_contacts FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('customer.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('customer.manage')));

DROP POLICY IF EXISTS categories_write_admin ON product_categories;
CREATE POLICY categories_write_admin ON product_categories FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')));

DROP POLICY IF EXISTS products_write_admin ON products;
CREATE POLICY products_write_admin ON products FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')));

DROP POLICY IF EXISTS product_prices_write_admin ON product_prices;
CREATE POLICY product_prices_write_admin ON product_prices FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')));

DROP POLICY IF EXISTS price_histories_insert_admin ON price_histories;
CREATE POLICY price_histories_insert_admin ON price_histories FOR INSERT
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('product.manage_prices')));

DROP POLICY IF EXISTS quotations_write ON quotations;
CREATE POLICY quotations_write ON quotations FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('quotation.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('quotation.manage')));

DROP POLICY IF EXISTS quotation_items_write ON quotation_items;
CREATE POLICY quotation_items_write ON quotation_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('quotation.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('quotation.manage')));

DROP POLICY IF EXISTS po_write ON purchase_orders;
CREATE POLICY po_write ON purchase_orders FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('po.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('po.manage')));

DROP POLICY IF EXISTS po_items_write ON purchase_order_items;
CREATE POLICY po_items_write ON purchase_order_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('po.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('po.manage')));

DROP POLICY IF EXISTS so_write ON sales_orders;
CREATE POLICY so_write ON sales_orders FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')));

DROP POLICY IF EXISTS so_items_write ON sales_order_items;
CREATE POLICY so_items_write ON sales_order_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')));

DROP POLICY IF EXISTS pr_write ON purchase_requests;
CREATE POLICY pr_write ON purchase_requests FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')));

DROP POLICY IF EXISTS pr_items_write ON purchase_request_items;
CREATE POLICY pr_items_write ON purchase_request_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('so.manage') OR current_user_has_permission('so.view_and_process')));

DROP POLICY IF EXISTS do_write ON delivery_orders;
CREATE POLICY do_write ON delivery_orders FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('delivery.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('delivery.manage')));

DROP POLICY IF EXISTS do_items_write ON delivery_order_items;
CREATE POLICY do_items_write ON delivery_order_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('delivery.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('delivery.manage')));

DROP POLICY IF EXISTS bast_write ON bast;
CREATE POLICY bast_write ON bast FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('bast.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('bast.manage')));

DROP POLICY IF EXISTS bast_items_write ON bast_items;
CREATE POLICY bast_items_write ON bast_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('bast.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('bast.manage')));

DROP POLICY IF EXISTS dr_write ON delivery_receipts;
CREATE POLICY dr_write ON delivery_receipts FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('delivery_receipt.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('delivery_receipt.manage')));

DROP POLICY IF EXISTS pi_write ON proforma_invoices;
CREATE POLICY pi_write ON proforma_invoices FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')));

DROP POLICY IF EXISTS pi_items_write ON proforma_invoice_items;
CREATE POLICY pi_items_write ON proforma_invoice_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')));

DROP POLICY IF EXISTS invoices_write ON invoices;
CREATE POLICY invoices_write ON invoices FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')));

DROP POLICY IF EXISTS invoice_items_write ON invoice_items;
CREATE POLICY invoice_items_write ON invoice_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('invoice.manage')));

DROP POLICY IF EXISTS tax_invoices_write ON tax_invoices;
CREATE POLICY tax_invoices_write ON tax_invoices FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('tax_invoice.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('tax_invoice.manage')));

DROP POLICY IF EXISTS cn_write ON credit_notes;
CREATE POLICY cn_write ON credit_notes FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')));

DROP POLICY IF EXISTS cn_items_write ON credit_note_items;
CREATE POLICY cn_items_write ON credit_note_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')));

DROP POLICY IF EXISTS dn_write ON debit_notes;
CREATE POLICY dn_write ON debit_notes FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')));

DROP POLICY IF EXISTS dn_items_write ON debit_note_items;
CREATE POLICY dn_items_write ON debit_note_items FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('adjustment_note.manage')));

DROP POLICY IF EXISTS payments_write ON payments;
CREATE POLICY payments_write ON payments FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('payment.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('payment.manage')));

DROP POLICY IF EXISTS receipts_write ON receipts;
CREATE POLICY receipts_write ON receipts FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('receipt.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('receipt.manage')));

DROP POLICY IF EXISTS ocr_jobs_write ON ocr_import_jobs;
CREATE POLICY ocr_jobs_write ON ocr_import_jobs FOR ALL
  USING (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('po.manage') OR current_user_has_permission('tax_invoice.manage')))
  WITH CHECK (company_id = current_user_company_id() AND (current_user_role() = 'admin' OR current_user_has_permission('po.manage') OR current_user_has_permission('tax_invoice.manage')));
