-- «Beliebte Kurse» auf der Startseite: Mitarbeiter legen im CRM fest, welche Kurse zuerst erscheinen.
alter table public.courses add column if not exists featured_rank smallint
  check (featured_rank between 1 and 99);
grant select (featured_rank) on public.courses to anon, authenticated;

create or replace function public.crm_set_course_featured(p_course_id uuid, p_rank smallint)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.crm_is_employee() then raise exception 'CRM access required' using errcode='42501'; end if;
  if p_rank is not null and (p_rank < 1 or p_rank > 99) then raise exception 'Position muss zwischen 1 und 99 liegen.'; end if;
  update public.courses set featured_rank = p_rank where id = p_course_id;
  if not found then raise exception 'Kurs nicht gefunden.'; end if;
end $$;
revoke all on function public.crm_set_course_featured(uuid, smallint) from public, anon;
grant execute on function public.crm_set_course_featured(uuid, smallint) to authenticated;
notify pgrst, 'reload schema';
