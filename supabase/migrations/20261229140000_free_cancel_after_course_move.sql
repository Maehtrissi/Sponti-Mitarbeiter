-- Verschiebt ein Anbieter (oder das CRM) einen Kurs, dürfen alle, die vorher gebucht haben,
-- bis zum Beginn des neuen Termins mit voller Rückerstattung stornieren (AGB 4.4, Luca 29.12.2026).
-- Wird die Verschiebung rückgängig gemacht, bevor eine Mail raus ist, entfällt das Recht wieder.
create table private.sponti_booking_moves(
  booking_id uuid primary key references public.course_checkout_bookings(id) on delete cascade,
  original_starts_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table private.sponti_booking_moves enable row level security;

create function private.sponti_record_booking_moves() returns trigger
language plpgsql security definer set search_path to '' as $f$
begin
  if old.starts_at>now() then
    insert into private.sponti_booking_moves(booking_id,original_starts_at)
    select b.id,old.starts_at from public.course_checkout_bookings b
    where b.course_id=new.id and b.booking_status in ('confirmed','pending_payment')
    on conflict(booking_id) do nothing;
  end if;
  delete from private.sponti_booking_moves m using public.course_checkout_bookings b
  where b.id=m.booking_id and b.course_id=new.id and m.original_starts_at=new.starts_at
    and not exists(select 1 from private.customer_email_outbox o where o.booking_id=m.booking_id
      and o.kind='course_changed' and o.status in ('sending','sent') and o.created_at>=m.created_at);
  return null;
end $f$;
revoke all on function private.sponti_record_booking_moves() from public;
create trigger sponti_record_booking_moves after update of starts_at on public.courses
  for each row when (old.starts_at is distinct from new.starts_at)
  execute function private.sponti_record_booking_moves();

create function public.sponti_booking_moved(p_booking_id uuid) returns boolean
language sql stable security definer set search_path to '' as $f$
  select exists(select 1 from private.sponti_booking_moves where booking_id=p_booking_id)
$f$;
revoke all on function public.sponti_booking_moved(uuid) from public,anon,authenticated;
grant execute on function public.sponti_booking_moved(uuid) to service_role;

do $mig$
declare d text; n text;
begin
  d:=pg_get_functiondef('private.sponti_customer_cancel_state(uuid)'::regprocedure);
  n:=replace(d,$a$  return 'late';$a$,$b$  if exists(select 1 from private.sponti_booking_moves m where m.booking_id=b.id) then return 'refund'; end if;
  return 'late';$b$);
  if n=d then raise exception 'sponti_customer_cancel_state hat sich geändert'; end if;
  execute n;

  d:=pg_get_functiondef('public.sponti_cancel_lookup(text)'::regprocedure);
  n:=replace(d,'free_until timestamp with time zone)','free_until timestamp with time zone, moved boolean)');
  if n=d then raise exception 'sponti_cancel_lookup hat sich geändert (1)'; end if;
  d:=n;
  n:=replace(d,$a$then c.starts_at-interval '24 hours' end
$a$,$b$then c.starts_at-interval '24 hours' end,
    exists(select 1 from private.sponti_booking_moves m where m.booking_id=b.id)
$b$);
  if n=d then raise exception 'sponti_cancel_lookup hat sich geändert (2)'; end if;
  drop function public.sponti_cancel_lookup(text);
  execute n;

  d:=pg_get_functiondef('public.customer_bookings()'::regprocedure);
  n:=replace(d,'reviewed boolean)','reviewed boolean, moved boolean)');
  if n=d then raise exception 'customer_bookings hat sich geändert (1)'; end if;
  d:=n;
  n:=replace(d,$a$         r.booking_id is not null
$a$,$b$         r.booking_id is not null,
         exists(select 1 from private.sponti_booking_moves m where m.booking_id=b.id)
$b$);
  if n=d then raise exception 'customer_bookings hat sich geändert (2)'; end if;
  drop function public.customer_bookings();
  execute n;
end $mig$;
revoke all on function public.sponti_cancel_lookup(text) from public;
grant execute on function public.sponti_cancel_lookup(text) to anon,authenticated,service_role;
revoke all on function public.customer_bookings() from public,anon;
grant execute on function public.customer_bookings() to authenticated,service_role;
notify pgrst,'reload schema';
