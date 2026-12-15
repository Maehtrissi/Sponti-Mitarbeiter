-- Jede neue Anmeldung erscheint sofort im CRM, egal wie (E-Mail, Google, bestätigt oder nicht).
-- Anbieter mit Formular legt bereits capture_provider_signup an; alle anderen Konten werden Kunden.
create or replace function private.ensure_crm_contact() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data,'{}'::jsonb);
  mail text := lower(trim(new.email));
  existing_id bigint;
begin
  if coalesce(new.is_anonymous,false) or mail is null or mail = '' then return new; end if;
  if exists(select 1 from public.crm_employees where user_id = new.id) then return new; end if;
  if exists(select 1 from public."Kursanbieter" where lower(trim(email)) = mail) then return new; end if;
  if meta ? 'provider_application' or meta->>'account_type' = 'provider' then return new; end if;
  if exists(select 1 from public."Kunden - Users" where member_user_id = new.id) then return new; end if;

  select id into existing_id from public."Kunden - Users"
    where member_user_id is null and lower(trim("Email")) = mail and archived_at is null
    order by created_at, id limit 1;
  if existing_id is not null then
    update public."Kunden - Users" set member_user_id = new.id where id = existing_id;
    return new;
  end if;

  insert into public."Kunden - Users"("Name","Email","Phone","Interest","ContactChannel",crm_source,member_user_id)
  values (
    left(nullif(trim(coalesce(meta->>'name', meta->>'full_name', '')), ''), 200),
    mail,
    left(nullif(trim(coalesce(meta->>'phone', '')), ''), 100),
    left(nullif(trim(coalesce(meta->>'interest', '')), ''), 500),
    case when meta->>'channel' in ('WhatsApp','E-Mail','Beides') then meta->>'channel' end,
    'Website', new.id);
  return new;
exception when others then
  -- Eine Anmeldung darf nie an diesem CRM-Eintrag scheitern.
  return new;
end $$;
revoke all on function private.ensure_crm_contact() from public, anon, authenticated;

drop trigger if exists ensure_crm_contact on auth.users;
create trigger ensure_crm_contact after insert on auth.users
  for each row execute function private.ensure_crm_contact();
