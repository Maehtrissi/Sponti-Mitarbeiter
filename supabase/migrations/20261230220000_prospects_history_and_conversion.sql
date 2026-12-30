-- Akquise ausbauen, 30.12.2026: Kursart, Quelle, Zuständigkeit, Werbehinweis, Verlauf und Übernahme als Kursanbieter.
-- Die Interessenten selbst stehen nur in der Datenbank, nicht hier (das Repo ist öffentlich).
alter table public.crm_prospects
  add column course text not null default '' check (length(course) <= 300),
  add column category text not null default '' check (length(category) <= 100),
  add column source text not null default '' check (length(source) <= 2048),
  add column assignee text not null default '' check (assignee in ('','Luca','David')),
  add column no_ads boolean not null default false,
  add column provider_id uuid references public."Kursanbieter"(id) on delete set null;
comment on column public.crm_prospects.no_ads is 'Eintrag im Telefonbuch: Wünscht keine Werbung.';
create index crm_prospects_provider_id_idx on public.crm_prospects(provider_id);

create table public.crm_prospect_log (
  id uuid primary key default gen_random_uuid(),
  prospect_id uuid not null references public.crm_prospects(id) on delete cascade,
  kind text not null check (kind in ('Anruf','E-Mail','WhatsApp','Treffen','Notiz')),
  body text not null default '' check (length(body) <= 4000),
  happened_on date not null default (now() at time zone 'Europe/Zurich')::date,
  author text not null default (auth.jwt() ->> 'email'),
  created_at timestamptz not null default now()
);
create index crm_prospect_log_prospect_idx on public.crm_prospect_log(prospect_id, happened_on desc);
alter table public.crm_prospect_log enable row level security;
revoke all on public.crm_prospect_log from anon, authenticated;
grant select, delete on public.crm_prospect_log to authenticated;
grant insert (prospect_id, kind, body, happened_on) on public.crm_prospect_log to authenticated;
create policy "Employees read prospect log" on public.crm_prospect_log for select to authenticated using ((select public.crm_is_employee()));
create policy "Employees add prospect log" on public.crm_prospect_log for insert to authenticated
  with check ((select public.crm_is_employee()) and author = ((select auth.jwt()) ->> 'email'));
create policy "Employees delete prospect log" on public.crm_prospect_log for delete to authenticated using ((select public.crm_is_employee()));

-- Kontakt festhalten: Eintrag im Verlauf, neuer Status und nächster Termin in einem Schritt.
create function public.crm_log_prospect(p_id uuid, p_kind text, p_body text, p_happened_on date, p_stage text, p_next_contact date)
returns void language plpgsql set search_path to ''
as $f$
begin
  update public.crm_prospects set stage = p_stage, next_contact = p_next_contact, updated_at = now() where id = p_id;
  if not found then raise exception 'Interessent nicht gefunden.'; end if;
  insert into public.crm_prospect_log(prospect_id, kind, body, happened_on) values (p_id, p_kind, btrim(p_body), p_happened_on);
end $f$;
revoke all on function public.crm_log_prospect(uuid, text, text, date, text, date) from public, anon;
grant execute on function public.crm_log_prospect(uuid, text, text, date, text, date) to authenticated;

-- Interessent wird Kursanbieter. Status «Gespräch»: Es geht keine E-Mail raus, bis jemand den Anbieter bestätigt.
-- Gibt es schon einen Anbieter mit dieser E-Mail, wird nur verknüpft und nichts überschrieben.
create function public.crm_prospect_to_provider(p_id uuid, p_company text, p_contact text, p_email text, p_phone text, p_location text, p_website text, p_category text, p_offer_type text)
returns jsonb language plpgsql security definer set search_path to ''
as $f$
declare p public.crm_prospects; v_provider uuid; v_existing boolean := false; v_text text;
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang' using errcode='42501'; end if;
  select * into p from public.crm_prospects where id = p_id for update;
  if not found then raise exception 'Interessent nicht gefunden.'; end if;
  if p.provider_id is not null then raise exception 'Dieser Interessent ist bereits als Kursanbieter angelegt.'; end if;
  select id into v_provider from public."Kursanbieter"
    where lower(btrim(email)) = lower(btrim(p_email)) and archived_at is null order by created_at limit 1;
  v_existing := v_provider is not null;
  if not v_existing then
    insert into public."Kursanbieter"(company, contact, email, phone, location, website_url, category, offer_type, crm_status, crm_source)
    values (btrim(p_company), btrim(p_contact), btrim(p_email), btrim(p_phone), btrim(p_location), btrim(p_website), p_category, p_offer_type, 'Gespräch', 'CRM')
    returning id into v_provider;
  end if;
  select 'Aus der Akquise übernommen.' || coalesce(E'\n' || nullif(btrim(p.notes), ''), '')
    || coalesce(E'\n\nVerlauf:\n' || string_agg(to_char(l.happened_on, 'DD.MM.YYYY') || ' ' || l.kind || ': ' || l.body, E'\n' order by l.happened_on, l.created_at), '')
    into v_text from public.crm_prospect_log l where l.prospect_id = p_id;
  insert into public.crm_notes(provider_id, body, author_id, author) values (v_provider, left(v_text, 4000), auth.uid(), auth.jwt() ->> 'email');
  update public.crm_prospects set provider_id = v_provider, stage = 'Gewonnen', next_contact = null, updated_at = now() where id = p_id;
  return jsonb_build_object('provider_id', v_provider, 'existing', v_existing);
end $f$;
revoke all on function public.crm_prospect_to_provider(uuid, text, text, text, text, text, text, text, text) from public, anon;
grant execute on function public.crm_prospect_to_provider(uuid, text, text, text, text, text, text, text, text) to authenticated;
