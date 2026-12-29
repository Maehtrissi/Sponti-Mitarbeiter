import test from 'node:test';
import assert from 'node:assert/strict';
import {billing} from './billing.ts';
import {addMonth,billingFields,portalChange} from '../../supabase/functions/sponti-billing/state.ts';
const s=(d:string)=>Date.parse(d)/1000;
const now=Date.parse('2027-03-10T12:00:00Z');
const sub=(x={})=>({id:'sub_1',status:'active',collection_method:'send_invoice',items:{data:[{current_period_end:s('2027-04-01T00:00:00Z')}]},...x});
const inv=(x={})=>({status:'open',amount_due:1500,created:s('2027-03-01T00:00:00Z'),due_date:s('2027-03-11T00:00:00Z'),collection_method:'send_invoice',...x});
test('Ein Monat mehr, am Monatsende gekürzt',()=>{
  assert.equal(addMonth(s('2027-01-31T10:00:00Z')),s('2027-02-28T10:00:00Z'));
  assert.equal(addMonth(s('2026-12-15T10:00:00Z')),s('2027-01-15T10:00:00Z'));
});
test('Stand von Stripe wird richtig übersetzt',()=>{
  const f=(x:object,i:object[]=[],before={})=>billingFields(sub(x),i,before,now);
  assert.equal(f({},[inv({status:'paid'})]).billing_status,'paid');
  assert.equal(f({}).billing_next_at,'2027-04-01T00:00:00.000Z');
  assert.equal(f({},[inv()]).billing_status,'open');
  assert.equal(f({},[inv({due_date:s('2027-03-05T00:00:00Z')})]).billing_status,'overdue');
  assert.equal(f({},[inv()],{billing_status:'payment_failed'}).billing_status,'payment_failed');
  assert.equal(f({},[inv({status:'paid'})],{billing_status:'payment_failed'}).billing_status,'paid');
  // Gratismonat: Testphase bei Stripe, eine offene Rechnung bleibt trotzdem sichtbar.
  const trial={status:'trialing',trial_end:s('2027-05-01T00:00:00Z')};
  assert.deepEqual([f(trial,[inv({amount_due:0,status:'paid'})]).billing_status,f(trial).billing_next_at],['scheduled','2027-05-01T00:00:00.000Z']);
  assert.equal(f(trial,[inv({due_date:s('2027-03-05T00:00:00Z')})]).billing_status,'overdue');
  const paused=f({pause_collection:{behavior:'void'}});
  assert.deepEqual([Boolean(paused.billing_paused_at),paused.billing_next_at],[true,null]);
  assert.equal(f({cancel_at_period_end:true}).billing_cancel_at,'2027-04-01T00:00:00.000Z');
  assert.deepEqual([f({status:'canceled'}).billing_status,f({status:'canceled'}).billing_subscription_id],['cancelled',null]);
});
test('CRM zeigt Stand und passende Knöpfe',()=>{
  const row={tariff_accepted_at:'2027-01-20T12:00:00Z',billing_active:true,billing_next_at:'2027-04-01T00:00:00Z'};
  assert.equal(billing(undefined).state,'none');
  assert.equal(billing({tariff_accepted_at:'2027-01-20T12:00:00Z'}).state,'setup');
  assert.equal(billing({billing_status:'cancelled'}).state,'ended');
  assert.deepEqual(billing({...row,billing_status:'paid'}).actions,['gift_month','pause','end']);
  assert.equal(billing({...row,billing_status:'payment_failed'}).label,'Zahlung fehlgeschlagen');
  assert.deepEqual(billing({...row,billing_paused_at:'2027-03-01T00:00:00Z'}).actions,['resume','end']);
  const ending=billing({...row,billing_status:'overdue',billing_cancel_at:'2027-04-01T00:00:00Z'});
  assert.deepEqual([ending.state,ending.tone,ending.actions[0]],['ending','bad','undo_end']);
  assert.match(ending.problem,/überfällig/);
});
test('Zahlungsmittel aus dem Kundenportal',()=>{
  const cus=(pm:string|null)=>({invoice_settings:{default_payment_method:pm}});
  const known=(pm:string)=>({metadata:{sponti_portal_pm:pm}});
  // Ohne Portalbesuch ändert sich nichts, auch nicht nach einer gescheiterten Karte.
  assert.equal(portalChange(sub({default_payment_method:'pm_1'}),cus('pm_1')),null);
  assert.equal(portalChange(sub(),cus(null)),null);
  // Neue Karte im Portal, am Kunden oder direkt am Abo.
  assert.equal(portalChange(sub(known('none')),cus('pm_1'))?.default_payment_method,'pm_1');
  assert.equal(portalChange(sub({...known('pm_1'),default_payment_method:'pm_1'}),cus('pm_2'))?.default_payment_method,'pm_2');
  assert.equal(portalChange(sub({...known('pm_1'),default_payment_method:'pm_2'}),cus('pm_1'))?.default_payment_method,'pm_2');
  // Gleiche Karte wie vorher: nur die Notiz löschen, Rechnung bleibt Rechnung.
  assert.deepEqual(portalChange(sub({...known('pm_1'),default_payment_method:'pm_1'}),cus('pm_1')),{'metadata[sponti_portal_pm]':''});
  // Karte im Portal entfernt: wieder Rechnung.
  assert.equal(portalChange(sub({...known('pm_1'),collection_method:'charge_automatically'}),cus(null))?.collection_method,'send_invoice');
});
