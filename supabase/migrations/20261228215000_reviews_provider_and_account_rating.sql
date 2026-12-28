-- Bewertungen: Kursanbieter zuordnen, Sterne im offenen Formular, Bewerten im Kundenkonto.
alter table public.course_reviews
  add column if not exists provider_id uuid references public."Kursanbieter"(id) on delete set null,
  add column if not exists provider_name text not null default '' check (length(provider_name) <= 150);
create index if not exists course_reviews_provider_id_idx on public.course_reviews(provider_id);

-- Gemeinsame Prüfung und Speicherung für Bewertungen zu einer echten Buchung.
create or replace function private.save_booking_review(p_booking uuid, p_rating integer, p_text text, p_name text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare b record; v_review uuid; v_name text; v_text text := btrim(coalesce(p_text,''));
begin
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Bitte wähle 1 bis 5 Sterne.'; end if;
  if length(v_text) < 10 then raise exception 'Bitte schreibe ein paar Worte (mindestens 10 Zeichen).'; end if;
  if length(v_text) > 1500 then raise exception 'Bitte kürze deinen Text auf höchstens 1500 Zeichen.'; end if;
  select bk.booking_status, bk.payment_status, bk.guest_name, c.id as course_id, c.title, c.starts_at, c.ends_at,
         c.provider_id, k.company into b
  from public.course_checkout_bookings bk join public.courses c on c.id=bk.course_id
  left join public."Kursanbieter" k on k.id=c.provider_id where bk.id=p_booking;
  if not found or b.booking_status<>'confirmed' or b.payment_status not in ('paid','not_required') then raise exception 'Für diese Buchung ist keine Bewertung möglich.'; end if;
  if coalesce(b.ends_at, b.starts_at + interval '2 hours') >= now() then raise exception 'Du kannst den Kurs nach dem Besuch bewerten.'; end if;
  if exists(select 1 from private.course_review_bookings where booking_id=p_booking) then raise exception 'Du hast diesen Kurs bereits bewertet. Danke!'; end if;
  v_name := left(btrim(coalesce(nullif(btrim(p_name),''), split_part(btrim(coalesce(b.guest_name,'')),' ',1))),80);
  if length(v_name) < 2 then v_name := 'Sponti-Kunde'; end if;
  insert into public.course_reviews(name, course, review, status, rating, course_id, provider_id, provider_name)
  values (v_name, left(b.title,150), v_text, 'pending', p_rating, b.course_id, b.provider_id, left(btrim(coalesce(b.company,'')),150))
  returning id into v_review;
  insert into private.course_review_bookings(booking_id, review_id) values (p_booking, v_review);
  return true;
end $$;
revoke all on function private.save_booking_review(uuid,integer,text,text) from public, anon, authenticated;

create or replace function public.sponti_submit_review(p_token text, p_rating integer, p_text text, p_name text)
returns boolean language plpgsql security definer set search_path to '' as $$
declare v_booking uuid := private.review_booking_for_token(p_token);
begin
  if v_booking is null then raise exception 'Dieser Bewertungslink ist ungültig oder abgelaufen.'; end if;
  return private.save_booking_review(v_booking, p_rating, p_text, p_name);
end $$;

-- Kundenkonto: nur eigene Buchungen (bestätigte E-Mail des Kontos), wie customer_bookings().
create or replace function public.customer_submit_review(p_booking_id uuid, p_rating integer, p_text text, p_name text)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not exists(
    select 1 from auth.users u join public.course_checkout_bookings b on lower(btrim(b.guest_email))=lower(btrim(u.email))
    where u.id=(select auth.uid()) and u.email_confirmed_at is not null and coalesce(u.is_anonymous,false)=false and b.id=p_booking_id
  ) then raise exception 'Diese Buchung gehört nicht zu deinem Konto.'; end if;
  return private.save_booking_review(p_booking_id, p_rating, p_text, p_name);
end $$;
revoke all on function public.customer_submit_review(uuid,integer,text,text) from public, anon;
grant execute on function public.customer_submit_review(uuid,integer,text,text) to authenticated;

drop function public.customer_bookings();
create function public.customer_bookings()
returns table(id uuid, course_title text, starts_at timestamptz, venue text, price numeric, quantity integer, status text,
              booked_at timestamptz, provider_name text, can_review boolean, reviewed boolean)
language sql stable security definer set search_path to '' as $$
  select b.id, c.title, c.starts_at, c.venue, b.unit_price_chf, b.quantity,
         case
           when b.booking_status='confirmed' then 'confirmed'
           when b.booking_status='refunded' then 'refunded'
           when b.booking_status='cancelled' and b.payment_status='paid' then 'signed_off'
           else 'cancelled' end,
         b.created_at, coalesce(k.company,''),
         (b.booking_status='confirmed' and b.payment_status in ('paid','not_required')
           and coalesce(c.ends_at, c.starts_at + interval '2 hours') < now() and r.booking_id is null),
         r.booking_id is not null
  from auth.users u
  join public.course_checkout_bookings b on lower(btrim(b.guest_email)) = lower(btrim(u.email))
  join public.courses c on c.id = b.course_id
  left join public."Kursanbieter" k on k.id = c.provider_id
  left join private.course_review_bookings r on r.booking_id = b.id
  where u.id = (select auth.uid())
    and u.email_confirmed_at is not null
    and coalesce(u.is_anonymous, false) = false
    and (b.booking_status in ('confirmed','refunded')
         or b.payment_status in ('paid','refunded','not_required'))
  order by c.starts_at desc, b.id;
$$;
revoke all on function public.customer_bookings() from public, anon;
grant execute on function public.customer_bookings() to authenticated, service_role;

-- Offenes Formular auf /erfahrungen. p_provider ist die öffentliche Anbieter-ID aus list_public_providers().
create function public.submit_course_review(p_name text, p_course text, p_review text, p_rating integer, p_provider uuid, p_provider_name text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare rid uuid; v_provider uuid; v_company text := btrim(coalesce(p_provider_name,''));
begin
  if length(btrim(coalesce(p_name,''))) not between 2 and 100 or length(btrim(coalesce(p_course,''))) not between 2 and 150 or length(btrim(coalesce(p_review,''))) not between 10 and 1500 then
    raise exception 'Bitte fülle alle Felder korrekt aus (Erfahrung: 10 bis 1500 Zeichen).';
  end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Bitte wähle 1 bis 5 Sterne.'; end if;
  if p_provider is not null then
    select l.company into v_company from public.list_public_providers() l where l.provider_id=p_provider limit 1;
    if not found then raise exception 'Dieser Kursanbieter ist nicht mehr verfügbar. Bitte lade die Seite neu.'; end if;
    v_company := left(btrim(v_company),150);
    select a.provider_id into v_provider from private.provider_accounts a where a.user_id=p_provider limit 1;
  end if;
  if length(v_company) not between 2 and 150 then raise exception 'Bitte gib den Kursanbieter an.'; end if;
  insert into public.course_reviews(name,course,review,rating,provider_id,provider_name)
  values(btrim(p_name),btrim(p_course),btrim(p_review),p_rating,v_provider,v_company) returning id into rid;
  return jsonb_build_object('saved',true,'id',rid,'status','pending');
end $$;
revoke all on function public.submit_course_review(text,text,text,integer,uuid,text) from public;
grant execute on function public.submit_course_review(text,text,text,integer,uuid,text) to anon, authenticated, service_role;

-- Anbieterboard: auch freigegebene Bewertungen, die dem Anbieter direkt zugeordnet sind.
create or replace function public.provider_course_reviews()
returns table(id uuid, name text, course text, rating smallint, review text, reply text, created_at timestamptz, starts_at timestamptz)
language sql stable security definer set search_path to '' as $$
  select r.id, r.name, r.course, r.rating, r.review, r.reply, r.created_at, c.starts_at
  from public.course_reviews r left join public.courses c on c.id=r.course_id
  where auth.uid() is not null and r.status='approved'
    and (exists(select 1 from public.provider_courses pc where pc.id=c.id and pc.provider_id=auth.uid())
         or coalesce(c.provider_id,r.provider_id)=(select pa.provider_id from private.provider_accounts pa where pa.user_id=auth.uid() limit 1))
  order by r.created_at desc
  limit 500;
$$;
