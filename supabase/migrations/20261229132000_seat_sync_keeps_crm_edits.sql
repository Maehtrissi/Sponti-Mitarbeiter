-- Buchungen ändern nur noch die freien Plätze, 29.12.2026. Bereits angewendet.
-- Vorher: Platzänderung in courses -> provider_courses.seats -> sync_provider_course_to_public schrieb den ganzen
-- Kurs aus der Kopie des Anbieters zurück. Im CRM geänderte Angaben (Datum, Titel, Status …) gingen so verloren.
-- Jetzt wird der Rückweg übersprungen, solange nur die Plätze übertragen werden. Die Bedingung steht im Trigger,
-- damit sie erhalten bleibt, wenn sync_provider_course_to_public neu angelegt wird.
create or replace function private.sync_booked_seats_to_provider()
returns trigger language plpgsql security definer set search_path to ''
as $function$
begin
 if new.seats is distinct from old.seats and exists(select 1 from public.provider_courses where id=new.id) then
   perform set_config('sponti.seat_sync','on',true);
   update public.provider_courses set seats=new.seats,updated_at=now()
   where id=new.id and seats is distinct from new.seats;
   perform set_config('sponti.seat_sync','off',true);
 end if;
 return new;
end $function$;

create or replace trigger sync_provider_course_to_public
after insert or delete or update on public.provider_courses
for each row when (coalesce(current_setting('sponti.seat_sync',true),'off')<>'on')
execute function private.sync_provider_course_to_public();
