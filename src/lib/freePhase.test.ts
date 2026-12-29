import test from 'node:test';
import assert from 'node:assert/strict';
import {freePhase} from './freePhase.ts';
const now=Date.parse('2027-03-01T12:00:00Z');
const live='2026-12-09T12:00:00Z';
test('Gratisphase endet automatisch am Enddatum, ohne Enddatum läuft sie weiter',()=>{
  assert.equal(freePhase(undefined,now).state,'none');
  assert.equal(freePhase({live_at:live},now).state,'open');
  assert.equal(freePhase({live_at:live,free_phase_ends_at:'2027-04-01T12:00:00Z'},now).state,'running');
  assert.deepEqual(freePhase({live_at:live,free_phase_ends_at:'2027-03-15T12:00:00Z'},now),{state:'ending',text:'Endet automatisch am 15.3.2027 (noch 14 Tage)'});
  assert.deepEqual(freePhase({live_at:live,free_phase_ends_at:'2027-02-20T12:00:00Z'},now),{state:'ended',text:'Abgelaufen am 20.2.2027'});
  assert.equal(freePhase({live_at:live,tariff_accepted_at:'2027-01-20T12:00:00Z'},now).state,'tariff');
});
