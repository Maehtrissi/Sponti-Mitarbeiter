-- CRM: archivierte Kurse endgültig löschen – aber nur ohne Buchungen/Anfragen (Belege müssen bleiben).
create or replace function public.crm_delete_archived_course(p_course_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare c record;
begin
  if not coalesce(public.crm_is_employee(),false) then raise insufficient_privilege using message='Nicht berechtigt.'; end if;
  select id,title,archived_at into c from public.courses where id=p_course_id for update;
  if c.id is null then raise exception 'Kurs nicht gefunden.'; end if;
  if c.archived_at is null then raise exception 'Nur archivierte Kurse können endgültig gelöscht werden.'; end if;
  if exists(select 1 from public.course_checkout_bookings where course_id=p_course_id)
     or exists(select 1 from public.bookings where course_id=p_course_id)
     or exists(select 1 from public.guest_course_requests where course_id=p_course_id) then
    return jsonb_build_object('deleted',false,'reason','bookings');
  end if;
  delete from public.courses where id=p_course_id;
  return jsonb_build_object('deleted',true);
end $$;
revoke all on function public.crm_delete_archived_course(uuid) from public, anon;
grant execute on function public.crm_delete_archived_course(uuid) to authenticated;
