-- Apply after the CEO Club One bridge is available and the CPE entry points are deployed.
revoke execute on function public.issue_access_code(uuid, jsonb, text) from service_role;
