-- Seed Template for Transflow
-- Run after applying migrations 000001..000008 and creating your initial Admin user in Supabase Auth.

DO $$
DECLARE
  v_company_id UUID := '11111111-1111-4111-8111-111111111111';
  v_ppn11_id UUID := '22222222-2222-4222-8222-222222222211';
  v_ppn12_id UUID := '22222222-2222-4222-8222-222222222212';
  v_ppn0_id UUID := '22222222-2222-4222-8222-222222222200';
BEGIN
  INSERT INTO companies (
    id, code, name, legal_name, npwp, address, city, email, default_currency
  ) VALUES (
    v_company_id,
    'TRANSFLOW-CORP',
    'PT Transflow Solusi Bisnis',
    'PT Transflow Solusi Bisnis',
    '01.234.567.8-901.000',
    'Jl. Jend. Sudirman Kav. 52-53',
    'Jakarta Selatan',
    'finance@transflow.local',
    'IDR'
  ) ON CONFLICT (code) DO NOTHING;

  INSERT INTO tax_rates (id, company_id, code, name, rate_percent, is_default, is_active)
  VALUES
    (v_ppn11_id, v_company_id, 'PPN11', 'PPN 11%', 11.0000, true, true),
    (v_ppn12_id, v_company_id, 'PPN12', 'PPN 12%', 12.0000, false, true),
    (v_ppn0_id, v_company_id, 'NON_PPN', 'Non-Taxable / PPN 0%', 0.0000, false, true)
  ON CONFLICT (company_id, code) DO NOTHING;

  INSERT INTO settings (
    company_id,
    default_tax_rate_id,
    default_payment_terms_days,
    require_delivery_before_invoice,
    allow_over_delivery_with_override,
    allow_over_invoice_with_override,
    tax_calculation_mode
  ) VALUES (
    v_company_id,
    v_ppn11_id,
    30,
    true,
    true,
    true,
    'line_sum'
  ) ON CONFLICT (company_id) DO NOTHING;

  INSERT INTO document_sequences (company_id, sequence_type, fiscal_year, prefix, format_template, padding_length)
  VALUES
    (v_company_id, 'QT', 2026, 'QT', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'PO', 2026, 'PO', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'SO', 2026, 'SO', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'PR', 2026, 'PR', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'SJ', 2026, 'SJ', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'BAST', 2026, 'BAST', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'DR', 2026, 'DR', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'PI', 2026, 'PI', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'INV', 2026, 'INV', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'PAY', 2026, 'PAY', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'KW', 2026, 'KW', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'CN', 2026, 'CN', '{PREFIX}-{YYYY}-{SEQ:5}', 5),
    (v_company_id, 'DN', 2026, 'DN', '{PREFIX}-{YYYY}-{SEQ:5}', 5)
  ON CONFLICT (company_id, sequence_type, fiscal_year) DO NOTHING;
END $$;
