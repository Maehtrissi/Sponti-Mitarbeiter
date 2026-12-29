-- Schnellfilter auf /kurse: Anbieter und CRM markieren Kurse als «Für Kinder» und «Zu zweit».
alter table public.courses
 add column for_kids boolean not null default false,
 add column for_two boolean not null default false;
alter table public.provider_courses
 add column for_kids boolean not null default false,
 add column for_two boolean not null default false;

-- Mitarbeitende haben nur Schreibrechte pro Spalte.
grant insert(for_kids,for_two),update(for_kids,for_two) on public.courses to authenticated;

-- Beide Abgleiche (CRM -> Anbieterkonto, Anbieterkonto -> Website) kennen die zwei Felder, alles andere bleibt wörtlich gleich.
do $do$
declare f text; g text;
begin
 f:=pg_get_functiondef('private.sync_crm_course_to_provider()'::regprocedure);
 g:=replace(f,'new.instructor,new.status)','new.instructor,new.for_kids,new.for_two,new.status)');
 g:=replace(g,'old.instructor,old.status)','old.instructor,old.for_kids,old.for_two,old.status)');
 g:=replace(g,'   active=case when','   for_kids=case when new.for_kids is distinct from old.for_kids then new.for_kids else pc.for_kids end,
   for_two=case when new.for_two is distinct from old.for_two then new.for_two else pc.for_two end,
   active=case when');
 if (length(g)-length(replace(g,'for_kids','')))/8<>7 then raise exception 'sync_crm_course_to_provider sieht anders aus als erwartet'; end if;
 execute g;

 f:=pg_get_functiondef('private.sync_provider_course_to_public()'::regprocedure);
 g:=replace(f,'accessibility,instructor,image_url,status','accessibility,instructor,for_kids,for_two,image_url,status');
 g:=replace(g,'coalesce(new.instructor,''''),','coalesce(new.instructor,''''),new.for_kids,new.for_two,');
 g:=replace(g,'instructor=excluded.instructor,','instructor=excluded.instructor,for_kids=excluded.for_kids,for_two=excluded.for_two,');
 if (length(g)-length(replace(g,'for_kids','')))/8<>4 then raise exception 'sync_provider_course_to_public sieht anders aus als erwartet'; end if;
 execute g;
end $do$;
