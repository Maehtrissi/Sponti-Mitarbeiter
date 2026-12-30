import test from 'node:test';
import assert from 'node:assert/strict';
import {dueProspects,isDue,suggestedStage,swissDay,webLink} from './prospects.ts';
test('Schweizer Datum, auch kurz nach Mitternacht und über den Monat hinaus',()=>{
  assert.equal(swissDay(0,new Date('2026-12-30T23:30:00Z')),'2026-12-31');
  assert.equal(swissDay(7,new Date('2026-12-30T10:00:00Z')),'2027-01-06');
});
test('Fällig sind nur offene Interessenten mit Termin bis heute, älteste zuerst',()=>{
  const today='2027-01-10';
  assert.equal(isDue({next_contact:null,stage:'Neu'},today),false);
  assert.equal(isDue({next_contact:'2027-01-01',stage:'Gewonnen'},today),false);
  const list=[{next_contact:'2027-01-10',stage:'Neu'},{next_contact:'2027-01-11',stage:'Neu'},{next_contact:'2027-01-03',stage:'Interessiert'}];
  assert.deepEqual(dueProspects(list,today).map(p=>p.next_contact),['2027-01-03','2027-01-10']);
});
test('Nach dem ersten Kontakt wird «Kontaktiert» vorgeschlagen, bei einer Notiz nicht',()=>{
  assert.equal(suggestedStage('Neu','Anruf'),'Kontaktiert');
  assert.equal(suggestedStage('Neu','Notiz'),'Neu');
  assert.equal(suggestedStage('Interessiert','Anruf'),'Interessiert');
});
test('Nur echte Weblinks werden verlinkt',()=>{assert.equal(webLink('javascript:alert(1)'),'');assert.equal(webLink('https://a.ch/x'),'https://a.ch/x');});
