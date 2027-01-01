-- 1) Ändert ein Kunde seine bestätigte E-Mail-Adresse, wandern seine Buchungen mit.
--    Kundenkonto, Stornieren, Bewerten und künftige Mails ordnen Buchungen über guest_email zu.
-- 2) Wöchentliche Kurstipps beachten auch Regionen, Wochentage und Tageszeiten aus dem Kundenkonto.
--    Nichts ausgewählt = keine Einschränkung. Ausgangsort und Umkreis werden nicht ausgewertet (keine Koordinaten).

create table if not exists private.sponti_booking_email_changes(
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.course_checkout_bookings(id) on delete cascade,
  user_id uuid not null,
  old_email text not null,
  new_email text not null,
  changed_at timestamptz not null default now()
);
create index if not exists sponti_booking_email_changes_booking_idx on private.sponti_booking_email_changes(booking_id);
alter table private.sponti_booking_email_changes enable row level security;
revoke all on private.sponti_booking_email_changes from public,anon,authenticated;

create or replace function private.sponti_move_bookings_to_new_email()
returns trigger language plpgsql security definer set search_path to '' as $fn$
declare b record; v_old text:=lower(btrim(old.email)); v_new text:=lower(btrim(new.email));
begin
  for b in select id,guest_email from public.course_checkout_bookings
           where lower(btrim(guest_email))=v_old for update loop
    begin
      update public.course_checkout_bookings set guest_email=v_new where id=b.id;
    exception when unique_violation then
      -- Derselbe Kurs ist schon mit der neuen Adresse gebucht: beide Buchungen behalten.
      update public.course_checkout_bookings set guest_email=v_new,duplicate_guard_enabled=false where id=b.id;
    end;
    insert into private.sponti_booking_email_changes(booking_id,user_id,old_email,new_email)
    values(b.id,new.id,b.guest_email,v_new);
    update private.customer_email_outbox set recipient_email=v_new
     where booking_id=b.id and status='pending' and lower(btrim(recipient_email))=v_old;
  end loop;
  return null;
exception when others then
  -- Der Adresswechsel selbst darf daran nie scheitern.
  raise warning 'sponti_move_bookings_to_new_email: % (%)',sqlerrm,sqlstate;
  return null;
end $fn$;
revoke all on function private.sponti_move_bookings_to_new_email() from public,anon,authenticated;

drop trigger if exists sponti_move_bookings_to_new_email on auth.users;
create trigger sponti_move_bookings_to_new_email after update of email on auth.users
for each row when (old.email is not null and new.email is not null
  and lower(btrim(old.email)) is distinct from lower(btrim(new.email))
  and old.email_confirmed_at is not null and new.email_confirmed_at is not null)
execute function private.sponti_move_bookings_to_new_email();

create or replace function private.sponti_course_fits_preferences(p_user_id uuid,p_region text,p_starts_at timestamptz)
returns boolean language sql stable security definer set search_path to '' as $fn$
  select coalesce((
    select (cardinality(r.regions)=0 or 'schweiz'=any(r.regions) or coalesce(p_region,'andere')=any(r.regions))
       and (cardinality(r.days)=0
            or (array['mo','di','mi','do','fr','sa','so'])[extract(isodow from p_starts_at at time zone 'Europe/Zurich')::int]=any(r.days))
       and (cardinality(r.times)=0
            or case when extract(hour from p_starts_at at time zone 'Europe/Zurich')<12 then 'morning'
                    when extract(hour from p_starts_at at time zone 'Europe/Zurich')<18 then 'afternoon'
                    else 'evening' end=any(r.times))
    from (select case when cardinality(coalesce(cp.regions,'{}'))>0 then cp.regions
                      when coalesce(cp.region,'')<>'' then array[cp.region] else '{}'::text[] end as regions,
                 coalesce(cp.preferred_days,'{}') as days,
                 coalesce(cp.preferred_times,'{}') as times
          from public.customer_preferences cp where cp.user_id=p_user_id) r
  ),true);
$fn$;
revoke all on function private.sponti_course_fits_preferences(uuid,text,timestamptz) from public,anon,authenticated;

do $mig$
declare f record; d text; n text; a text:='NOT private.provider_hidden(c.provider_id)';
begin
  for f in select * from (values
      ('private.queue_sponti_weekly_marketing()'::regprocedure,'m.user_id'),
      ('public.sponti_weekly_marketing_payload(uuid)'::regprocedure,'p_user_id')) v(fn,uid) loop
    d:=pg_get_functiondef(f.fn);
    if position('sponti_course_fits_preferences' in d)>0 then continue; end if;
    n:=replace(d,a,a||' AND private.sponti_course_fits_preferences('||f.uid||',c.region,c.starts_at)');
    if length(n)-length(d)<>length(' AND private.sponti_course_fits_preferences('||f.uid||',c.region,c.starts_at)') then
      raise exception 'Kurstipps-Funktion % hat sich geändert',f.fn;
    end if;
    execute n;
  end loop;
end $mig$;
