-- 1) Warteliste: Läuft ein reservierter Platz ungenutzt ab, brach die Funktion mit
--    'invalid input syntax for type uuid: "x"' ab. Der Platz blieb gesperrt und die nächste Person kam nie dran.
-- 2) Neue Mail an Kursanbieter 4 Tage vor dem Kurs: Stimmen alle Angaben? (Luca, 30.12.2026)

create or replace function private.sponti_waitlist_expire() returns integer
language plpgsql security definer set search_path to '' as $function$
declare r record; n integer := 0;
begin
  for r in select w.id, w.course_id, w.held_quantity, w.guest_email, w.offer_token
             from public.course_waitlist w
            where w.status = 'offered' and w.offer_expires_at <= now() for update skip locked loop
    update public.course_waitlist set status = 'expired', held_quantity = 0, updated_at = now() where id = r.id;
    if r.held_quantity > 0 then
      update public.courses set seats = seats + r.held_quantity where id = r.course_id;
    end if;
    if r.guest_email ~* '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
       and not exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=r.course_id) then
      insert into private.customer_email_outbox(course_id,waitlist_id,recipient_email,kind,event_key,scheduled_at)
      values(r.course_id, r.id, lower(trim(r.guest_email)), 'waitlist_expired',
             'customer:waitlist_expired:'||r.id||':'||coalesce(r.offer_token::text,'x'), now())
      on conflict(event_key) do nothing;
    end if;
    n := n + 1;
  end loop;
  update public.course_waitlist w set status = 'expired', updated_at = now()
    from public.courses c
   where c.id = w.course_id and w.status = 'waiting' and c.starts_at <= now() + interval '2 hours';
  return n;
end $function$;

alter table private.provider_event_email_outbox drop constraint provider_event_email_outbox_kind_check;
alter table private.provider_event_email_outbox add constraint provider_event_email_outbox_kind_check check (kind in
  ('booking','booking_cancelled','list_24h','list_3h','course_check','course_cancelled','review','account_live','free_phase_ending','free_phase_ended',
   'course_online','course_changed','waitlist_joined'));

-- course_check: 4 Tage vor dem ersten Kurs eines Tages, auch ohne Buchungen. Eine Mail pro Anbieter und Kurstag
-- mit allen Kursen dieses Tages. Kurse, die weniger als 4 Tage vorher veröffentlicht oder verschoben wurden, lösen keine aus.
create or replace function private.queue_provider_course_reminders() returns integer
language plpgsql security definer set search_path to '' as $function$
declare count_queued integer := 0;
begin
 -- Noch nicht verschickte Mail zu einem alten Termin verwerfen.
 update private.provider_event_email_outbox o
 set status='cancelled',last_error='Kurs verschoben',locked_until=null
 from public.courses c
 where c.id=o.course_id and o.kind in ('list_24h','list_3h') and o.status='pending'
   and o.event_key<>o.kind||':'||c.id||':'||floor(extract(epoch from c.starts_at))::bigint;

 with due as (
  select c.id,c.provider_id,c.starts_at,
    case when now()>=c.starts_at-interval '3 hours' then 'list_3h' else 'list_24h' end kind
  from public.courses c
  where c.status='published' and c.archived_at is null
    and c.starts_at between now()+interval '2 hours 45 minutes' and now()+interval '24 hours'
    and private.provider_mail_eligible(c.provider_id,c.id)
    and exists (select 1 from public.course_checkout_bookings b where b.course_id=c.id
      and b.booking_status='confirmed' and b.payment_status in ('paid','not_required'))
 ), queued as (
  insert into private.provider_event_email_outbox(kind,event_key,provider_id,course_id)
  select d.kind,d.kind||':'||d.id||':'||floor(extract(epoch from d.starts_at))::bigint,d.provider_id,d.id from due d
  on conflict (event_key) do nothing returning 1
 )
 select count(*) into count_queued from queued;

 insert into private.provider_event_email_outbox(kind,event_key,provider_id)
 select distinct 'course_check','course_check:'||c.provider_id||':'||to_char(c.starts_at at time zone 'Europe/Zurich','YYYY-MM-DD'),c.provider_id
 from public.courses c
 where c.status='published' and c.archived_at is null
   and c.starts_at between now()+interval '3 days 20 hours' and now()+interval '4 days'
   and private.provider_mail_eligible(c.provider_id,c.id)
   and coalesce((select l.published_at from private.provider_course_publish_log l where l.course_id=c.id),c.created_at)<c.starts_at-interval '4 days'
   and not exists (select 1 from private.provider_event_email_outbox o where o.course_id=c.id and o.kind='course_changed'
     and o.status<>'cancelled' and o.scheduled_at>=c.starts_at-interval '4 days')
 on conflict (event_key) do nothing;
 return count_queued;
