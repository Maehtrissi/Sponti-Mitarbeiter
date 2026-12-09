-- Automatische Vollrückerstattung, wenn ein Kurs abgesagt wird (Anbieter deaktiviert/löscht den Termin
-- oder Sponti archiviert ihn bzw. setzt ihn auf Entwurf), solange der Kurs noch nicht begonnen hat (reason course_cancelled).
-- Dieselbe Warteschlange nutzt auch das Kundenstorno (reason customer_cancelled, siehe 20261209150000_customer_self_cancel.sql).
--
-- Ablauf:
--  1. Kurs wird abgesagt -> courses.cancelled_at wird gesetzt (CRM zeigt «Storniert · Entwurf»),
--     jede bezahlte, bestätigte Buchung kommt in private.sponti_auto_refunds.
--  2. Die Absage-Mails an Kunden und Anbieter werden kurz zurückgehalten (max. 30 Minuten),
--     damit sie schon «Volle Rückerstattung» melden können.
--  3. pg_net ruft sofort die Edge Function sponti-auto-refund-worker auf (zusätzlich jede Minute per Cron).
--     Diese erstattet bei Stripe den vollen Betrag (Anbieteranteil und Sponti-Gebühr werden zurückgebucht)
--     und setzt die Buchung auf «refunded». Danach gehen die Mails sofort raus.
--  4. Klappt es nicht (z. B. Stripe-Fehler oder alte Buchung ohne Aufteilung), bleibt die Buchung im CRM unter
--     «Rückerstattung offen (Kurs abgesagt)» und kann wie bisher von Hand erstattet werden.

alter table public.courses add column if not exists cancelled_at timestamptz;
comment on column public.courses.cancelled_at is 'Zeitpunkt, zu dem ein Termin mit Buchungen abgesagt wurde (Anbieter oder Sponti). Wird beim erneuten Veröffentlichen geleert.';

