-- Kunden stornieren selbst über einen persönlichen Link in der Buchungsbestätigung (Seite /stornieren.html).
-- Regel nach Kunden-AGB Ziffer 4.3:
--  * bis 24 Stunden vor Kursbeginn: kostenlos, der volle Betrag wird automatisch über Stripe zurückerstattet
--    (über die Warteschlange private.sponti_auto_refunds, reason customer_cancelled);
--  * Buchungen, die selbst weniger als 24 Stunden vor Kursbeginn gemacht wurden, sind nicht kostenlos stornierbar;
--  * später: Stornieren ist möglich, gibt aber keine Rückerstattung (Platz wird frei), der Kunde muss das ausdrücklich bestätigen;
--  * Gratiskurse: bis Kursbeginn stornierbar.
-- Massgebend ist der Zeitpunkt, in dem die Stornierung bei Sponti eingeht (now() in der Datenbank).
-- Es wird immer die ganze Buchung storniert; einzelne Plätze weiterhin per E-Mail an Sponti.
-- Benötigt 20261209140000_auto_refund_on_provider_cancel.sql.

create table if not exists private.sponti_booking_cancel_tokens(
  booking_id uuid primary key references public.course_checkout_bookings(id) on delete cascade,
  token text not null unique check (token ~ '^[0-9a-f]{48}$'),
  created_at timestamptz not null default now()
);
alter table private.sponti_booking_cancel_tokens enable row level security;
revoke all on private.sponti_booking_cancel_tokens from public, anon, authenticated;

-- Wird von send-booking-confirmation aufgerufen. Immer derselbe Token pro Buchung (auch bei erneutem Mailversand).
create or replace function public.sponti_issue_cancel_token(p_booking_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare v text;
begin
  if auth.role()<>'service_role' then raise exception 'Not authorized' using errcode='42501'; end if;
  insert into private.sponti_booking_cancel_tokens(booking_id,token)
  select p_booking_id, encode(extensions.gen_random_bytes(24),'hex')
  where exists(select 1 from public.course_checkout_bookings where id=p_booking_id)
  on conflict(booking_id) do nothing;
  select token into v from private.sponti_booking_cancel_tokens where booking_id=p_booking_id;
  return v;
end $$;
revoke all on function public.sponti_issue_cancel_token(uuid) from public, anon, authenticated;
grant execute on function public.sponti_issue_cancel_token(uuid) to service_role;

-- Gemeinsame Regel: was darf mit dieser Buchung gerade passieren?
create or replace function private.sponti_customer_cancel_state(p_booking_id uuid) returns text
language plpgsql stable security definer set search_path='' as $$
declare b record; c record; q record;
begin
  select * into b from public.course_checkout_bookings where id=p_booking_id;
  if not found then return 'invalid'; end if;
  select * into c from public.courses where id=b.course_id;
  if not found then return 'invalid'; end if;
  select status into q from private.sponti_auto_refunds where booking_id=b.id;
  if b.booking_status='refunded' then return 'refunded'; end if;
  if b.booking_status='cancelled' then return 'cancelled'; end if;
  if found and q.status in ('pending','processing') then return 'refund_pending'; end if;
  if found and q.status in ('failed','manual') then return 'refund_review'; end if;
  if b.booking_status<>'confirmed' then return 'invalid'; end if;
  if c.archived_at is not null or c.status<>'published' then return 'course_cancelled'; end if;
  if c.starts_at<=now() then return 'started'; end if;
  if b.payment_status='not_required' and coalesce(b.total_chf,0)=0 then return 'free'; end if;
  if b.payment_status<>'paid' then return 'invalid'; end if;
  if now()<=c.starts_at-interval '24 hours' and b.created_at<=c.starts_at-interval '24 hours' then return 'refund'; end if;
  return 'late';
end $$;
revoke all on function private.sponti_customer_cancel_state(uuid) from public, anon, authenticated;

create or replace function public.sponti_cancel_lookup(p_token text)
returns table(state text, course_title text, starts_at timestamptz, first_name text, quantity integer, total_chf numeric, booking_number text, free_until timestamptz)
language plpgsql stable security definer set search_path='' as $$
declare v uuid;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return; end if;
  select t.booking_id into v from private.sponti_booking_cancel_tokens t where t.token=p_token;
  if v is null then return; end if;
  return query
  select private.sponti_customer_cancel_state(b.id), c.title, c.starts_at, split_part(btrim(coalesce(b.guest_name,'')),' ',1),
    b.quantity, b.total_chf, b.id::text,
    case when b.created_at<=c.starts_at-interval '24 hours' then c.starts_at-interval '24 hours' end
  from public.course_checkout_bookings b join public.courses c on c.id=b.course_id where b.id=v;
end $$;
revoke all on function public.sponti_cancel_lookup(text) from public;
grant execute on function public.sponti_cancel_lookup(text) to anon, authenticated;

-- Stornieren. Rückgabe: refund_started | cancelled | cancelled_no_refund | (aktueller Status, wenn nichts zu tun ist)
create or replace function public.sponti_cancel_booking(p_token text, p_accept_no_refund boolean default false) returns text
language plpgsql security definer set search_path='' as $$
declare v uuid; b record; st text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then raise exception 'Link ungültig'; end if;
  select t.booking_id into v from private.sponti_booking_cancel_tokens t where t.token=p_token;
  if v is null then raise exception 'Link ungültig'; end if;
  select id,course_id,quantity into b from public.course_checkout_bookings where id=v for update;
  st := private.sponti_customer_cancel_state(v);
  if st='refund' then
    insert into private.sponti_auto_refunds(booking_id,course_id,reason) values(b.id,b.course_id,'customer_cancelled')
    on conflict(booking_id) do nothing;
    perform private.dispatch_sponti_auto_refunds();
    return 'refund_started';
  elsif st='free' then
    update public.courses set seats=seats+b.quantity where id=b.course_id;
    update public.course_checkout_bookings set booking_status='cancelled' where id=b.id;
    return 'cancelled';
  elsif st='late' then
    if not coalesce(p_accept_no_refund,false) then raise exception 'Bitte bestätige, dass es keine Rückerstattung gibt'; end if;
    update public.courses set seats=seats+b.quantity where id=b.course_id;
    update public.course_checkout_bookings set booking_status='cancelled' where id=b.id;
    return 'cancelled_no_refund';
  end if;
  return st;
end $$;
revoke all on function public.sponti_cancel_booking(text,boolean) from public;
grant execute on function public.sponti_cancel_booking(text,boolean) to anon, authenticated;
