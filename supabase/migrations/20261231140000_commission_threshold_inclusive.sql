-- Provision (AGB 7.1, Fassung 31.12.2026): 20 % bis und mit CHF 20.00 pro Platz, 15 % darüber.
-- Bestehende Buchungen behalten den bei der Buchung gespeicherten Satz.
CREATE OR REPLACE FUNCTION private.sponti_quote_tiered_commission(p_unit_chf numeric, p_total_chf numeric)
 RETURNS TABLE(commission_rate numeric, commission_chf numeric, provider_amount_chf numeric)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare v_rate numeric; v_fee numeric;
begin
  if p_unit_chf is null or p_unit_chf <= 0 or p_total_chf is null or p_total_chf <= 0 then
    raise exception 'Invalid booking amounts in CHF';
  end if;
  v_rate := case when p_unit_chf <= 20 then 0.20::numeric else 0.15::numeric end;
  v_fee := round(p_total_chf * v_rate, 2);
  return query select v_rate,v_fee,p_total_chf-v_fee;
end;
$function$;
