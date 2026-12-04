create or replace function public.cpe_hub_support_token_valid(p_hash text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_hash ~ '^[a-f0-9]{64}$', false) and exists (
    select 1 from vault.decrypted_secrets s
    where s.name = 'cpe_hub_support_token_sha256' and s.decrypted_secret = p_hash
  );
$$;

revoke all on function public.cpe_hub_support_token_valid(text) from public, anon, authenticated;
grant execute on function public.cpe_hub_support_token_valid(text) to service_role;
