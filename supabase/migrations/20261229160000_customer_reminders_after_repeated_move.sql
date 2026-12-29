-- Erinnerungen (24 h / 12 h) und Bewertungsanfrage gehen auch dann raus, wenn ein Kurs
-- auf einen Termin zurückgelegt wird, den er schon einmal hatte, oder wenn die Endzeit mehrmals ändert.
-- Bisher blieb die beim Verschieben stornierte Zeile storniert (ON CONFLICT DO NOTHING).
-- Bereits gesendete oder wartende Mails werden nicht angefasst, es entstehen also keine doppelten Mails.
do $mig$
declare d text; n text;
begin
  d:=pg_get_functiondef('private.customer_course_change_email_events()'::regprocedure);
  if (length(d)-length(replace(d,'ON CONFLICT(event_key) DO NOTHING','')))/length('ON CONFLICT(event_key) DO NOTHING')<>1 then
    raise exception 'customer_course_change_email_events: unerwarteter Stand';
  end if;
  n:=replace(d,'ON CONFLICT(event_key) DO NOTHING',
    'ON CONFLICT(event_key) DO UPDATE SET status=''pending'',last_error=NULL,attempts=0,first_attempt_at=NULL,next_attempt_at=now(),
     scheduled_at=EXCLUDED.scheduled_at,recipient_email=EXCLUDED.recipient_email
    WHERE private.customer_email_outbox.status=''cancelled''');
  execute n;
end $mig$;
