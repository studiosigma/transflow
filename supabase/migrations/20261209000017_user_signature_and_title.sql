-- Add per-user job_title and digital signature_document_id to users table.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS job_title TEXT,
  ADD COLUMN IF NOT EXISTS signature_document_id UUID;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS fk_users_signature_document;

ALTER TABLE users
  ADD CONSTRAINT fk_users_signature_document
  FOREIGN KEY (signature_document_id, company_id) REFERENCES documents(id, company_id);
