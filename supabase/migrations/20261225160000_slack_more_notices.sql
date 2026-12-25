-- Weitere Slack-Meldungen: Buchung, Storno/Rückerstattung, neuer Kurs, Zahlungsproblem, Website-Ausfall, Wochenüberblick.
-- Datenschutz: nie Namen, E-Mails oder Telefonnummern von Kunden. Details stehen im CRM.
-- Ablauf: Trigger -> private.slack_queue() -> Cron -> claim_sponti_slack_messages() -> private.sponti_slack_text().
-- Gibt sponti_slack_text null zurück, hat sich die Meldung erledigt und wird verworfen.
alter table private.sponti_slack_outbox drop constraint sponti_slack_outbox_kind_check;
alter table private.sponti_slack_outbox add column if not exists group_key text;
alter table private.sponti_slack_outbox add column if not exists payload jsonb not null default '[]'::jsonb;
create index if not exists sponti_slack_outbox_pending on private.sponti_slack_outbox(next_attempt_at) where status='pending';

-- Merkt eine Meldung vor. Gleiche Art und Gruppe innerhalb der Wartezeit werden zu einer Meldung zusammengefasst.
create or replace function private.slack_queue(p_kind text, p_group text, p_item text, p_wait interval default '0') returns void
language plpgsql security definer set search_path='' as $$
begin
  update private.sponti_slack_outbox set payload=payload||to_jsonb(p_item)
  where kind=p_kind and group_key=p_group and status='pending' and attempts=0 and not payload ? p_item;
  if found then return; end if;
  if exists(select 1 from private.sponti_slack_outbox where kind=p_kind and group_key=p_group and status='pending' and attempts=0) then return; end if;
  insert into private.sponti_slack_outbox(kind,event_key,group_key,payload,next_attempt_at)
  values(p_kind,p_kind||':'||p_group||':'||gen_random_uuid(),p_group,jsonb_build_array(p_item),now()+p_wait);
exception when others then
  -- Eine Slack-Meldung darf nie eine Buchung, Zahlung oder Kursänderung verhindern.
  raise warning 'Slack-Meldung % nicht vorgemerkt: %', p_kind, sqlerrm;
end $$;

create or replace function private.slack_on_booking() returns trigger
language plpgsql security definer set search_path='' as $$
declare was boolean := false; is_now boolean;
begin
  if exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=new.course_id) then return null; end if;
  is_now := new.booking_status='confirmed' and new.payment_status in ('paid','not_required');
  if tg_op='UPDATE' then
    was := old.booking_status='confirmed' and old.payment_status in ('paid','not_required');
    if was and new.booking_status in ('cancelled','refunded') then
      perform private.slack_queue('booking_cancelled',new.course_id::text,new.id::text,'2 minutes');
    elsif old.payment_status='pending' and new.payment_status='failed' then
      perform private.slack_queue('checkout_failed',new.id::text,new.id::text);
    end if;
  end if;
  if is_now and not was then perform private.slack_queue('booking_new',new.id::text,new.id::text); end if;
  return null;
end $$;
drop trigger if exists slack_booking on public.course_checkout_bookings;
create trigger slack_booking after insert or update of booking_status, payment_status on public.course_checkout_bookings
  for each row execute function private.slack_on_booking();

create or replace function private.slack_on_course() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status='published' and new.archived_at is null and new.starts_at>now()
     and (tg_op='INSERT' or old.status is distinct from 'published' or old.archived_at is not null)
     and not exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=new.id) then
    perform private.slack_queue('course_online',coalesce(new.provider_id::text,'ohne'),new.id::text,'5 minutes');
  end if;
  return null;
end $$;
drop trigger if exists slack_course on public.courses;
create trigger slack_course after insert or update of status, archived_at on public.courses
  for each row execute function private.slack_on_course();

create or replace function private.slack_on_refund_problem() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform private.slack_queue('refund_failed',new.booking_id::text,new.booking_id::text);
  return null;
end $$;
drop trigger if exists slack_refund_problem on private.sponti_auto_refunds;
create trigger slack_refund_problem after update of status on private.sponti_auto_refunds
  for each row when (new.status in ('failed','manual') and old.status is distinct from new.status) execute function private.slack_on_refund_problem();

create or replace function private.slack_on_billing_failed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform private.slack_queue('billing_failed',new.id::text,new.id::text);
  return null;
end $$;
drop trigger if exists slack_billing_failed on public."Kursanbieter";
create trigger slack_billing_failed after update of billing_status on public."Kursanbieter"
  for each row when (new.billing_status='payment_failed' and old.billing_status is distinct from new.billing_status) execute function private.slack_on_billing_failed();

create or replace function private.slack_on_payment_link_issue() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform private.slack_queue('payment_review',new.session_id,new.session_id);
  return null;
