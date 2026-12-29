-- Verschiebungsmail an Kunden: altes Datum und alten Ort mitgeben, damit die Mail beides nennen kann.
-- Wird ein Kurs innert 2 Minuten mehrfach geändert, zählt der Stand vor der ersten Änderung.
-- Steht am Ende wieder der ursprüngliche Stand, geht keine Mail raus.
alter table private.customer_email_outbox
  add column if not exists previous_starts_at timestamptz,
  add column if not exists previous_venue text;

do $mig$
declare d text; n text;
begin
  d:=pg_get_functiondef('private.customer_course_change_email_events()'::regprocedure);
  n:=replace(d,$a$  UPDATE private.customer_email_outbox SET status='cancelled',last_error='Superseded by newer course change'
   WHERE course_id=new.id AND kind='course_changed' AND status='pending';
  INSERT INTO private.customer_email_outbox
   (booking_id,course_id,recipient_email,kind,event_key,scheduled_at)
  SELECT b.id,new.id,lower(trim(b.guest_email)),'course_changed',
   'customer:course_changed:'||b.id||':'||floor(extract(epoch from new.starts_at))::bigint||':'||md5(btrim(coalesce(new.venue,''))),
   now()+interval '2 minutes'
  FROM public.course_checkout_bookings b
  WHERE b.course_id=new.id$a$,$b$  INSERT INTO private.customer_email_outbox
   (booking_id,course_id,recipient_email,kind,event_key,scheduled_at,previous_starts_at,previous_venue)
  SELECT b.id,new.id,lower(trim(b.guest_email)),'course_changed',
   'customer:course_changed:'||b.id||':'||floor(extract(epoch from new.starts_at))::bigint||':'||md5(btrim(coalesce(new.venue,''))),
   now()+interval '2 minutes',coalesce(q.previous_starts_at,old.starts_at),
   CASE WHEN q.previous_starts_at IS NULL THEN old.venue ELSE q.previous_venue END
  FROM public.course_checkout_bookings b
  LEFT JOIN LATERAL (SELECT o.previous_starts_at,o.previous_venue FROM private.customer_email_outbox o
    WHERE o.booking_id=b.id AND o.kind='course_changed' AND o.status='pending'
    ORDER BY o.scheduled_at DESC LIMIT 1) q ON true
  WHERE (coalesce(q.previous_starts_at,old.starts_at) IS DISTINCT FROM new.starts_at
     OR btrim(coalesce(CASE WHEN q.previous_starts_at IS NULL THEN old.venue ELSE q.previous_venue END,'')) IS DISTINCT FROM btrim(coalesce(new.venue,'')))
   AND b.course_id=new.id$b$);
  if n=d then raise exception 'Mailversand-Trigger hat sich geändert (Teil 1)'; end if;
  d:=n;
  n:=replace(d,$a$SET status='pending',last_error=NULL,scheduled_at=EXCLUDED.scheduled_at
   WHERE private.customer_email_outbox.status='cancelled';$a$,$b$SET status='pending',last_error=NULL,scheduled_at=EXCLUDED.scheduled_at,
    previous_starts_at=EXCLUDED.previous_starts_at,previous_venue=EXCLUDED.previous_venue
   WHERE private.customer_email_outbox.status='cancelled';
  UPDATE private.customer_email_outbox SET status='cancelled',last_error='Superseded by newer course change'
   WHERE course_id=new.id AND kind='course_changed' AND status='pending'
    AND event_key<>'customer:course_changed:'||booking_id||':'||floor(extract(epoch from new.starts_at))::bigint||':'||md5(btrim(coalesce(new.venue,'')));$b$);
  if n=d then raise exception 'Mailversand-Trigger hat sich geändert (Teil 2)'; end if;
  execute n;

  d:=pg_get_functiondef('public.claim_customer_event_emails()'::regprocedure);
  n:=replace(d,'q.waitlist_id,q.user_id','q.waitlist_id,q.user_id,q.previous_starts_at,q.previous_venue');
  if n=d then raise exception 'claim_customer_event_emails hat sich geändert'; end if;
  execute n;
end $mig$;

-- Auch auslösen, wenn nur der Ort gespeichert wird.
drop trigger customer_course_email_events on public.courses;
create trigger customer_course_email_events after update of archived_at,status,starts_at,ends_at,venue on public.courses
  for each row execute function private.customer_course_change_email_events();
