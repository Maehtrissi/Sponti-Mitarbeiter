-- Startkantone: Solothurn als Region in den Kundeneinstellungen zulassen (Schwyz war schon erlaubt).
alter table public.customer_preferences drop constraint customer_preferences_region_check;
alter table public.customer_preferences add constraint customer_preferences_region_check
 check (region in ('','zug','zuerich','luzern','aargau','schwyz','solothurn','andere'));

-- Nur die Liste der erlaubten Regionen in der bestehenden Funktion ergänzen; Rechte bleiben erhalten.
do $$
declare def text := pg_get_functiondef('public.save_course_preferences(jsonb)'::regprocedure);
begin
 if position('''solothurn''' in def)=0 then
  if position('''aargau'',''andere''' in def)=0 then raise exception 'Regionsliste nicht gefunden';end if;
  execute replace(def,'''aargau'',''andere''','''aargau'',''solothurn'',''andere''');
 end if;
end $$;
