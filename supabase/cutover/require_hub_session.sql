-- Apply only after verifying real STERYA access through the production Hub.
begin;
update private.cpe_hub_cutover set required = true where singleton;
update private.access_codes set status = 'revoked' where status in ('available', 'processing');
revoke execute on function public.claim_access_code(text,text),
  public.finish_access_code(text,uuid,uuid) from service_role;
commit;
