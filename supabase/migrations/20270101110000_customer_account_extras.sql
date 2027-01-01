-- Kundenkonto: mehr Angaben pro Buchung, eigene Platzanfragen, Mails zu Favoriten (nur wer sie einschaltet),
-- und die Kursseite eines ausgebuchten Kurses (bisher unsichtbar, darum auch keine Platzanfrage möglich).

-- 1) Buchungen mit Kurs, Beleg-Angaben und nächstem Termin desselben Kurses -----------------------------
create or replace function private.sponti_course_bookable(c public.courses)
returns boolean language sql stable security definer set search_path to '' as $fn$
  select c.status='published' and c.archived_at is null and c.starts_at>now()
    and (c.provider_id is null or (private.provider_approved(c.provider_id) and not private.provider_hidden(c.provider_id)))
    and not exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=c.id);
$fn$;
revoke all on function private.sponti_course_bookable(public.courses) from public,anon,authenticated;

drop function if exists public.customer_bookings();
create function public.customer_bookings()
returns table(id uuid, course_title text, starts_at timestamptz, venue text, price numeric, quantity integer, status text,
  booked_at timestamptz, provider_name text, can_review boolean, reviewed boolean, moved boolean,
  course_id uuid, ends_at timestamptz, meeting_point text, guest_name text, total numeric, payment_status text,
  provider_id uuid, course_open boolean, next_course_id uuid, next_starts_at timestamptz)
language sql stable security definer set search_path to '' as $fn$
  select b.id, c.title, c.starts_at, c.venue, b.unit_price_chf, b.quantity,
         case
           when b.booking_status='confirmed' and b.payment_status='paid' and c.cancelled_at is not null then 'course_cancelled'
           when b.booking_status='confirmed' then 'confirmed'
           when b.booking_status='refunded' then 'refunded'
           when b.booking_status='cancelled' and b.payment_status='paid' then 'signed_off'
           else 'cancelled' end,
         b.created_at, coalesce(k.company,''),
         (b.booking_status='confirmed' and c.cancelled_at is null and b.payment_status in ('paid','not_required')
           and coalesce(c.ends_at, c.starts_at + interval '2 hours') < now() and r.booking_id is null),
         r.booking_id is not null,
         exists(select 1 from private.sponti_booking_moves m where m.booking_id=b.id),
         c.id, c.ends_at, c.meeting_point, b.guest_name, b.total_chf, b.payment_status,
         case when k.id is not null and k.archived_at is null and k.hidden_at is null and private.provider_approved(k.id) then k.id end,
         private.sponti_course_bookable(c), n.id, n.starts_at
  from auth.users u
  join public.course_checkout_bookings b on lower(btrim(b.guest_email)) = lower(btrim(u.email))
  join public.courses c on c.id = b.course_id
  left join public."Kursanbieter" k on k.id = c.provider_id
  left join private.course_review_bookings r on r.booking_id = b.id
  left join lateral (
    select x.id, x.starts_at from public.courses x
    where x.provider_id=c.provider_id and lower(btrim(x.title))=lower(btrim(c.title))
      and x.seats>0 and x.starts_at>now()+interval '2 hours' and private.sponti_course_bookable(x)
      and not exists(select 1 from public.course_checkout_bookings o where o.course_id=x.id
        and lower(btrim(o.guest_email))=lower(btrim(u.email)) and o.booking_status in ('confirmed','pending_payment'))
    order by x.starts_at, x.id limit 1) n on true
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and coalesce(u.is_anonymous, false) = false
    and (b.booking_status in ('confirmed','refunded')
         or b.payment_status in ('paid','refunded','not_required'))
  order by c.starts_at desc, b.id;
$fn$;
revoke all on function public.customer_bookings() from public,anon;
grant execute on function public.customer_bookings() to authenticated,service_role;

-- 2) Kursseite auch für ausgebuchte Kurse (die Leseregel der Tabelle zeigt nur Kurse mit freien Plätzen) ---
create or replace function public.sponti_course_page(p_course_id uuid)
returns jsonb language sql stable security definer set search_path to '' as $fn$
  select jsonb_build_object('id',c.id,'title',c.title,'description',c.description,'category',c.category,'region',c.region,
    'venue',c.venue,'starts_at',c.starts_at,'ends_at',c.ends_at,'price',c.price,'seats',c.seats,'instructor',c.instructor,
    'meeting_point',c.meeting_point,'additional_info',c.additional_info,'accessibility',c.accessibility,
    'payment_link',c.payment_link,'booking_url',c.booking_url,'image_url',c.image_url)
  from public.courses c where c.id=p_course_id and private.sponti_course_bookable(c);
