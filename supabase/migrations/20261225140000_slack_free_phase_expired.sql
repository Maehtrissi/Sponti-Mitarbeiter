-- Slack-Meldung an Luca und David, sobald bei einem Anbieter die 2 Gratismonate abgelaufen sind.
-- Pro Anbieter genau eine Meldung. Versand: Edge Function sponti-slack-notify (Secret SLACK_WEBHOOK_URL).
create table if not exists private.sponti_slack_outbox(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('test','free_phase_expired')),
  event_key text not null unique,
  provider_id uuid references public."Kursanbieter"(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sent','cancelled')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
alter table private.sponti_slack_outbox enable row level security;
revoke all on private.sponti_slack_outbox from public, anon, authenticated;

create or replace function private.queue_sponti_slack_messages() returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  insert into private.sponti_slack_outbox(kind,event_key,provider_id)
  select 'free_phase_expired','free_phase_expired:'||p.id,p.id from public."Kursanbieter" p
  where p.crm_status='Live' and p.archived_at is null and p.live_at+interval '2 months'<=now()
    and p.free_phase_ends_at is null and p.tariff_accepted_at is null
  on conflict(event_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Gibt fällige Meldungen mit fertigem Text zurück und sperrt sie 10 Minuten.
-- Hat sich der Anbieter inzwischen erledigt (beendet, zugestimmt, nicht mehr live), entfällt die Meldung.
create or replace function public.claim_sponti_slack_messages()
returns table(id uuid, message text) language plpgsql security definer set search_path='' as $$
begin
  update private.sponti_slack_outbox o set status='cancelled'
  where o.status='pending' and o.kind='free_phase_expired' and not exists(
    select 1 from public."Kursanbieter" p where p.id=o.provider_id and p.crm_status='Live' and p.archived_at is null
      and p.free_phase_ends_at is null and p.tariff_accepted_at is null);
  return query
  with due as (
    select o.id from private.sponti_slack_outbox o
    where o.status='pending' and o.next_attempt_at<=now()
    order by o.created_at limit 20 for update skip locked
  ), claimed as (
    update private.sponti_slack_outbox o set attempts=o.attempts+1,next_attempt_at=now()+interval '10 minutes'
    from due where o.id=due.id returning o.id,o.kind,o.provider_id
  )
  select c.id, case c.kind
    when 'test' then ':white_check_mark: Slack ist mit Sponti verbunden. Hier meldet sich Sponti, sobald bei einem Anbieter die 2 Gratismonate abgelaufen sind.'
    else ':hourglass_flowing_sand: *2 Gratismonate abgelaufen: '
      ||replace(replace(replace(coalesce(nullif(trim(p.company),''),'Anbieter ohne Namen'),'&','&amp;'),'<','&lt;'),'>','&gt;')||'*'||E'\n'
      ||'Live seit '||to_char(p.live_at at time zone 'Europe/Zurich','DD.MM.YYYY')||'. Die Gratisphase läuft weiter, bis ihr sie beendet.'||E'\n'
      ||'Zum Beenden im <https://maehtrissi.github.io/Sponti-Mitarbeiter/|CRM> den Anbieter öffnen und «Gratisphase beenden» drücken.'
    end
  from claimed c left join public."Kursanbieter" p on p.id=c.provider_id;
end $$;

create or replace function public.finish_sponti_slack_message(p_id uuid, p_error text default null)
returns void language sql security definer set search_path='' as $$
  update private.sponti_slack_outbox set
    status=case when p_error is null then 'sent' else status end,
    sent_at=case when p_error is null then now() else sent_at end,
    last_error=p_error,
    next_attempt_at=case when p_error is null then next_attempt_at else now()+least(interval '6 hours',interval '10 minutes'*attempts) end
  where id=p_id and status='pending';
$$;
revoke all on function public.claim_sponti_slack_messages(), public.finish_sponti_slack_message(uuid,text) from public, anon, authenticated;
grant execute on function public.claim_sponti_slack_messages(), public.finish_sponti_slack_message(uuid,text) to service_role;

create or replace function private.dispatch_sponti_slack() returns bigint
language plpgsql security definer set search_path='' as $$
declare rid bigint; token text;
begin
  perform private.queue_sponti_slack_messages();
  if not exists(select 1 from private.sponti_slack_outbox where status='pending' and next_attempt_at<=now()) then return null; end if;
  select decrypted_secret into token from vault.decrypted_secrets where name='welcome_worker_token' limit 1;
  if token is null then raise warning 'Slack worker credential not available'; return null; end if;
  select net.http_post(
    url:='https://ehifskiigrfpxeiruyxr.supabase.co/functions/v1/sponti-slack-notify',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
    body:='{}'::jsonb,timeout_milliseconds:=60000
  ) into rid;
  return rid;
end $$;
revoke all on function private.queue_sponti_slack_messages(), private.dispatch_sponti_slack() from public, anon, authenticated;

-- Testmeldung: geht automatisch raus, sobald das Secret eingetragen ist.
insert into private.sponti_slack_outbox(kind,event_key) values('test','test:1') on conflict(event_key) do nothing;
select cron.schedule('sponti-slack-messages','*/5 * * * *','select private.dispatch_sponti_slack();');
