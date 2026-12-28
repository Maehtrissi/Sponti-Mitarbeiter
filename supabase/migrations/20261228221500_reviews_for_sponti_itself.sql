-- Bewertungen gelten einem Kurs oder Sponti selbst.
alter table public.course_reviews
  add column if not exists subject text not null default 'course' check (subject in ('course','sponti'));

create or replace function public.submit_sponti_review(p_name text, p_review text, p_rating integer)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare rid uuid;
begin
  if length(btrim(coalesce(p_name,''))) not between 2 and 100 or length(btrim(coalesce(p_review,''))) not between 10 and 1500 then
    raise exception 'Bitte fülle alle Felder korrekt aus (Erfahrung: 10 bis 1500 Zeichen).';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Bitte wähle 1 bis 5 Sterne.'; end if;
  insert into public.course_reviews(name,course,review,rating,subject)
  values(btrim(p_name),'Sponti',btrim(p_review),p_rating,'sponti') returning id into rid;
  return jsonb_build_object('saved',true,'id',rid,'status','pending');
end $$;
revoke all on function public.submit_sponti_review(text,text,integer) from public;
grant execute on function public.submit_sponti_review(text,text,integer) to anon, authenticated, service_role;

-- Anbieter bekommen nur bei Kursbewertungen eine E-Mail.
create or replace trigger provider_event_review_trigger after insert on public.course_reviews
  for each row when (new.subject='course') execute function private.capture_provider_review_mail();