end $$;
drop trigger if exists slack_payment_review on private.payment_link_events;
create trigger slack_payment_review after insert on private.payment_link_events
  for each row when (new.status='needs_review') execute function private.slack_on_payment_link_issue();

create or replace function private.slack_when(t timestamptz) returns text language sql stable set search_path='' as $$
  select to_char(t at time zone 'Europe/Zurich','DD.MM.YYYY, HH24:MI')||' Uhr'
$$;

drop function private.sponti_slack_text(text,uuid);
create function private.sponti_slack_text(p_kind text, p_provider_id uuid, p_payload jsonb) returns text
language plpgsql stable security definer set search_path='' as $$
declare p public."Kursanbieter"; b public.course_checkout_bookings; c public.courses; name text; item text := p_payload->>0;
  n integer; seats integer; refunded integer; running integer; t text;
  crm constant text := '<https://maehtrissi.github.io/Sponti-Mitarbeiter/|CRM>';
begin
  if p_kind='test' then return ':white_check_mark: Slack ist mit Sponti verbunden.'; end if;
  if p_kind='text' then return item; end if;

  if p_kind in ('provider_signup','free_phase_expired','billing_failed') then
    select * into p from public."Kursanbieter" where id=coalesce(p_provider_id,item::uuid) and archived_at is null;
    if not found then return null; end if;
    name := coalesce(nullif(private.slack_escape(p.company),''),'Anbieter ohne Namen');
    if p_kind='provider_signup' then
      return ':wave: *Neuer Anbieter: '||name||'*'||E'\n'
        ||concat_ws(' · ',nullif(private.slack_escape(p.category),''),nullif(private.slack_escape(p.location),''))||E'\n'
        ||'Die Anfrage könnt ihr im '||crm||' prüfen und freischalten.';
    elsif p_kind='billing_failed' then
      return ':credit_card: *Zahlung fehlgeschlagen: Standard-Tarif von '||name||'*'||E'\n'
        ||'Stripe schickt dem Anbieter die Rechnung mit Zahlungslink. Die Kurse bleiben online.';
    end if;
    if p.crm_status is distinct from 'Live' or p.free_phase_ends_at is not null or p.tariff_accepted_at is not null then return null; end if;
    return ':hourglass_flowing_sand: *2 Gratismonate abgelaufen: '||name||'*'||E'\n'
      ||'Live seit '||to_char(p.live_at at time zone 'Europe/Zurich','DD.MM.YYYY')||'. Die Gratisphase läuft weiter, bis ihr sie beendet.'||E'\n'
      ||'Zum Beenden im '||crm||' den Anbieter öffnen und «Gratisphase beenden» drücken.';
  end if;

  if p_kind='payment_review' then
    return ':credit_card: *Zahlung ohne Buchung*'||E'\n'
      ||'Jemand hat über einen Zahlungslink bezahlt, die Zahlung liess sich aber keiner Buchung zuordnen. Bitte in Stripe prüfen.';
  end if;

  if p_kind='course_online' then
    with k as (
      select x.* from public.courses x where x.id in (select e::uuid from jsonb_array_elements_text(p_payload) e)
        and x.status='published' and x.archived_at is null
    ), g as (
      select k.title, count(*) termine, min(k.starts_at) erster, (array_agg(k.id order by k.starts_at))[1] kid,
        (array_agg(k.venue order by k.starts_at))[1] ort, (array_agg(k.price order by k.starts_at))[1] preis
      from k group by k.title order by min(k.starts_at)
    ), z as (
      select row_number() over (order by g.erster) nr, '<https://sponti-switzerland.ch/kurs.html?id='||g.kid||'|'||private.slack_escape(g.title)||'>'||E'\n'
        ||case when g.termine>1 then g.termine||' Termine, erster am ' else '' end||private.slack_when(g.erster)
        ||coalesce(' · '||nullif(private.slack_escape(g.ort),''),'')
        ||case when coalesce(g.preis,0)=0 then ' · kostenlos' else ' · CHF '||to_char(g.preis,'FM999990.00') end zeile from g
    )
    select count(*), string_agg(z.zeile,E'\n' order by z.nr) filter (where z.nr<=8) into n,t from z;
    if n=0 then return null; end if;
    select private.slack_escape(q.company) into name from public.courses x join public."Kursanbieter" q on q.id=x.provider_id where x.id=item::uuid;
    return ':sparkles: *'||case when n=1 then 'Neuer Kurs online' else n||' neue Kurse online' end||coalesce(' von '||nullif(name,''),'')||'*'||E'\n'
      ||t||case when n>8 then E'\nund '||(n-8)||' weitere' else '' end;
  end if;

  -- Ab hier geht es um Buchungen.
  select * into b from public.course_checkout_bookings where id=item::uuid;
  if not found then return null; end if;
  select * into c from public.courses where id=b.course_id;
  select private.slack_escape(q.company) into name from public."Kursanbieter" q where q.id=c.provider_id;
  t := private.slack_escape(c.title)||'*'||case when b.payment_reference like 'cs_test_%' then ' (Testzahlung)' else '' end||E'\n'||private.slack_when(c.starts_at);
  if p_kind='booking_new' then
    return ':tada: *Neue Buchung: '||t||' · '||b.quantity||case when b.quantity=1 then ' Platz' else ' Plätze' end
      ||case when b.total_chf>0 then ' · CHF '||to_char(b.total_chf,'FM999990.00') else ' · kostenlos' end
      ||coalesce(E'\nAnbieter: '||nullif(name,''),'');
  elsif p_kind='checkout_failed' then
    return ':credit_card: *Zahlung nicht abgeschlossen: '||t||' · CHF '||to_char(b.total_chf,'FM999990.00')||E'\n'
      ||'Die Zahlung wurde abgebrochen oder ist fehlgeschlagen. Der Platz ist wieder frei.';
  elsif p_kind='refund_failed' then
    if b.payment_status='refunded' then return null; end if;
    return ':rotating_light: *Rückerstattung fehlgeschlagen: '||t||' · CHF '||to_char(b.total_chf,'FM999990.00')||E'\n'
      ||'Bitte im '||crm||' bei den Buchungen prüfen und von Hand zurückerstatten.';
  elsif p_kind='booking_cancelled' then
    select count(*), sum(x.quantity), count(*) filter (where x.payment_status='refunded'),
      count(*) filter (where x.payment_status='paid' and r.status in ('pending','processing'))
      into n,seats,refunded,running
      from public.course_checkout_bookings x left join private.sponti_auto_refunds r on r.booking_id=x.id
      where x.id in (select e::uuid from jsonb_array_elements_text(p_payload) e);
    return ':x: *'||case when n=1 then 'Buchung storniert: ' else n||' Buchungen storniert: ' end||t
      ||' · '||seats||case when seats=1 then ' Platz' else ' Plätze' end||E'\n'
      ||concat_ws(' ',
        case when c.cancelled_at is not null then 'Der Kurs wurde abgesagt.' end,
        case when refunded=n then 'Der Betrag ist zurückerstattet.' when refunded>0 then refunded||' davon zurückerstattet.' end,
        case when running>0 then 'Die Rückerstattung läuft.' end,
        case when refunded=0 and running=0 then case when b.total_chf>0 then 'Ohne Rückerstattung.' else 'Es war eine kostenlose Buchung.' end end);
  end if;
  return null;
