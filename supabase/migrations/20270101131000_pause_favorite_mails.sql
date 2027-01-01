-- Luca, 01.01.2027: Auch die Mails zu Favoriten vorerst nicht versenden, sie werden noch überarbeitet.
-- Favoriten selbst bleiben. Wieder einschalten: alter table public.courses enable trigger sponti_favorite_events;
-- und FAVORITE_MAILS_PAUSED=false in sponti-konto-buchungen.js (Website).
alter table public.courses disable trigger sponti_favorite_events;
update private.customer_email_outbox set status='cancelled'
 where kind in ('favorite_low','favorite_new','favorite_moved') and status='pending';
