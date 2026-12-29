-- Anbieter auf der Website verstecken (Schalter im CRM), 29.12.2026. Bereits angewendet.
-- Versteckt = fehlt in allen öffentlichen Listen und in den Kurstipps per E-Mail. Status «Live», Kurse und
-- Buchungen bleiben unberührt, über den direkten Link ist alles erreichbar. Kurse NICHT auf Entwurf setzen:
-- das löst Absagen und Rückerstattungen aus.
alter table public."Kursanbieter" add column hidden_at timestamptz;
comment on column public."Kursanbieter".hidden_at is 'Seit wann der Anbieter auf der Website versteckt ist. Leer = sichtbar.';
grant select (hidden_at) on public."Kursanbieter" to authenticated;

create function private.provider_hidden(p_provider uuid)
returns boolean language sql stable security definer set search_path to ''
as $f$ select exists(select 1 from public."Kursanbieter" where id = p_provider and hidden_at is not null) $f$;
revoke all on function private.provider_hidden(uuid) from public;
grant execute on function private.provider_hidden(uuid) to anon, authenticated, service_role;

-- Berechnetes Feld für die Website: /rest/v1/courses?provider_hidden=is.false
create function public.provider_hidden(public.courses)
returns boolean language sql stable set search_path to ''
as $f$ select private.provider_hidden($1.provider_id) $f$;
revoke all on function public.provider_hidden(public.courses) from public;
grant execute on function public.provider_hidden(public.courses) to anon, authenticated, service_role;

create function public.crm_set_provider_hidden(p_provider_id uuid, p_hidden boolean)
returns timestamptz language plpgsql security definer set search_path to ''
as $f$
declare v timestamptz;
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang' using errcode='42501'; end if;
  update public."Kursanbieter" set hidden_at = case when p_hidden then coalesce(hidden_at, now()) end
    where id = p_provider_id and archived_at is null returning hidden_at into v;
  if not found then raise exception 'Anbieter nicht gefunden.'; end if;
  return v;
end $f$;
revoke all on function public.crm_set_provider_hidden(uuid, boolean) from public, anon;
grant execute on function public.crm_set_provider_hidden(uuid, boolean) to authenticated, service_role;

do $$
declare def text; newdef text; r record;
begin
  def := pg_get_functiondef('public.list_public_course_providers()'::regprocedure);
  newdef := replace(replace(def, 'courses jsonb, city text)', 'courses jsonb, city text, hidden boolean)'),
    E'    p.city\n', E'    p.city,\n    exists(select 1 from private.provider_accounts ha where ha.user_id = p.user_id and private.provider_hidden(ha.provider_id))\n');
  if newdef not like '%hidden boolean%' or newdef not like '%provider_hidden%' then raise exception 'list_public_course_providers unverändert'; end if;
  drop function public.list_public_course_providers();
  execute newdef;

  def := pg_get_functiondef('public.list_public_providers()'::regprocedure);
  newdef := replace(replace(def, 'photos text[])', 'photos text[], hidden boolean)'), 'array[]::text[])',
    'array[]::text[]), exists(select 1 from private.provider_accounts ha where ha.user_id=p.user_id and private.provider_hidden(ha.provider_id))');
  if newdef not like '%hidden boolean%' or newdef not like '%provider_hidden%' then raise exception 'list_public_providers unverändert'; end if;
  drop function public.list_public_providers();
  execute newdef;

  def := pg_get_functiondef('public.public_provider_page(uuid)'::regprocedure);
  newdef := replace(def, '''provider_id'', p.user_id,', '''provider_id'', p.user_id, ''hidden'', l.hidden,');
  if newdef = def then raise exception 'public_provider_page unverändert'; end if;
  execute newdef;

  for r in select unnest(array['private.queue_sponti_weekly_marketing()','public.sponti_weekly_marketing_payload(uuid)']) f loop
    def := pg_get_functiondef(r.f::regprocedure);
    newdef := replace(def, 'c.archived_at IS NULL', 'c.archived_at IS NULL AND NOT private.provider_hidden(c.provider_id)');
    if newdef = def then raise exception '% unverändert', r.f; end if;
    execute newdef;
  end loop;
end $$;

revoke all on function public.list_public_course_providers() from public;
grant execute on function public.list_public_course_providers() to anon, authenticated, service_role;
revoke all on function public.list_public_providers() from public;
grant execute on function public.list_public_providers() to anon, authenticated, service_role;
notify pgrst, 'reload schema';