end $$;

create or replace function public.claim_sponti_slack_messages()
returns table(id uuid, message text) language plpgsql security definer set search_path='' as $$
declare o record; m text;
begin
  for o in select x.* from private.sponti_slack_outbox x where x.status='pending' and x.next_attempt_at<=now()
    order by x.created_at limit 20 for update skip locked
  loop
    begin
      m := private.sponti_slack_text(o.kind,o.provider_id,o.payload);
    exception when others then
      -- Eine fehlerhafte Meldung darf die anderen nicht blockieren.
      update private.sponti_slack_outbox y set attempts=y.attempts+1,last_error=left(sqlerrm,300),next_attempt_at=now()+interval '6 hours',
        status=case when y.attempts>=5 then 'cancelled' else y.status end where y.id=o.id;
      continue;
    end;
    if m is null then
      update private.sponti_slack_outbox y set status='cancelled' where y.id=o.id;
    else
      update private.sponti_slack_outbox y set attempts=y.attempts+1,next_attempt_at=now()+interval '10 minutes' where y.id=o.id;
      id := o.id; message := m; return next;
    end if;
  end loop;
end $$;

-- Website-Überwachung: jede Minute ein Abruf der Startseite. Meldung nach 3 Fehlern in Folge und wenn sie wieder da ist.
create table if not exists private.sponti_site_check(
  only_row boolean primary key default true check (only_row),
  request_id bigint, fails integer not null default 0, failing_since timestamptz, alerted boolean not null default false, last_problem text
);
alter table private.sponti_site_check enable row level security;
revoke all on private.sponti_site_check from public, anon, authenticated;
insert into private.sponti_site_check default values on conflict do nothing;