$fn$;
revoke all on function public.sponti_course_page(uuid) from public;
grant execute on function public.sponti_course_page(uuid) to anon,authenticated,service_role;

-- 3) Eigene Platzanfragen --------------------------------------------------------------------------------
create or replace function public.customer_waitlist()
returns table(id uuid, course_id uuid, course_title text, starts_at timestamptz, venue text, quantity integer,
  status text, place integer, offer_token uuid, offer_expires_at timestamptz)
language sql stable security definer set search_path to '' as $fn$
  select w.id, c.id, c.title, c.starts_at, c.venue, case when w.status='offered' then w.held_quantity else w.quantity end, w.status,
    case when w.status='waiting' then (select count(*)::integer from public.course_waitlist x
      where x.course_id=w.course_id and x.status='waiting' and (x.created_at,x.id)<=(w.created_at,w.id)) end,
    case when w.status='offered' then w.offer_token end, w.offer_expires_at
  from auth.users u
  join public.course_waitlist w on lower(btrim(w.guest_email))=lower(btrim(u.email))
  join public.courses c on c.id=w.course_id
  where u.id=(select auth.uid()) and u.email_confirmed_at is not null and coalesce(u.is_anonymous,false)=false
    and private.sponti_course_bookable(c)
    and (w.status='waiting' or (w.status='offered' and w.offer_expires_at>now()))
  order by c.starts_at, w.id;
$fn$;
revoke all on function public.customer_waitlist() from public,anon;
grant execute on function public.customer_waitlist() to authenticated,service_role;

create or replace function public.customer_leave_waitlist(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $fn$
declare t uuid;
begin
  select w.leave_token into t from public.course_waitlist w join auth.users u on lower(btrim(w.guest_email))=lower(btrim(u.email))
   where w.id=p_id and u.id=(select auth.uid()) and u.email_confirmed_at is not null and coalesce(u.is_anonymous,false)=false;
  if t is null then return jsonb_build_object('ok',false,'message','Diese Platzanfrage ist nicht mehr aktiv.'); end if;
  return public.sponti_leave_waitlist(t);
end $fn$;
revoke all on function public.customer_leave_waitlist(uuid) from public,anon;
grant execute on function public.customer_leave_waitlist(uuid) to authenticated,service_role;

-- Neue E-Mail-Adresse: auch Platzanfragen wandern mit.
create or replace function private.sponti_move_waitlist_to_new_email()
returns trigger language plpgsql security definer set search_path to '' as $fn$
declare w record; v_old text:=lower(btrim(old.email)); v_new text:=lower(btrim(new.email));
begin
  for w in select id from public.course_waitlist where lower(btrim(guest_email))=v_old and status in ('waiting','offered') for update loop
    begin
      update public.course_waitlist set guest_email=v_new where id=w.id;
      update private.customer_email_outbox set recipient_email=v_new where waitlist_id=w.id and status='pending';
    exception when unique_violation then null; -- für diesen Kurs besteht mit der neuen Adresse schon eine Anfrage
    end;
  end loop;
  return null;
exception when others then
  raise warning 'sponti_move_waitlist_to_new_email: % (%)',sqlerrm,sqlstate;
  return null;
end $fn$;
revoke all on function private.sponti_move_waitlist_to_new_email() from public,anon,authenticated;
drop trigger if exists sponti_move_waitlist_to_new_email on auth.users;
create trigger sponti_move_waitlist_to_new_email after update of email on auth.users
for each row when (old.email is not null and new.email is not null
  and lower(btrim(old.email)) is distinct from lower(btrim(new.email))
  and old.email_confirmed_at is not null and new.email_confirmed_at is not null)
execute function private.sponti_move_waitlist_to_new_email();

-- 4) Mails zu Favoriten ----------------------------------------------------------------------------------
create table if not exists private.sponti_favorite_alerts(
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  consented_at timestamptz,
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  updated_at timestamptz not null default now()
);
alter table private.sponti_favorite_alerts enable row level security;
revoke all on private.sponti_favorite_alerts from public,anon,authenticated;

