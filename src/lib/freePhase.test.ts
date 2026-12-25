import test from 'node:test';
import assert from 'node:assert/strict';
import {freePhase} from './freePhase.ts';
const now=Date.parse('2027-03-01T12:00:00Z');
test('Gratisphase läuft nach 2 Monaten weiter, bis sie beendet wird',()=>{
  assert.equal(freePhase(undefined,now).state,'none');
  assert.equal(freePhase({live_at:'2027-02-01T12:00:00Z'},now).state,'running');
  const overdue=freePhase({live_at:'2026-12-09T12:00:00Z'},now);
  assert.equal(overdue.state,'overdue');
  assert.match(overdue.text,/9\.2\.2027/);
  assert.equal(freePhase({live_at:'2026-12-09T12:00:00Z',free_phase_ends_at:'2027-03-15T12:00:00Z'},now).text,'Endet am 15.3.2027 (noch 14 Tage)');
  assert.equal(freePhase({live_at:'2026-12-09T12:00:00Z',free_phase_ends_at:'2027-02-20T12:00:00Z'},now).state,'ended');
  assert.equal(freePhase({live_at:'2026-12-09T12:00:00Z',tariff_accepted_at:'2027-01-20T12:00:00Z'},now).state,'tariff');
});
