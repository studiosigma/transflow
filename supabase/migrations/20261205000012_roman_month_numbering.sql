-- Migration 000012: Add Indonesian Roman Numeral Month Token {ROMAN_MM} to generate_document_number

CREATE OR REPLACE FUNCTION generate_document_number(
  p_company_id UUID,
  p_sequence_type number_sequence_type,
  p_doc_date DATE DEFAULT CURRENT_DATE
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_uid UUID := auth.uid();
  v_caller_company UUID;
  v_effective_date DATE := COALESCE(p_doc_date, CURRENT_DATE);
  v_year INTEGER := EXTRACT(YEAR FROM v_effective_date)::INTEGER;
  v_month INTEGER := EXTRACT(MONTH FROM v_effective_date)::INTEGER;
  v_roman_months TEXT[] := ARRAY['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
  v_roman_month TEXT := v_roman_months[v_month];
  v_prefix TEXT;
  v_format TEXT;
  v_padding INTEGER;
  v_reset_yearly BOOLEAN;
  v_target_year INTEGER;
  v_next_val INTEGER;
  v_result TEXT;
BEGIN
  IF v_caller_uid IS NOT NULL THEN
    v_caller_company := current_user_company_id();
    IF v_caller_company IS NULL OR v_caller_company <> p_company_id THEN
      RAISE EXCEPTION 'Tenant mismatch: authenticated user cannot generate document numbers for company %', p_company_id;
    END IF;
  END IF;

  SELECT prefix, format_template, padding_length, reset_yearly
  INTO v_prefix, v_format, v_padding, v_reset_yearly
  FROM document_sequences
  WHERE company_id = p_company_id
    AND sequence_type = p_sequence_type
  ORDER BY (fiscal_year = v_year) DESC, fiscal_year DESC
  LIMIT 1;

  v_prefix := COALESCE(v_prefix, p_sequence_type::TEXT);
  v_format := COALESCE(v_format, '{PREFIX}-{YYYY}-{SEQ:5}');
  v_padding := COALESCE(v_padding, 5);
  v_reset_yearly := COALESCE(v_reset_yearly, true);
  v_target_year := CASE WHEN v_reset_yearly THEN v_year ELSE 0 END;

  INSERT INTO document_sequences (
    company_id, sequence_type, fiscal_year, prefix, format_template, padding_length, reset_yearly, last_value
  )
  VALUES (
    p_company_id, p_sequence_type, v_target_year, v_prefix, v_format, v_padding, v_reset_yearly, 1
  )
  ON CONFLICT (company_id, sequence_type, fiscal_year)
  DO UPDATE SET
    last_value = document_sequences.last_value + 1,
    updated_at = now()
  RETURNING last_value, prefix, format_template, padding_length
  INTO v_next_val, v_prefix, v_format, v_padding;

  v_result := replace(v_format, '{PREFIX}', v_prefix);
  v_result := replace(v_result, '{YYYY}', lpad(v_year::TEXT, 4, '0'));
  v_result := replace(v_result, '{YY}', right(v_year::TEXT, 2));
  v_result := replace(v_result, '{ROMAN_MM}', v_roman_month);
  v_result := replace(v_result, '{MM}', lpad(v_month::TEXT, 2, '0'));
  v_result := regexp_replace(v_result, '\{SEQ(?::\d+)?\}', lpad(v_next_val::TEXT, v_padding, '0'), 'g');

  RETURN v_result;
END;
$$;
