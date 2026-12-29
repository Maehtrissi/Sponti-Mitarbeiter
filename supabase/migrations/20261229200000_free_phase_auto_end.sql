-- Die Gratisphase endet automatisch 2 Monate nach dem Livegang, ausser ihr verlängert sie vorher im CRM (Luca, 29.12.2026).
-- free_phase_ends_at ist das Enddatum. null heisst neu: ausdrücklich ohne Enddatum (Knopf im CRM).
-- Ankündigung per E-Mail gut 14 Tage vor dem Ende (AGB 7.5), am Ende eine zweite E-Mail. Slack meldet beides dem Team.
-- Ein Abo startet nie von selbst, und Kurse bleiben auch ohne Abo online und buchbar.

alter table private.provider_event_email_outbox drop constraint provider_event_email_outbox_kind_check;
alter table private.provider_event_email_outbox add constraint provider_event_email_outbox_kind_check check (kind in
  ('booking','booking_cancelled','list_24h','list_3h','course_cancelled','review','account_live','free_phase_ending','free_phase_ended',
   'course_online','course_changed','waitlist_joined'));

-- Bestehende Anbieter: Enddatum nachtragen, frühestens in 16 Tagen. So geht beim Einspielen keine Mail raus und nichts endet sofort.
update public."Kursanbieter" set free_phase_ends_at=greatest(live_at+interval '2 months', now()+interval '16 days')
  where live_at is not null and free_phase_ends_at is null and tariff_accepted_at is null;

-- Beim ersten Livegang steht das Enddatum fest, bei einem erneuten Livegang bleibt es.
create or replace function private.provider_live_events() returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
 if new.crm_status='Live' and old.crm_status is distinct from 'Live' and new.archived_at is null then
  update public."Kursanbieter" set live_at=coalesce(live_at,now()),
   free_phase_ends_at=case when live_at is null then now()+interval '2 months' else free_phase_ends_at end where id=new.id;
  insert into private.provider_event_email_outbox(kind,event_key,provider_id)
  values('account_live','account_live:'||new.id,new.id) on conflict(event_key) do nothing;
 end if;
 return new;
end $function$;

-- Welche Nachricht ist fällig? 'ending' ab 15 Tagen vor dem Ende, 'ended' in den 7 Tagen danach, sonst null.
-- Endet ein bezahltes Abo, setzt billing_subscription_ended das Enddatum. Das ist keine abgelaufene Gratisphase:
-- dann nur melden, wenn dieses Enddatum vorher angekündigt wurde.
create or replace function private.free_phase_notice(p_id uuid) returns text
language sql stable security definer set search_path to '' as $function$
 select case
  when p.crm_status is distinct from 'Live' or p.archived_at is not null or p.tariff_accepted_at is not null or p.free_phase_ends_at is null then null
  when now()<p.free_phase_ends_at then case when now()>=p.free_phase_ends_at-interval '15 days' then 'ending' end
  when now()<p.free_phase_ends_at+interval '7 days' and (p.billing_status is distinct from 'cancelled' or exists(
    select 1 from private.provider_event_email_outbox o where o.status='sent'
     and o.event_key='free_phase_ending:'||p.id||':'||floor(extract(epoch from p.free_phase_ends_at))::bigint)) then 'ended'
 end from public."Kursanbieter" p where p.id=p_id
$function$;
revoke all on function private.free_phase_notice(uuid) from public, anon, authenticated;

create or replace function private.queue_provider_free_phase_mails() returns integer
language plpgsql security definer set search_path to '' as $function$
declare n integer;
begin
 insert into private.provider_event_email_outbox(kind,event_key,provider_id)
 select 'free_phase_'||x.notice,'free_phase_'||x.notice||':'||x.id||':'||floor(extract(epoch from x.free_phase_ends_at))::bigint,x.id
 from (select p.id,p.free_phase_ends_at,private.free_phase_notice(p.id) notice from public."Kursanbieter" p where p.free_phase_ends_at is not null) x
 where x.notice is not null
 on conflict(event_key) do nothing;
 get diagnostics n = row_count;
 return n;
end $function$;

create or replace function private.queue_sponti_slack_messages() returns integer
language plpgsql security definer set search_path to '' as $function$
declare n integer;
begin
 insert into private.sponti_slack_outbox(kind,event_key,provider_id)
 select x.kind,x.kind||':'||x.id||':'||floor(extract(epoch from x.free_phase_ends_at))::bigint,x.id
 from (select p.id,p.free_phase_ends_at,
   case private.free_phase_notice(p.id) when 'ending' then 'free_phase_ending' when 'ended' then 'free_phase_expired' end kind
   from public."Kursanbieter" p where p.free_phase_ends_at is not null) x
 where x.kind is not null
 on conflict(event_key) do nothing;
 get diagnostics n = row_count;
 return n;
