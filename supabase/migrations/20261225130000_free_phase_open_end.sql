-- Gratisphase läuft nach den 2 Monaten weiter, bis Mitarbeitende sie im CRM beenden.
-- free_phase_ends_at ist leer, solange die Phase offen ist. «Beenden» setzt das Ende auf 14 Tage später
-- (AGB Ziffer 7.5: Hinweis spätestens 14 Tage vor Ablauf) und löst die Mail free_phase_ending aus.
alter table public."Kursanbieter" add column if not exists free_phase_ends_at timestamptz;

create or replace function public.crm_end_free_phase(p_provider_id uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare k record; v timestamptz;
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang' using errcode='42501'; end if;
  select crm_status, live_at, archived_at, tariff_accepted_at, free_phase_ends_at, email into k
    from public."Kursanbieter" where id=p_provider_id for update;
  if not found or k.archived_at is not null then raise exception 'Anbieter nicht gefunden.'; end if;
  if k.crm_status is distinct from 'Live' or k.live_at is null then raise exception 'Der Anbieter ist nicht live.'; end if;
  if k.tariff_accepted_at is not null then raise exception 'Der Anbieter hat dem Standard-Tarif bereits zugestimmt.'; end if;
  if k.free_phase_ends_at is not null then return k.free_phase_ends_at; end if;
  -- Gleiche Bedingung wie beim Mailversand (claim_provider_event_emails): sonst käme die Mail mit dem Enddatum nie an.
  if not exists(select 1 from private.provider_accounts a join auth.users u on u.id=a.user_id
      where a.provider_id=p_provider_id and lower(u.email)=lower(k.email) and u.email_confirmed_at is not null) then
    raise exception 'Der Anbieter hat kein bestätigtes Konto mit dieser E-Mail und würde die Mail mit dem Enddatum nicht bekommen. Bitte zuerst E-Mail und Anbieterkonto abgleichen.';
  end if;
  v := greatest(now()+interval '14 days', k.live_at+interval '2 months');
  update public."Kursanbieter" set free_phase_ends_at=v where id=p_provider_id;
  return v;
end $$;

create or replace function public.crm_resume_free_phase(p_provider_id uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang' using errcode='42501'; end if;
  update public."Kursanbieter" set free_phase_ends_at=null
    where id=p_provider_id and archived_at is null and tariff_accepted_at is null;
  if not found then raise exception 'Die Gratisphase kann nicht fortgesetzt werden, weil der Standard-Tarif bereits läuft.'; end if;
  update private.provider_event_email_outbox set status='cancelled', last_error='Gratisphase läuft weiter', locked_until=null
    where provider_id=p_provider_id and kind='free_phase_ending' and status='pending';
end $$;
revoke all on function public.crm_end_free_phase(uuid), public.crm_resume_free_phase(uuid) from public, anon;
grant execute on function public.crm_end_free_phase(uuid), public.crm_resume_free_phase(uuid) to authenticated;

-- Mail nur noch, wenn das Ende festgelegt ist.
create or replace function private.queue_provider_free_phase_mails()
returns integer language plpgsql security definer set search_path to '' as $$
declare n integer;
begin
 with ins as (
  insert into private.provider_event_email_outbox(kind,event_key,provider_id)
  select 'free_phase_ending','free_phase_ending:'||p.id||':'||floor(extract(epoch from p.free_phase_ends_at))::bigint,p.id from public."Kursanbieter" p
  where p.crm_status='Live' and p.archived_at is null and p.tariff_accepted_at is null
    and p.free_phase_ends_at is not null and now() < p.free_phase_ends_at
  on conflict(event_key) do nothing returning 1)
 select count(*) into n from ins;
 return n;
end $$;

do $$
declare def text; neu text;
begin
  def := pg_get_functiondef('public.claim_provider_event_emails()'::regprocedure);
  neu := replace(def, 'valid := valid AND p.live_at IS NOT NULL AND now() < p.live_at+interval ''2 months'';',
                      'valid := valid AND p.free_phase_ends_at IS NOT NULL AND now() < p.free_phase_ends_at;');
  if neu=def then raise exception 'claim_provider_event_emails: Gültigkeit nicht gefunden'; end if;
  def := neu;
  neu := replace(def, '''FREE_UNTIL'',to_char((coalesce(p.live_at,now())+interval ''2 months'') AT TIME ZONE ''Europe/Zurich'',''DD.MM.YYYY'')',
                      '''FREE_UNTIL'',case when job.kind=''account_live'' then ''mindestens '' else '''' end||to_char((case when job.kind=''free_phase_ending'' then p.free_phase_ends_at else coalesce(p.live_at,now())+interval ''2 months'' end) AT TIME ZONE ''Europe/Zurich'',''DD.MM.YYYY'')');
  if neu=def then raise exception 'claim_provider_event_emails: Datum nicht gefunden'; end if;
  execute neu;
end $$;

-- free_until: festgelegtes Ende, sonst frühestes Ende. free_open: läuft weiter, bis Sponti beendet.
drop function public.sponti_provider_tariff_status();
create function public.sponti_provider_tariff_status()
returns table(crm_status text, live_at timestamptz, free_until timestamptz, tariff_accepted_at timestamptz, billing_status text, billing_card_on_file boolean, billing_active boolean, free_open boolean)
language plpgsql stable security definer set search_path to '' as $$
declare v_provider uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select pa.provider_id into v_provider from private.provider_accounts pa where pa.user_id=auth.uid() order by pa.provider_id limit 1;
  if v_provider is null then return; end if;
  return query select k.crm_status::text, k.live_at, coalesce(k.free_phase_ends_at, k.live_at + interval '2 months'), k.tariff_accepted_at,
    k.billing_status, k.billing_card_on_file, k.billing_subscription_id is not null,
    k.live_at is not null and k.free_phase_ends_at is null and k.tariff_accepted_at is null
    from public."Kursanbieter" k where k.id=v_provider;
end $$;

drop function public.crm_provider_consents();
create function public.crm_provider_consents()
returns table(provider_id uuid, commission_consented_at timestamptz, commission_policy_version text, tariff_accepted_at timestamptz, live_at timestamptz, billing_status text, billing_card_on_file boolean, billing_active boolean, stripe_customer_id text, free_phase_ends_at timestamptz)
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.crm_is_employee() then raise exception 'Kein CRM-Zugang'; end if;
  return query
  select k.id,
    (select c.consented_at from private.sponti_provider_commission_consents c where c.provider_id=k.id order by c.consented_at desc limit 1),
    (select c.policy_version from private.sponti_provider_commission_consents c where c.provider_id=k.id order by c.consented_at desc limit 1),
    k.tariff_accepted_at, k.live_at, k.billing_status, k.billing_card_on_file, k.billing_subscription_id is not null, k.stripe_customer_id, k.free_phase_ends_at
  from public."Kursanbieter" k;
end $$;
revoke all on function public.sponti_provider_tariff_status(), public.crm_provider_consents() from public, anon;
grant execute on function public.sponti_provider_tariff_status(), public.crm_provider_consents() to authenticated, service_role;
notify pgrst, 'reload schema';