create or replace function private.check_sponti_site() returns void
language plpgsql security definer set search_path='' as $$
declare s private.sponti_site_check; r record; ok boolean; problem text; rid bigint;
begin
  select * into s from private.sponti_site_check for update;
  select status_code,content,timed_out,error_msg into r from net._http_response where id=s.request_id;
  if found then
    ok := coalesce(r.status_code=200 and r.content ilike '%sponti%',false);
    if ok then
      if s.alerted then
        perform private.slack_queue('text','site',':white_check_mark: *Die Website ist wieder erreichbar.*'||E'\n'
          ||'Sie war etwa '||greatest(1,round(extract(epoch from now()-s.failing_since)/60))||' Minuten weg.');
      end if;
      update private.sponti_site_check set fails=0,failing_since=null,alerted=false,last_problem=null;
    else
      problem := case when r.status_code is not null then 'Fehler '||r.status_code else 'keine Antwort' end;
      if s.fails+1>=3 and not s.alerted then
        perform private.slack_queue('text','site',':rotating_light: *Die Website ist nicht erreichbar* ('||problem||')'||E'\n'
          ||'<https://sponti-switzerland.ch/|sponti-switzerland.ch> antwortet seit '||to_char(coalesce(s.failing_since,now()) at time zone 'Europe/Zurich','HH24:MI')||' Uhr nicht richtig.');
      end if;
      update private.sponti_site_check set fails=s.fails+1,failing_since=coalesce(s.failing_since,now()),alerted=s.alerted or s.fails+1>=3,last_problem=problem;
    end if;
  end if;
  select net.http_get(url:='https://sponti-switzerland.ch/',headers:='{"User-Agent":"Sponti-Uptime"}'::jsonb,timeout_milliseconds:=20000) into rid;
  update private.sponti_site_check set request_id=rid;
end $$;

-- Wochenüberblick, Montag 8 Uhr Schweizer Zeit, für Montag bis Sonntag der Vorwoche.
create or replace function private.sponti_weekly_text(p_from timestamptz, p_to timestamptz) returns text
language plpgsql stable security definer set search_path='' as $$
declare bk integer; pl integer; um numeric; ko numeric; st integer; an integer; ku integer;
begin
  select count(*),coalesce(sum(b.quantity),0),coalesce(sum(b.total_chf) filter (where b.payment_status='paid'),0),coalesce(sum(b.commission_chf) filter (where b.payment_status='paid'),0)
    into bk,pl,um,ko from public.course_checkout_bookings b
    where b.created_at>=p_from and b.created_at<p_to and b.booking_status='confirmed' and coalesce(b.payment_reference,'') not like 'cs_test_%'
      and not exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=b.course_id);
  select coalesce(sum(jsonb_array_length(o.payload)),0) into st from private.sponti_slack_outbox o
    where o.kind='booking_cancelled' and o.created_at>=p_from and o.created_at<p_to;
  select count(*) into an from public."Kursanbieter" p where p.created_at>=p_from and p.created_at<p_to and p.archived_at is null;
  select count(*) into ku from private.provider_course_publish_log l join public.courses c on c.id=l.course_id
    where l.published_at>=p_from and l.published_at<p_to and c.status='published' and c.archived_at is null;
  return ':bar_chart: *Wochenüberblick '||to_char(p_from at time zone 'Europe/Zurich','DD.MM.')||' bis '||to_char((p_to-interval '1 hour') at time zone 'Europe/Zurich','DD.MM.YYYY')||'*'||E'\n'
    ||'• Buchungen: '||bk||' ('||pl||case when pl=1 then ' Platz)' else ' Plätze)' end||E'\n'
    ||'• Umsatz: CHF '||to_char(um,'FM9999990.00')||', davon Sponti-Anteil CHF '||to_char(ko,'FM9999990.00')||E'\n'
    ||'• Stornierungen: '||st||E'\n'||'• Neue Anbieter: '||an||E'\n'||'• Neue Kurstermine online: '||ku;
end $$;

create or replace function private.queue_sponti_weekly_slack() returns void
language plpgsql security definer set search_path='' as $$
declare lokal timestamp := now() at time zone 'Europe/Zurich'; mo timestamp := date_trunc('week',now() at time zone 'Europe/Zurich');
begin
  if extract(isodow from lokal)<>1 or extract(hour from lokal)<>8 then return; end if;
  insert into private.sponti_slack_outbox(kind,event_key,payload)
  values('text','weekly:'||to_char(mo,'YYYY-MM-DD'),jsonb_build_array(private.sponti_weekly_text((mo-interval '7 days') at time zone 'Europe/Zurich',mo at time zone 'Europe/Zurich')))
  on conflict(event_key) do nothing;
end $$;

revoke all on function private.slack_queue(text,text,text,interval), private.slack_on_booking(), private.slack_on_course(), private.slack_on_refund_problem(),
  private.slack_on_billing_failed(), private.slack_on_payment_link_issue(), private.slack_when(timestamptz), private.sponti_slack_text(text,uuid,jsonb),
  private.check_sponti_site(), private.sponti_weekly_text(timestamptz,timestamptz), private.queue_sponti_weekly_slack() from public, anon, authenticated;
select cron.schedule('sponti-site-check','* * * * *','select private.check_sponti_site();');
select cron.schedule('sponti-slack-weekly','5 * * * 1','select private.queue_sponti_weekly_slack();');
