-- Ticket zu einer Buchung (Seite /ticket.html und /buchung-erfolgreich.html auf der Website).
-- Zugang nur mit einem geheimen Schlüssel aus der Buchung:
--  * p_token: persönlicher Link aus der Buchungsbestätigung (derselbe wie für /stornieren.html)
--  * p_session: Stripe-Sitzung, mit der die Kundin oder der Kunde nach der Zahlung zurückkommt
-- Gibt nur Angaben zurück, die auch in der Buchungsbestätigung stehen. Ändert nichts.
create or replace function public.sponti_ticket_lookup(p_token text default null, p_session text default null)
returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v uuid; r jsonb;
begin
  if p_token ~ '^[0-9a-f]{48}$' then
    select t.booking_id into v from private.sponti_booking_cancel_tokens t where t.token=p_token;
  elsif p_session ~ '^cs_(live|test)_[A-Za-z0-9_]{10,200}$' then
    select b.id into v from public.course_checkout_bookings b
    where b.payment_provider='stripe' and b.payment_reference=p_session;
  end if;
  if v is null then return null; end if;
  select jsonb_build_object(
    'state', case
      when b.booking_status='refunded' then 'refunded'
      when b.booking_status='cancelled' then 'cancelled'
      when b.booking_status<>'confirmed' or b.payment_status not in ('paid','not_required') then 'pending'
      when c.cancelled_at is not null then 'course_cancelled'
      when exists(select 1 from private.sponti_auto_refunds q where q.booking_id=b.id) then 'cancelled'
      else 'valid' end,
    'booking_number', b.id, 'guest_name', b.guest_name, 'quantity', b.quantity, 'total_chf', b.total_chf,
    'course_id', c.id, 'course_title', c.title, 'starts_at', c.starts_at, 'ends_at', c.ends_at,
    'venue', c.venue, 'meeting_point', c.meeting_point, 'instructor', c.instructor,
    'provider_name', coalesce(k.company,''))
  into r
  from public.course_checkout_bookings b
  join public.courses c on c.id=b.course_id
  left join public."Kursanbieter" k on k.id=c.provider_id
  where b.id=v;
  return r;
end $$;
revoke all on function public.sponti_ticket_lookup(text,text) from public;
grant execute on function public.sponti_ticket_lookup(text,text) to anon, authenticated;
