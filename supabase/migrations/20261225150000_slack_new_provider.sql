-- Slack-Meldung in #sponti, wenn sich ein neuer Anbieter über die Website anmeldet.
-- Weitere Arten: kind in der Prüfung ergänzen, Zeile in den Ausgang legen, Text in private.sponti_slack_text ergänzen.
-- Keine Kontaktdaten in Slack: nur Firmenname, Kategorie und Ort. Alles Weitere steht im CRM.
alter table private.sponti_slack_outbox drop constraint sponti_slack_outbox_kind_check;
alter table private.sponti_slack_outbox add constraint sponti_slack_outbox_kind_check
  check (kind in ('test','free_phase_expired','provider_signup'));

create or replace function private.queue_slack_provider_signup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.sponti_slack_outbox(kind,event_key,provider_id)
  values('provider_signup','provider_signup:'||new.id,new.id) on conflict(event_key) do nothing;
  return null;
exception when others then
  -- Eine Slack-Meldung darf nie eine Anmeldung verhindern.
  raise warning 'Slack-Meldung zur Anmeldung nicht vorgemerkt: %', sqlerrm;
  return null;
end $$;
drop trigger if exists slack_provider_signup on public."Kursanbieter";
create trigger slack_provider_signup after insert on public."Kursanbieter"
  for each row when (new.crm_source is distinct from 'CRM') execute function private.queue_slack_provider_signup();

create or replace function private.slack_escape(t text) returns text language sql immutable set search_path='' as $$
  select replace(replace(replace(trim(regexp_replace(coalesce(t,''),'\s+',' ','g')),'&','&amp;'),'<','&lt;'),'>','&gt;')
$$;

create or replace function private.sponti_slack_text(p_kind text, p_provider_id uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare p public."Kursanbieter"; name text;
  crm constant text := '<https://maehtrissi.github.io/Sponti-Mitarbeiter/|CRM>';
begin
  if p_kind='test' then
    return ':white_check_mark: Slack ist mit Sponti verbunden.';
  end if;
  select * into p from public."Kursanbieter" where id=p_provider_id;
  name := coalesce(nullif(private.slack_escape(p.company),''),'Anbieter ohne Namen');
  return case p_kind
    when 'provider_signup' then ':wave: *Neuer Anbieter: '||name||'*'||E'\n'
      ||concat_ws(' · ',nullif(private.slack_escape(p.category),''),nullif(private.slack_escape(p.location),''))||E'\n'
      ||'Die Anfrage könnt ihr im '||crm||' prüfen und freischalten.'
    when 'free_phase_expired' then ':hourglass_flowing_sand: *2 Gratismonate abgelaufen: '||name||'*'||E'\n'
      ||'Live seit '||to_char(p.live_at at time zone 'Europe/Zurich','DD.MM.YYYY')||'. Die Gratisphase läuft weiter, bis ihr sie beendet.'||E'\n'
      ||'Zum Beenden im '||crm||' den Anbieter öffnen und «Gratisphase beenden» drücken.'
  end;
end $$;
revoke all on function private.queue_slack_provider_signup(), private.slack_escape(text), private.sponti_slack_text(text,uuid) from public, anon, authenticated;

create or replace function public.claim_sponti_slack_messages()
returns table(id uuid, message text) language plpgsql security definer set search_path='' as $$
begin
  update private.sponti_slack_outbox o set status='cancelled'
  where o.status='pending' and (
    (o.kind='free_phase_expired' and not exists(
      select 1 from public."Kursanbieter" p where p.id=o.provider_id and p.crm_status='Live' and p.archived_at is null
        and p.free_phase_ends_at is null and p.tariff_accepted_at is null))
    or (o.kind='provider_signup' and not exists(
      select 1 from public."Kursanbieter" p where p.id=o.provider_id and p.archived_at is null)));
  return query
  with due as (
    select o.id from private.sponti_slack_outbox o
    where o.status='pending' and o.next_attempt_at<=now()
    order by o.created_at limit 20 for update skip locked
  ), claimed as (
    update private.sponti_slack_outbox o set attempts=o.attempts+1,next_attempt_at=now()+interval '10 minutes'
    from due where o.id=due.id returning o.id,o.kind,o.provider_id
  )
  select c.id, private.sponti_slack_text(c.kind,c.provider_id) from claimed c;
end $$;

-- Jede Minute statt alle 5, damit neue Anmeldungen schnell ankommen (ohne Vormerkung passiert nichts).
select cron.schedule('sponti-slack-messages','* * * * *','select private.dispatch_sponti_slack();');
