-- Luca, 01.01.2027: Werbemails (wöchentliche Kurstipps) vorerst nicht versenden.
-- Nur pausiert: Anmeldungen, Funktionen und Jobs bleiben erhalten.
-- Wieder einschalten: dieselben Aufrufe mit active := true und MARKETING_PAUSED=false
-- in sponti-marketing-preferences.js (Website).
select cron.alter_job(job_id := jobid, active := false)
  from cron.job
 where jobname in ('sponti-marketing-weekly-queue','sponti-marketing-weekly-dispatch');
