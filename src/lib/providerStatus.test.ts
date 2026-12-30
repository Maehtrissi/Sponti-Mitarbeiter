import {test} from 'node:test';
import assert from 'node:assert/strict';
import {providerStates,statusConsequences} from './providerStatus.ts';
const k={wasLive:false,approvedBefore:false,stripeReady:true,agbReady:true,tariffActive:false};
test('offers exactly the states shown in the provider account',()=>{
  assert.deepEqual(providerStates.map(s=>s.value),['Neu','Kontaktiert','Gespräch','Partner','Live','Abgelehnt']);
});
test('changes between request states need no confirmation',()=>{
  assert.deepEqual(statusConsequences('Neu','Kontaktiert',k),[]);
  assert.deepEqual(statusConsequences('Abgelehnt','Gespräch',k),[]);
  assert.deepEqual(statusConsequences('Live','Live',k),[]);
});
test('going live warns about missing requirements and names the free phase',()=>{
  assert.match(statusConsequences('Partner','Live',{...k,stripeReady:false,agbReady:false})[0],/Stripe.*AGB/);
  assert.match(statusConsequences('Partner','Live',k).join(' '),/Gratisphase beginnt und endet/);
  assert.match(statusConsequences('Partner','Live',{...k,wasLive:true}).join(' '),/beginnt nicht neu/);
});
test('leaving Live explains the effect on website and subscription',()=>{
  assert.match(statusConsequences('Live','Partner',k).join(' '),/Kurse bleiben sichtbar/);
  assert.match(statusConsequences('Live','Neu',{...k,tariffActive:true}).join(' '),/Kurse verschwinden.*Abo bei Stripe/);
  assert.match(statusConsequences('Neu','Abgelehnt',k).join(' '),/keine Kurse mehr/);
});
