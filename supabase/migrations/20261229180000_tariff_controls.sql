-- Standard-Tarif im CRM steuern: Gratisphase um einen Monat verlängern, Pause, Ende und nächste Rechnung anzeigen.
-- Das Abo selbst liegt bei Stripe, die Edge Function sponti-billing schreibt den Stand in diese Spalten.
alter table public."Kursanbieter"
  add column if not exists billing_paused_at timestamptz,
  add column if not exists billing_cancel_at timestamptz,
  add column if not exists billing_next_at timestamptz;

-- Festgelegtes Ende der Gratisphase einen Monat nach hinten schieben (AGB 7.5).
-- Ein Monat ist länger als die Ankündigungsfrist von 14 Tagen; die Mail mit dem neuen Datum entsteht wie beim Beenden.
create or replace function public.crm_extend_free_phase(p_provider_id uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare k record; v timestamptz;
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang' using errcode='42501'; end if;
  select crm_status, live_at, archived_at, tariff_accepted_at, free_phase_ends_at into k
    from public."Kursanbieter" where id=p_provider_id for update;
  if not found or k.archived_at is not null then raise exception 'Anbieter nicht gefunden.'; end if;
  if k.crm_status is distinct from 'Live' or k.live_at is null then raise exception 'Der Anbieter ist nicht live.'; end if;
  if k.tariff_accepted_at is not null then raise exception 'Der Anbieter hat dem Standard-Tarif bereits zugestimmt.'; end if;
  if k.free_phase_ends_at is null then raise exception 'Die Gratisphase läuft ohnehin weiter, bis ihr sie beendet.'; end if;
  v := greatest(k.free_phase_ends_at, now()) + interval '1 month';
  -- Eine noch nicht verschickte Mail nennt sonst dasselbe neue Datum ein zweites Mal.
  update private.provider_event_email_outbox set status='cancelled', last_error='Gratisphase verlängert', locked_until=null
    where provider_id=p_provider_id and kind='free_phase_ending' and status='pending';
  update public."Kursanbieter" set free_phase_ends_at=v where id=p_provider_id;
  return v;
end $$;
revoke all on function public.crm_extend_free_phase(uuid) from public, anon;
grant execute on function public.crm_extend_free_phase(uuid) to authenticated;

-- Die Zustimmung darf nicht verschwinden, solange bei Stripe noch ein Abo Rechnungen verschickt.
create or replace function public.crm_set_provider_tariff(p_provider_id uuid, p_accepted boolean)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare v timestamptz;
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang'; end if;
  if p_accepted is not true and exists(select 1 from public."Kursanbieter" where id=p_provider_id and billing_subscription_id is not null) then
    raise exception 'Es läuft noch ein Abo. Bitte zuerst den Tarif beenden.';
  end if;
  update public."Kursanbieter" set tariff_accepted_at = case when p_accepted then now() else null end
   where id=p_provider_id returning tariff_accepted_at into v;
  return v;
end $$;

-- Ist das Abo zu Ende, gilt auch die Zustimmung nicht mehr. Sonst legt das Anbieterkonto beim nächsten Besuch ein neues Abo an.
create or replace function private.billing_subscription_ended()
returns trigger language plpgsql set search_path='' as $$
begin
  new.tariff_accepted_at := null;
  new.free_phase_ends_at := coalesce(new.free_phase_ends_at, now());
  new.billing_card_on_file := false;
  new.billing_paused_at := null; new.billing_cancel_at := null; new.billing_next_at := null;
  return new;
end $$;
revoke all on function private.billing_subscription_ended() from public, anon, authenticated;
drop trigger if exists billing_subscription_ended on public."Kursanbieter";
create trigger billing_subscription_ended before update on public."Kursanbieter"
  for each row when (old.billing_subscription_id is not null and new.billing_subscription_id is null)
  execute function private.billing_subscription_ended();

drop function public.sponti_provider_tariff_status();
create function public.sponti_provider_tariff_status()
returns table(crm_status text, live_at timestamptz, free_until timestamptz, tariff_accepted_at timestamptz, billing_status text, billing_card_on_file boolean, billing_active boolean, free_open boolean, billing_paused_at timestamptz, billing_cancel_at timestamptz, billing_next_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
declare v_provider uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select pa.provider_id into v_provider from private.provider_accounts pa where pa.user_id=auth.uid() order by pa.provider_id limit 1;
  if v_provider is null then return; end if;
  return query select k.crm_status::text, k.live_at, coalesce(k.free_phase_ends_at, k.live_at + interval '2 months'), k.tariff_accepted_at,
    k.billing_status, k.billing_card_on_file, k.billing_subscription_id is not null,
    k.live_at is not null and k.free_phase_ends_at is null and k.tariff_accepted_at is null,
    k.billing_paused_at, k.billing_cancel_at, k.billing_next_at
    from public."Kursanbieter" k where k.id=v_provider;
end $$;

drop function public.crm_provider_consents();
create function public.crm_provider_consents()
returns table(provider_id uuid, commission_consented_at timestamptz, commission_policy_version text, tariff_accepted_at timestamptz, live_at timestamptz, billing_status text, billing_card_on_file boolean, billing_active boolean, stripe_customer_id text, free_phase_ends_at timestamptz, billing_paused_at timestamptz, billing_cancel_at timestamptz, billing_next_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang'; end if;
  return query
  select k.id,
    (select c.consented_at from private.sponti_provider_commission_consents c where c.provider_id=k.id order by c.consented_at desc limit 1),
    (select c.policy_version from private.sponti_provider_commission_consents c where c.provider_id=k.id order by c.consented_at desc limit 1),
    k.tariff_accepted_at, k.live_at, k.billing_status, k.billing_card_on_file, k.billing_subscription_id is not null, k.stripe_customer_id, k.free_phase_ends_at,
    k.billing_paused_at, k.billing_cancel_at, k.billing_next_at
  from public."Kursanbieter" k;
end $$;
revoke all on function public.sponti_provider_tariff_status(), public.crm_provider_consents() from public, anon;
grant execute on function public.sponti_provider_tariff_status(), public.crm_provider_consents() to authenticated, service_role;
notify pgrst, 'reload schema';