end $function$;

-- claim_provider_event_emails: nur die nötigen Stellen ergänzen, der Rest bleibt unverändert.
do $migration$
declare d text; o text; pair text[];
begin
 d:=pg_get_functiondef('public.claim_provider_event_emails()'::regprocedure);
 foreach pair slice 1 in array array[
  ['(''account_live'',''free_phase_ending'',''free_phase_ended'',''course_online'')',
   '(''account_live'',''free_phase_ending'',''free_phase_ended'',''course_online'',''course_check'')'],
  ['  IF NOT coalesce(valid,false) THEN',
   '  IF job.kind=''course_check'' THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object(''id'',x.id,''title'',coalesce(x.title,''Kurs''),
      ''start'',to_char(x.starts_at AT TIME ZONE ''Europe/Zurich'',''DD.MM.YYYY HH24:MI'')||'' Uhr'',
      ''end'',case when x.ends_at>x.starts_at then to_char(x.ends_at AT TIME ZONE ''Europe/Zurich'',
        case when (x.ends_at AT TIME ZONE ''Europe/Zurich'')::date=(x.starts_at AT TIME ZONE ''Europe/Zurich'')::date then ''HH24:MI'' else ''DD.MM.YYYY HH24:MI'' end)||'' Uhr'' else '''' end,
      ''venue'',coalesce(x.venue,''''),''meeting_point'',btrim(coalesce(x.meeting_point,'''')),
      ''price'',case when coalesce(x.price,0)=0 then ''Kostenlos'' else ''CHF ''||to_char(x.price,''FM999999990.00'')||'' pro Platz'' end,
      ''free'',coalesce(x.seats,0),
      ''booked'',(SELECT coalesce(sum(bb.quantity),0) FROM public.course_checkout_bookings bb
        WHERE bb.course_id=x.id AND bb.booking_status=''confirmed'' AND bb.payment_status IN (''paid'',''not_required'')),
      ''has_description'',btrim(coalesce(x.description,''''))<>'''',''has_image'',btrim(coalesce(x.image_url,''''))<>'''') ORDER BY x.starts_at,x.id),''[]''::jsonb)
     INTO course_list
   FROM public.courses x
   WHERE x.provider_id=job.provider_id AND x.status=''published'' AND x.archived_at IS NULL AND x.starts_at>now()
     AND to_char(x.starts_at AT TIME ZONE ''Europe/Zurich'',''YYYY-MM-DD'')=split_part(job.event_key,'':'',3)
     AND private.provider_mail_eligible(job.provider_id,x.id);
   valid := valid AND jsonb_array_length(course_list)>0;
  END IF;
  IF NOT coalesce(valid,false) THEN'],
  ['  IF job.kind=''course_online'' THEN
    vars:=',
   '  IF job.kind IN (''course_online'',''course_check'') THEN
    vars:=']
 ] loop
  o:=d; d:=replace(d,pair[1],pair[2]);
  if length(d)-length(o)<>length(pair[2])-length(pair[1]) then
   raise exception 'claim_provider_event_emails: Stelle nicht genau einmal gefunden: %',left(pair[1],60);
  end if;
 end loop;
 execute d;
end $migration$;