create table if not exists private.sponti_auto_refunds(
  booking_id uuid primary key references public.course_checkout_bookings(id) on delete cascade,
  course_id uuid not null,
  reason text not null default 'course_cancelled' check (reason in ('course_cancelled','customer_cancelled')),
  status text not null default 'pending' check (status in ('pending','processing','done','failed','manual','skipped')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists sponti_auto_refunds_open_idx on private.sponti_auto_refunds(next_attempt_at) where status in ('pending','processing');
alter table private.sponti_auto_refunds enable row level security;
revoke all on private.sponti_auto_refunds from public, anon, authenticated;

-- 1a. Storno-Markierung am Kurs (BEFORE, damit sie im selben Update gesetzt wird).
create or replace function private.sponti_mark_course_cancelled() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if ((old.archived_at is null and new.archived_at is not null) or (old.status='published' and new.status<>'published'))
     and new.starts_at>now()
     and exists(select 1 from public.course_checkout_bookings b
                where b.course_id=new.id and b.booking_status='confirmed' and b.payment_status in ('paid','not_required')) then
    new.cancelled_at := now();
  elsif new.status='published' and new.archived_at is null then
    new.cancelled_at := null;
  end if;
  return new;
end $$;
drop trigger if exists sponti_mark_course_cancelled on public.courses;
create trigger sponti_mark_course_cancelled before update of status, archived_at on public.courses
  for each row execute function private.sponti_mark_course_cancelled();

-- Worker anstossen (gleiches Muster wie die Mail-Worker).
create or replace function private.dispatch_sponti_auto_refunds() returns bigint
language plpgsql security definer set search_path='' as $$
declare rid bigint; token text;
begin
  if not exists(select 1 from private.sponti_auto_refunds
    where status in ('pending','processing') and next_attempt_at<=now() and (lease_until is null or lease_until<now()))
  then return null; end if;
  select decrypted_secret into token from vault.decrypted_secrets where name='welcome_worker_token' limit 1;
  if token is null then raise warning 'Auto-refund worker credential not available'; return null; end if;
  select net.http_post(
    url:='https://ehifskiigrfpxeiruyxr.supabase.co/functions/v1/sponti-auto-refund-worker',
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),
    body:='{}'::jsonb,timeout_milliseconds:=60000
  ) into rid;
  return rid;
end $$;
revoke all on function private.dispatch_sponti_auto_refunds() from public, anon, authenticated;

-- 1b. Bezahlte Buchungen zur Rückerstattung vormerken, Absage-Mails kurz zurückhalten.
create or replace function private.sponti_queue_auto_refunds() returns trigger
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  if not (((old.archived_at is null and new.archived_at is not null) or (old.status='published' and new.status<>'published'))
          and new.starts_at>now()) then
    return null;
  end if;
  insert into private.sponti_auto_refunds(booking_id,course_id)
  select b.id,new.id from public.course_checkout_bookings b
  where b.course_id=new.id and b.booking_status='confirmed' and b.payment_status='paid' and b.total_chf>0
  on conflict(booking_id) do update set status='pending',attempts=0,next_attempt_at=now(),lease_until=null,last_error=null,updated_at=now()
    where private.sponti_auto_refunds.status in ('skipped') and private.sponti_auto_refunds.reason='course_cancelled';
  get diagnostics n = row_count;
  if n>0 then
    update private.customer_email_outbox set scheduled_at=greatest(scheduled_at,now()+interval '30 minutes')
    where kind='course_cancelled' and course_id=new.id and status='pending'
      and booking_id in (select booking_id from private.sponti_auto_refunds where course_id=new.id and status in ('pending','processing'));
    update private.provider_event_email_outbox set scheduled_at=greatest(scheduled_at,now()+interval '30 minutes')
    where kind='course_cancelled' and course_id=new.id and status='pending';
    perform private.dispatch_sponti_auto_refunds();
  end if;
  return null;
end $$;
drop trigger if exists sponti_queue_auto_refunds on public.courses;
-- Name beginnt mit «sponti_q…»: läuft nach customer_course_email_events und provider_event_course_trigger,
-- die Absage-Mails existieren also schon, wenn sie zurückgehalten werden.
create trigger sponti_queue_auto_refunds after update of status, archived_at on public.courses
  for each row execute function private.sponti_queue_auto_refunds();

-- Zurückgehaltene Mails freigeben (Kundenmail sofort, Anbietermail sobald alle Buchungen des Kurses fertig sind).
create or replace function private.sponti_release_cancel_mails(p_booking_id uuid, p_course_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  update private.customer_email_outbox set scheduled_at=now()
  where kind='course_cancelled' and booking_id=p_booking_id and status='pending' and scheduled_at>now();
  if not exists(select 1 from private.sponti_auto_refunds where course_id=p_course_id and status in ('pending','processing')) then
    update private.provider_event_email_outbox set scheduled_at=now()
    where kind='course_cancelled' and course_id=p_course_id and status='pending' and scheduled_at>now();
  end if;
end $$;
revoke all on function private.sponti_release_cancel_mails(uuid,uuid) from public, anon, authenticated;

-- 2. Worker holt sich offene Rückerstattungen.
create or replace function public.sponti_claim_auto_refunds() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; r record;
begin
  if auth.role()<>'service_role' then raise exception 'Not authorized' using errcode='42501'; end if;
  for r in update private.sponti_auto_refunds set status='failed',last_error=coalesce(last_error,'Zu viele Versuche'),lease_until=null,updated_at=now()
    where status in ('pending','processing') and attempts>=6 and (lease_until is null or lease_until<now())
    returning booking_id,course_id
  loop perform private.sponti_release_cancel_mails(r.booking_id,r.course_id); end loop;
  with candidates as (
    select booking_id from private.sponti_auto_refunds
    where status in ('pending','processing') and next_attempt_at<=now() and (lease_until is null or lease_until<now()) and attempts<6
    order by created_at,booking_id for update skip locked limit 10
  ), claimed as (
    update private.sponti_auto_refunds q set status='processing',attempts=attempts+1,lease_until=now()+interval '3 minutes',updated_at=now()
    from candidates c where q.booking_id=c.booking_id
    returning q.booking_id,q.course_id,q.attempts,q.reason
  ) select coalesce(jsonb_agg(to_jsonb(claimed)),'[]'::jsonb) into result from claimed;
  return result;
end $$;
revoke all on function public.sponti_claim_auto_refunds() from public, anon, authenticated;
grant execute on function public.sponti_claim_auto_refunds() to service_role;

-- 3. Ergebnis zurückmelden. p_outcome: refunded | retry | manual | skipped
create or replace function public.sponti_finish_auto_refund(p_booking_id uuid, p_outcome text, p_error text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare q record; b record;
begin
  if auth.role()<>'service_role' then raise exception 'Not authorized' using errcode='42501'; end if;
  select * into q from private.sponti_auto_refunds where booking_id=p_booking_id for update;
  if not found then return false; end if;
  if p_outcome='refunded' then
    select booking_status,payment_status into b from public.course_checkout_bookings where id=p_booking_id for update;
    if b.booking_status='confirmed' and b.payment_status='paid' then
      perform public.sponti_mark_booking_refunded(p_booking_id);
    elsif b.booking_status='cancelled' and b.payment_status='paid' then
      -- In der Zwischenzeit ohne Rückerstattung storniert, Stripe hat aber erstattet: Zahlungsstatus nachziehen.
      update public.course_checkout_bookings set booking_status='refunded',payment_status='refunded' where id=p_booking_id;
    end if;
    -- Bei Kursabsage keine zusätzliche «Buchung storniert»-Mail pro Teilnehmer an den Anbieter: er bekommt die Kursabsage-Mail.
    if q.reason='course_cancelled' then
      update private.provider_event_email_outbox set status='cancelled',last_error='Kurs abgesagt, automatische Rückerstattung'
      where kind='booking_cancelled' and booking_id=p_booking_id and status='pending';
    end if;
    update private.sponti_auto_refunds set status='done',lease_until=null,last_error=null,updated_at=now() where booking_id=p_booking_id;
  elsif p_outcome='retry' and q.attempts<6 then
    update private.sponti_auto_refunds set status='pending',lease_until=null,last_error=left(p_error,300),
      next_attempt_at=now()+make_interval(mins=>q.attempts*q.attempts),updated_at=now()
    where booking_id=p_booking_id;
    return true;
  elsif p_outcome in ('manual','skipped') then
    update private.sponti_auto_refunds set status=p_outcome,lease_until=null,last_error=left(p_error,300),updated_at=now() where booking_id=p_booking_id;
  else
    update private.sponti_auto_refunds set status='failed',lease_until=null,last_error=left(coalesce(p_error,'Fehlgeschlagen'),300),updated_at=now() where booking_id=p_booking_id;
  end if;
  perform private.sponti_release_cancel_mails(p_booking_id,q.course_id);
  return true;
end $$;
revoke all on function public.sponti_finish_auto_refund(uuid,text,text) from public, anon, authenticated;
grant execute on function public.sponti_finish_auto_refund(uuid,text,text) to service_role;

-- 4. CRM: Status der automatischen Rückerstattung pro Buchung lesen (nur Mitarbeitende).
create or replace function public.crm_auto_refund_status() returns table(booking_id uuid, reason text, status text, last_error text, updated_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
  if not public.crm_is_employee() then raise exception 'Nicht berechtigt'; end if;
  return query select a.booking_id,a.reason,a.status,a.last_error,a.updated_at from private.sponti_auto_refunds a;
end $$;
revoke all on function public.crm_auto_refund_status() from public, anon;
grant execute on function public.crm_auto_refund_status() to authenticated;

-- Sicherheitsnetz: jede Minute nachfassen (Wiederholungen nach Stripe-Fehlern).
select cron.schedule('sponti-auto-refunds','* * * * *','select private.dispatch_sponti_auto_refunds();');

-- Anbieter-Stornomail: Text passend zur automatischen Rückerstattung.
do $mig$
declare def text; a text; b text;
begin
  def := pg_get_functiondef('public.claim_provider_event_emails()'::regprocedure);
  a := $$'Der Betrag wurde dem Kunden zurückerstattet. Dein Anteil wird dir bei Stripe wieder abgezogen.'$$;
  b := $$'Der volle Betrag wurde dem Kunden automatisch zurückerstattet. Dein Anteil wird dir bei Stripe wieder abgezogen.'$$;
  if position(a in def)>0 then execute replace(def,a,b); end if;
end
$mig$;
