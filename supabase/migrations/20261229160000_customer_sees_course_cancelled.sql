-- Kundenkonto: «Kurs abgesagt, Rückerstattung läuft» statt «Bestätigt», solange nach einer Kursabsage
-- die Rückerstattung noch läuft oder von Hand geprüft wird. Abgesagte Kurse können nicht bewertet werden.
do $m$
declare d text; n text;
begin
  d:=pg_get_functiondef('public.customer_bookings()'::regprocedure);
  n:=replace(d,'           when b.booking_status=''confirmed'' then ''confirmed''',
$r$           when b.booking_status='confirmed' and b.payment_status='paid' and c.cancelled_at is not null then 'course_cancelled'
           when b.booking_status='confirmed' then 'confirmed'$r$);
  if n=d then raise exception 'customer_bookings unverändert (1)'; end if;
  d:=n;
  n:=replace(d,'(b.booking_status=''confirmed'' and b.payment_status in (''paid'',''not_required'')','(b.booking_status=''confirmed'' and c.cancelled_at is null and b.payment_status in (''paid'',''not_required'')');
  if n=d then raise exception 'customer_bookings unverändert (2)'; end if;
  execute n;
end $m$;