end $function$;

-- Zwei lange Funktionen nur an den nötigen Stellen ändern. Passt eine Stelle nicht genau einmal, bricht die Migration ab.
create function private.patch_function(p_fn regprocedure, variadic p_pairs text[]) returns void
language plpgsql set search_path to '' as $function$
declare s text := pg_catalog.pg_get_functiondef(p_fn); i integer;
begin
 for i in 1..array_length(p_pairs,1) by 2 loop
  if (length(s)-length(replace(s,p_pairs[i],'')))<>length(p_pairs[i]) then raise exception 'Stelle % in % passt nicht genau einmal', (i+1)/2, p_fn; end if;
  s := replace(s,p_pairs[i],p_pairs[i+1]);
 end loop;
 execute s;
end $function$;

select private.patch_function('public.claim_provider_event_emails()',
 $a$account_level := job.kind IN ('account_live','free_phase_ending','course_online');$a$,
 $a$account_level := job.kind IN ('account_live','free_phase_ending','free_phase_ended','course_online');$a$,
 $a$IF job.kind IN ('account_live','free_phase_ending') THEN valid := valid AND p.crm_status='Live'; END IF;$a$,
 $a$IF job.kind IN ('account_live','free_phase_ending','free_phase_ended') THEN valid := valid AND p.crm_status='Live'; END IF;$a$,
 $a$  IF job.kind='free_phase_ending' THEN
   valid := valid AND p.free_phase_ends_at IS NOT NULL AND now() < p.free_phase_ends_at;$a$,
 $a$  IF job.kind IN ('free_phase_ending','free_phase_ended') THEN
   valid := valid AND 'free_phase_'||private.free_phase_notice(p.id) = job.kind
     AND job.event_key = job.kind||':'||p.id||':'||floor(extract(epoch from p.free_phase_ends_at))::bigint;$a$,
 $a$  IF job.kind IN ('account_live','free_phase_ending') THEN
    vars:=vars||jsonb_build_object('FREE_UNTIL',case when job.kind='account_live' then 'mindestens ' else '' end||to_char((case when job.kind='free_phase_ending' then p.free_phase_ends_at else coalesce(p.live_at,now())+interval '2 months' end) AT TIME ZONE 'Europe/Zurich','DD.MM.YYYY'));$a$,
 $a$  IF job.kind IN ('account_live','free_phase_ending','free_phase_ended') THEN
    vars:=vars||jsonb_build_object('FREE_UNTIL',to_char(coalesce(p.free_phase_ends_at,coalesce(p.live_at,now())+interval '2 months') AT TIME ZONE 'Europe/Zurich','DD.MM.YYYY'));$a$);

select private.patch_function('private.sponti_slack_text(text,uuid,jsonb)',
 $a$if p_kind in ('provider_signup','free_phase_expired','billing_failed') then$a$,
 $a$if p_kind in ('provider_signup','free_phase_ending','free_phase_expired','billing_failed') then$a$,
 $a$    if p.crm_status is distinct from 'Live' or p.free_phase_ends_at is not null or p.tariff_accepted_at is not null then return null; end if;
    return ':hourglass_flowing_sand: *2 Gratismonate abgelaufen: '||name||'*'||E'\n'
      ||'Live seit '||to_char(p.live_at at time zone 'Europe/Zurich','DD.MM.YYYY')||'. Die Gratisphase läuft weiter, bis ihr sie beendet.'||E'\n'
      ||'Zum Beenden im '||crm||' den Anbieter öffnen und «Gratisphase beenden» drücken.';$a$,
 $a$    t := to_char(p.free_phase_ends_at at time zone 'Europe/Zurich','DD.MM.YYYY');
    if p_kind='free_phase_ending' and private.free_phase_notice(p.id)='ending' then
      return ':hourglass_flowing_sand: *Gratisphase endet am '||t||': '||name||'*'||E'\n'
        ||'Der Anbieter wird per E-Mail informiert. Soll sie länger dauern? Im '||crm||' den Anbieter öffnen und «Gratismonat dranhängen» drücken.';
    elsif p_kind='free_phase_expired' and private.free_phase_notice(p.id)='ended' then
      return ':hourglass: *Gratisphase abgelaufen: '||name||'*'||E'\n'
        ||'Sie endete am '||t||', ein Abo gibt es nicht. Die Kurse bleiben online und buchbar.'||E'\n'
        ||'Der Anbieter wird per E-Mail informiert, dass wir uns melden. Bitte meldet euch bei ihm.';
    end if;
    return null;$a$);

drop function private.patch_function(regprocedure, text[]);