create or replace function public.sponti_favorite_alerts(p_enabled boolean default null)
returns boolean language plpgsql security definer set search_path to '' as $fn$
declare uid uuid:=auth.uid(); v boolean;
begin
  if uid is null or not exists(select 1 from auth.users u where u.id=uid and u.email_confirmed_at is not null and coalesce(u.is_anonymous,false)=false) then
    raise exception 'Anmeldung erforderlich' using errcode='42501';
  end if;
  if p_enabled is not null then
    insert into private.sponti_favorite_alerts(user_id,enabled,consented_at) values(uid,p_enabled,case when p_enabled then now() end)
    on conflict(user_id) do update set enabled=excluded.enabled,updated_at=now(),
      consented_at=case when excluded.enabled then coalesce(private.sponti_favorite_alerts.consented_at,now()) end;
  end if;
  select enabled into v from private.sponti_favorite_alerts where user_id=uid;
  return coalesce(v,false);
end $fn$;
revoke all on function public.sponti_favorite_alerts(boolean) from public,anon;
grant execute on function public.sponti_favorite_alerts(boolean) to authenticated,service_role;

create or replace function public.sponti_favorite_alerts_off(p_token uuid)
returns boolean language plpgsql security definer set search_path to '' as $fn$
begin
  update private.sponti_favorite_alerts set enabled=false,consented_at=null,updated_at=now() where unsubscribe_token=p_token;
  return found;
end $fn$;
revoke all on function public.sponti_favorite_alerts_off(uuid) from public;
grant execute on function public.sponti_favorite_alerts_off(uuid) to anon,authenticated,service_role;

alter table private.customer_email_outbox drop constraint if exists customer_email_outbox_kind_check;
alter table private.customer_email_outbox add constraint customer_email_outbox_kind_check check (kind = any (array[
  'reminder_24h','reminder_12h','details_2h','review_request','booking_cancelled','course_cancelled','refund_initiated',
  'availability_alert','waitlist_joined','waitlist_offer','course_changed','waitlist_expired','account_deleted','newsletter_subscribed',
  'favorite_low','favorite_new','favorite_moved']));

do $mig$
declare f regprocedure; d text; n text;
begin
  foreach f in array array['public.claim_customer_event_emails()'::regprocedure,'private.dispatch_customer_event_emails()'::regprocedure] loop
    d:=pg_get_functiondef(f);
    if position('favorite_low' in d)>0 then continue; end if;
    n:=replace(d,'''newsletter_subscribed'')','''newsletter_subscribed'',''favorite_low'',''favorite_new'',''favorite_moved'')');
    if n=d then raise exception 'Mail-Funktion % hat sich geändert',f; end if;
    execute n;
  end loop;
end $mig$;

-- Fast voll = noch 1 oder 2 Plätze. Neuer Termin = gleicher Anbieter und gleicher Kursname, oder der gemerkte Termin wurde verschoben.
create or replace function private.sponti_favorite_events()
returns trigger language plpgsql security definer set search_path to '' as $fn$
declare fresh boolean; low boolean:=false; moved boolean:=false; day text:=to_char(now() at time zone 'Europe/Zurich','YYYY-MM-DD');
begin
  fresh:=tg_op='INSERT';
  if tg_op='UPDATE' then
    fresh:=old.status is distinct from 'published' or old.archived_at is not null;
    low:=not fresh and old.seats>2 and new.seats between 1 and 2;
    moved:=not fresh and old.starts_at is distinct from new.starts_at;
  end if;
  if not (fresh or low or moved) then return null; end if;
  if new.starts_at<=now()+interval '2 hours' or not private.sponti_course_bookable(new) then return null; end if;

  insert into private.customer_email_outbox(course_id,user_id,recipient_email,kind,event_key,scheduled_at,previous_starts_at)
  select distinct on (e.key) new.id,u.id,lower(btrim(u.email)),e.kind,e.key,now()+interval '10 minutes',
    case when e.kind='favorite_moved' then coalesce((select o.previous_starts_at from private.customer_email_outbox o
      where o.user_id=u.id and o.course_id=new.id and o.kind='favorite_moved' and o.status='pending' order by o.created_at desc limit 1),old_start.v) end
  from public.course_favorites f
  join private.sponti_favorite_alerts a on a.user_id=f.user_id and a.enabled
  join auth.users u on u.id=f.user_id and u.email_confirmed_at is not null
  join public.courses fc on fc.id=f.course_id
  cross join lateral (select case when tg_op='UPDATE' then old.starts_at end as v) old_start
  cross join lateral (values
    ('favorite_low','customer:favorite_low:'||u.id||':'||new.id,low and f.course_id=new.id),
    ('favorite_moved','customer:favorite_moved:'||u.id||':'||new.id||':'||floor(extract(epoch from new.starts_at))::bigint,moved and f.course_id=new.id),
    ('favorite_new','customer:favorite_new:'||u.id||':'||coalesce(new.provider_id::text,'-')||':'||md5(lower(btrim(new.title)))||':'||day,
      fresh and f.course_id<>new.id and fc.provider_id=new.provider_id and lower(btrim(fc.title))=lower(btrim(new.title)))
  ) e(kind,key,hit)
  where e.hit and not exists(select 1 from public.course_checkout_bookings b where b.course_id=new.id
    and lower(btrim(b.guest_email))=lower(btrim(u.email)) and b.booking_status in ('confirmed','pending_payment'))
  on conflict(event_key) do update set status='pending',last_error=null,attempts=0,first_attempt_at=null,next_attempt_at=now(),
    scheduled_at=excluded.scheduled_at,recipient_email=excluded.recipient_email,course_id=excluded.course_id,previous_starts_at=excluded.previous_starts_at
    where private.customer_email_outbox.status='cancelled';
  return null;
