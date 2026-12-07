-- Add digital signature image reference and default signatory metadata to companies.

ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS signature_document_id UUID,
  ADD COLUMN IF NOT EXISTS signatory_name TEXT,
  ADD COLUMN IF NOT EXISTS signatory_title TEXT;

ALTER TABLE companies
  DROP CONSTRAINT IF EXISTS fk_companies_signature_document;

ALTER TABLE companies
  ADD CONSTRAINT fk_companies_signature_document
  FOREIGN KEY (signature_document_id, id) REFERENCES documents(id, company_id);
