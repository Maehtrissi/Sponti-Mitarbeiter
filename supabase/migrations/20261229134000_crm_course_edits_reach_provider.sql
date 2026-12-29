-- CRM-Änderungen an einem Kurs auch in die Kopie des Anbieters schreiben, 29.12.2026. Bereits angewendet.
-- Vorher blieb die Kopie (provider_courses) alt. Speicherte der Anbieter danach, gingen die CRM-Angaben verloren.
-- pg_trigger_depth()=0: nur direkte Änderungen (CRM), nicht das Übertragen vom Anbieter zum öffentlichen Kurs.

-- Verschiebt das CRM den Beginn, wandert das Ende mit (das CRM hat kein Feld für das Ende).
create function private.shift_course_end_with_start()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
 if new.starts_at is distinct from old.starts_at and new.ends_at is not null and new.ends_at=old.ends_at then
   new.ends_at := new.ends_at+(new.starts_at-old.starts_at);
 end if;
 return new;
end $function$;
revoke all on function private.shift_course_end_with_start() from public;
create trigger shift_course_end_with_start before update of starts_at on public.courses
for each row when (pg_trigger_depth()=0) execute function private.shift_course_end_with_start();

create function private.sync_crm_course_to_provider()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
 if (new.title,new.description,new.category,new.region,new.venue,new.starts_at,new.ends_at,new.price,new.booking_url,
     new.meeting_point,new.additional_info,new.accessibility,new.instructor,new.status)
    is not distinct from
    (old.title,old.description,old.category,old.region,old.venue,old.starts_at,old.ends_at,old.price,old.booking_url,
     old.meeting_point,old.additional_info,old.accessibility,old.instructor,old.status) then
   return null;
 end if;
 perform set_config('sponti.seat_sync','on',true);
 -- Nur Felder übernehmen, die sich gerade geändert haben.
 update public.provider_courses pc set
   title=case when new.title is distinct from old.title then new.title else pc.title end,
   description=case when new.description is distinct from old.description then coalesce(new.description,'') else pc.description end,
   category=case when new.category is distinct from old.category then
     case new.category when 'yoga-wellness' then 'Yoga & Meditation' when 'pilates-barre' then 'Pilates & Barre'
       when 'fitness-spinning' then 'Fitness & Spinning' when 'tanz-bewegung' then 'Tanz'
       when 'kunst-handwerk' then 'Töpfern & Kreatives' when 'kochen-geniessen' then 'Kochen & Geniessen'
       when 'fotografie-design' then 'Fotografie & Design' when 'natur-draussen' then 'Natur & Draussen'
       else coalesce(new.category,'') end
     else pc.category end,
   region=case when new.region is distinct from old.region then coalesce(new.region,'') else pc.region end,
   venue=case when new.venue is distinct from old.venue then new.venue else pc.venue end,
   starts_at=case when new.starts_at is distinct from old.starts_at then new.starts_at else pc.starts_at end,
   ends_at=case when new.ends_at is distinct from old.ends_at then new.ends_at else pc.ends_at end,
   price=case when new.price is distinct from old.price then new.price else pc.price end,
   booking_url=case when new.booking_url is distinct from old.booking_url then coalesce(new.booking_url,'') else pc.booking_url end,
   meeting_point=case when new.meeting_point is distinct from old.meeting_point then coalesce(new.meeting_point,'') else pc.meeting_point end,
   additional_info=case when new.additional_info is distinct from old.additional_info then coalesce(new.additional_info,'') else pc.additional_info end,
   accessibility=case when new.accessibility is distinct from old.accessibility then coalesce(new.accessibility,'') else pc.accessibility end,
   instructor=case when new.instructor is distinct from old.instructor then coalesce(new.instructor,'') else pc.instructor end,
   active=case when new.status is distinct from old.status then new.status='published' else pc.active end,
   updated_at=now()
 where pc.id=new.id
   and exists(select 1 from private.provider_accounts a where a.user_id=pc.provider_id and a.provider_id=new.provider_id);
 perform set_config('sponti.seat_sync','off',true);
 return null;
end $function$;
revoke all on function private.sync_crm_course_to_provider() from public;
create trigger sync_crm_course_to_provider after update on public.courses
for each row when (pg_trigger_depth()=0) execute function private.sync_crm_course_to_provider();

-- Die Prüfung «Termin in der Zukunft» gilt weiterhin für Eingaben des Anbieters, nicht für übernommene CRM-Werte.
create or replace trigger provider_course_future_date before insert or update of starts_at on public.provider_courses
for each row when (coalesce(current_setting('sponti.seat_sync',true),'off')<>'on')
execute function private.prevent_past_provider_course_date();

-- Bestehende Abweichungen einmalig angleichen (nur Termine; der öffentliche Kurs gilt).
do $$
begin
 perform set_config('sponti.seat_sync','on',true);
 update public.provider_courses pc set starts_at=c.starts_at,
   ends_at=case when pc.ends_at is null then null else pc.ends_at+(c.starts_at-pc.starts_at) end, updated_at=now()
 from public.courses c where c.id=pc.id and c.archived_at is null and c.starts_at is distinct from pc.starts_at;
 update public.courses c set ends_at=pc.ends_at from public.provider_courses pc
 where c.id=pc.id and c.archived_at is null and c.ends_at is distinct from pc.ends_at;
 perform set_config('sponti.seat_sync','off',true);
end $$;