exception when others then
  -- Eine Favoriten-Mail darf nie eine Buchung oder Kursänderung verhindern.
  raise warning 'sponti_favorite_events: % (%)',sqlerrm,sqlstate;
  return null;
end $fn$;
revoke all on function private.sponti_favorite_events() from public,anon,authenticated;
drop trigger if exists sponti_favorite_events on public.courses;
create trigger sponti_favorite_events after insert or update of seats,status,archived_at,starts_at on public.courses
for each row execute function private.sponti_favorite_events();

-- Inhalt kurz vor dem Versand nochmals prüfen; null = nicht mehr senden.
create or replace function public.sponti_favorite_mail_payload(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $fn$
declare q record; c public.courses; a record; dates jsonb;
begin
  if auth.role()<>'service_role' then raise exception 'Not authorized' using errcode='42501'; end if;
  select * into q from private.customer_email_outbox where id=p_id and kind in ('favorite_low','favorite_new','favorite_moved');
  if not found then return null; end if;
  select al.unsubscribe_token,lower(btrim(u.email)) as email,u.raw_user_meta_data->>'first_name' as first_name into a
  from private.sponti_favorite_alerts al join auth.users u on u.id=al.user_id
  where al.user_id=q.user_id and al.enabled and u.email_confirmed_at is not null;
  if not found then return null; end if;
  select * into c from public.courses where id=q.course_id;
  if not found or not private.sponti_course_bookable(c) or c.starts_at<=now()+interval '2 hours' then return null; end if;
  if exists(select 1 from public.course_checkout_bookings b where b.course_id=c.id and lower(btrim(b.guest_email))=a.email
    and b.booking_status in ('confirmed','pending_payment')) then return null; end if;
  if q.kind='favorite_low' and c.seats not between 1 and 2 then return null; end if;
  if q.kind='favorite_moved' and (q.previous_starts_at is null or q.previous_starts_at=c.starts_at
    or q.event_key not like '%:'||floor(extract(epoch from c.starts_at))::bigint) then return null; end if;
  if q.kind='favorite_new' then
    select jsonb_agg(jsonb_build_object('id',x.id,'starts_at',x.starts_at,'venue',x.venue,'seats',x.seats) order by x.starts_at) into dates
    from (select y.* from public.courses y where y.provider_id=c.provider_id and lower(btrim(y.title))=lower(btrim(c.title))
      and y.seats>0 and y.starts_at>now()+interval '2 hours' and private.sponti_course_bookable(y) order by y.starts_at limit 5) x;
    if dates is null then return null; end if;
  end if;
  return jsonb_build_object('kind',q.kind,'email',a.email,'first_name',coalesce(a.first_name,''),'token',a.unsubscribe_token,
    'id',c.id,'title',c.title,'starts_at',c.starts_at,'venue',c.venue,'price',c.price,'seats',c.seats,
    'previous_starts_at',q.previous_starts_at,'dates',coalesce(dates,'[]'::jsonb));
end $fn$;
revoke all on function public.sponti_favorite_mail_payload(uuid) from public,anon,authenticated;
grant execute on function public.sponti_favorite_mail_payload(uuid) to service_role;

notify pgrst,'reload schema';
