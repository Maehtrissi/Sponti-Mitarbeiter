-- Teilnehmerlisten (24 Stunden und rund 3 Stunden vor dem Kurs) gehören neu zum Termin statt nur zum Kurs.
-- Vorher war der Schlüssel list_24h:<kurs>. Nach einer Verschiebung kam deshalb nie mehr eine Liste.
-- Neu: list_24h:<kurs>:<startzeit>. Pro Termin geht jede der beiden Listen weiterhin höchstens einmal raus.

-- Bereits erfasste Listen für Kurse im laufenden Versandfenster auf den neuen Schlüssel umstellen, damit nichts doppelt rausgeht.
update private.provider_event_email_outbox o
set event_key=o.kind||':'||c.id||':'||floor(extract(epoch from c.starts_at))::bigint
from public.courses c
where c.id=o.course_id and o.kind in ('list_24h','list_3h') and o.event_key=o.kind||':'||c.id
  and c.starts_at between now() and now()+interval '24 hours 15 minutes'
  and o.created_at>=c.starts_at-interval '24 hours 15 minutes';

create or replace function private.queue_provider_course_reminders()
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare count_queued integer := 0;
begin
 -- Noch nicht verschickte Liste zu einem alten Termin verwerfen.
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
 return count_queued;
end $function$;
