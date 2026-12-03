-- Migration 000011: Revoke PUBLIC execute on internal SECURITY DEFINER helpers
-- Keep execute granted only to authenticated/service_role (and anon only for is_workspace_initialized).

REVOKE EXECUTE ON FUNCTION public.current_user_company_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_company_id() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.generate_document_number(UUID, public.number_sequence_type, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_document_number(UUID, public.number_sequence_type, DATE) TO authenticated, service_role;
