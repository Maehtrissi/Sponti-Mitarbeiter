-- Lücken bei Absagen durch den Kursanbieter, 29.12.2026.
-- 1. Gratisbuchungen werden bei einer Kursabsage mitstorniert (blieben vorher «Bestätigt»).
-- 2. Wer genau während der Absage bezahlt, bekommt das Geld zurück und die Absage-Mail statt einer Bestätigung.
-- 3. Der Anbieter bekommt auch bei «Termin absagen» (nicht nur beim Löschen) eine Bestätigung, mit der richtigen Zahl
--    Buchungen. Für vergangene Kurse gibt es keine Absage-Mail mehr.
-- 4. Wird ein Kurs nach einer zurückgenommenen Absage erneut abgesagt, geht die Kundenmail raus.
-- 5. Ist Stripe beim Anbieter vorübergehend nicht bereit, sagt eine Kursänderung den Kurs nicht mehr ab.

create or replace function private.sponti_queue_auto_refunds()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare n integer; v_free uuid[]; v_seats integer;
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
  -- Gratisbuchungen: nichts zu erstatten, direkt stornieren und Plätze freigeben. Die Absage-Mail ist schon eingereiht.
  with x as (
    update public.course_checkout_bookings set booking_status='cancelled'
    where course_id=new.id and booking_status='confirmed' and payment_status='not_required'
    returning id,quantity
  ) select array_agg(id),coalesce(sum(quantity),0) into v_free,v_seats from x;
  if v_free is not null then
    update public.courses set seats=seats+v_seats where id=new.id;
    -- Keine Einzelmail pro Buchung an den Anbieter, die Absage-Bestätigung reicht.
    update private.provider_event_email_outbox set status='cancelled',last_error='Kurs abgesagt'
    where kind='booking_cancelled' and booking_id=any(v_free) and status='pending';
  end if;
  return null;
end $function$;

-- Zahlung trifft ein, nachdem der Kurs abgesagt wurde.
create or replace function private.sponti_paid_after_course_cancel()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare c record;
begin
  -- Kurszeile sperren: eine gleichzeitig laufende Absage ist danach sichtbar (oder sieht umgekehrt diese Buchung).
  select id,status,archived_at,starts_at,cancelled_at into c from public.courses where id=new.course_id for no key update;
  if not found or (c.status='published' and c.archived_at is null) or c.starts_at<=now()
     or not (new.payout_mode='stripe_split' or c.cancelled_at is not null)
     or exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=new.course_id) then
    return null;
  end if;
  update public.courses set cancelled_at=now() where id=c.id and cancelled_at is null;
  if new.guest_email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    insert into private.customer_email_outbox(booking_id,course_id,recipient_email,kind,event_key,scheduled_at)
    values(new.id,new.course_id,lower(trim(new.guest_email)),'course_cancelled','customer:course_cancelled:'||new.id,now()+interval '30 minutes')
    on conflict(event_key) do nothing;
  end if;
  insert into private.sponti_auto_refunds(booking_id,course_id) values(new.id,new.course_id) on conflict(booking_id) do nothing;
  perform private.dispatch_sponti_auto_refunds();
  return null;
end $function$;
revoke all on function private.sponti_paid_after_course_cancel() from public;

create or replace trigger sponti_paid_after_course_cancel
after update of booking_status,payment_status on public.course_checkout_bookings
for each row when (new.booking_status='confirmed' and new.payment_status='paid' and new.total_chf>0
  and (old.booking_status is distinct from 'confirmed' or old.payment_status is distinct from 'paid'))
execute function private.sponti_paid_after_course_cancel();

create or replace function private.capture_provider_course_cancel_mail()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
 if old.archived_at is null and old.status='published' and (new.archived_at is not null or new.status<>'published')
  and new.starts_at>now()
  and exists(select 1 from public.course_checkout_bookings b
             where b.course_id=new.id and b.booking_status='confirmed' and b.payment_status in ('paid','not_required'))
  and private.provider_mail_eligible(new.provider_id,new.id)
 then
  insert into private.provider_event_email_outbox(kind,event_key,provider_id,course_id)
  values('course_cancelled','course_cancelled:'||new.id||':'||floor(extract(epoch from now()))::bigint,new.provider_id,new.id)
  on conflict(event_key) do nothing;
 end if;
 return new;
end $function$;

create or replace trigger provider_event_course_trigger
after update of status,archived_at on public.courses
for each row execute function private.capture_provider_course_cancel_mail();

do $m$
declare d text; n text;
begin
  d:=pg_get_functiondef('private.customer_course_change_email_events()'::regprocedure);
  n:=regexp_replace(d,'(\[\^\[:space:\]@\]\+\$'')\s+ON CONFLICT\(event_key\) DO NOTHING;(\s+UPDATE private\.customer_email_outbox SET status=''cancelled'',last_error=''Course no longer available'')',
    E'\\1\n  ON CONFLICT(event_key) DO UPDATE SET status=''pending'',last_error=NULL,attempts=0,first_attempt_at=NULL,next_attempt_at=now(),scheduled_at=EXCLUDED.scheduled_at\n   WHERE private.customer_email_outbox.status=''cancelled'';\\2');
  if n=d then raise exception 'customer_course_change_email_events unverändert'; end if;
  execute n;

  -- Nach der Rückerstattung ist keine Buchung mehr «confirmed»: die mit dieser Absage informierten Buchungen zählen.
  d:=pg_get_functiondef('public.claim_provider_event_emails()'::regprocedure);
  n:=replace(d,'    vars:=vars||jsonb_build_object(''BOOKING_COUNT''',
$r$    IF job.kind='course_cancelled' THEN
      SELECT count(*),coalesce(sum(bb.quantity),0) INTO count_bookings,seats_count
      FROM public.course_checkout_bookings bb
      WHERE bb.course_id=c.id AND EXISTS(SELECT 1 FROM private.customer_email_outbox o
        WHERE o.booking_id=bb.id AND o.kind='course_cancelled' AND o.status<>'cancelled' AND o.scheduled_at>=job.created_at);
    END IF;
    vars:=vars||jsonb_build_object('BOOKING_COUNT'$r$);
  if n=d then raise exception 'claim_provider_event_emails unverändert'; end if;
  execute n;

  -- Keine Buchungsbestätigung für einen abgesagten Kurs.
  d:=pg_get_functiondef('private.sponti_send_paid_booking_confirmation()'::regprocedure);
  n:=replace(d,E' then\n  select token into secret',
$r$
 and (exists(select 1 from public.courses c where c.id=new.course_id and c.status='published' and c.archived_at is null)
   or exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=new.course_id)
   or not exists(select 1 from private.sponti_auto_refunds r where r.booking_id=new.id))
 then
  select token into secret$r$);
  if n=d then raise exception 'sponti_send_paid_booking_confirmation unverändert'; end if;
  execute n;

  d:=pg_get_functiondef('private.sync_provider_course_to_public()'::regprocedure);
  n:=replace(d,'   private.sponti_provider_live_ready(v_provider_id);',
$r$   (private.sponti_provider_live_ready(v_provider_id)
    or exists(select 1 from public.courses c where c.id=new.id and c.status='published' and c.archived_at is null));$r$);
  if n=d then raise exception 'sync_provider_course_to_public unverändert'; end if;
  execute n;
end $m$;
