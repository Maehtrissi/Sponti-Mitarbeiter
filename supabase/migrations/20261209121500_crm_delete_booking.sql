-- CRM: Buchungen löschen. Erlaubt für Test-Buchungen (Stripe-Testmodus/QA-Kurs) und für nicht aktive
-- Buchungen ohne echte Zahlung. Aktive Buchungen müssen zuerst storniert werden; echte Live-Zahlungen
-- (bezahlt/zurückerstattet) bleiben als Buchhaltungsbeleg erhalten.
create or replace function public.crm_delete_booking(p_booking_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare b record; test boolean;
begin
  if not coalesce(public.crm_is_employee(),false) then raise insufficient_privilege using message='Nicht berechtigt.'; end if;
  select id,course_id,booking_status,payment_status,coalesce(payment_reference,'') ref into b
    from public.course_checkout_bookings where id=p_booking_id for update;
  if b.id is null then raise exception 'Buchung nicht gefunden.'; end if;
  test := b.ref like 'cs_test_%' or exists(select 1 from private.sponti_stripe_qa_courses q where q.course_id=b.course_id);
  if exists(select 1 from private.sponti_transfer_ledger where booking_id=p_booking_id) and not test then
    return jsonb_build_object('deleted',false,'reason','payout');
  end if;
  if not test then
    if b.booking_status='confirmed' then return jsonb_build_object('deleted',false,'reason','active'); end if;
    if b.ref like 'cs_live_%' and b.payment_status in ('paid','refunded') then return jsonb_build_object('deleted',false,'reason','live_payment'); end if;
  end if;
  delete from private.sponti_transfer_ledger where booking_id=p_booking_id;
  delete from public.course_checkout_bookings where id=p_booking_id;
  return jsonb_build_object('deleted',true);
end $$;
revoke all on function public.crm_delete_booking(uuid) from public, anon;
grant execute on function public.crm_delete_booking(uuid) to authenticated;
