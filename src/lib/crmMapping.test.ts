import assert from 'node:assert/strict';
import test from 'node:test';
import {mapCustomer,mapProvider,contactPayload,contactReference,isApprovedProvider,isProviderRequest} from './crmMapping.ts';

test('keeps phone numbers, channel preferences and existing customer IDs',()=>{
  const person=mapCustomer({id:12,Name:'Anna',Email:'anna@example.org',Phone:'+41 079 012 34 56',ContactChannel:'WhatsApp',Interest:'Yoga'});
  assert.equal(person.id,'customer:12');
  assert.equal(person.phone,'+41 079 012 34 56');
  assert.equal(contactPayload(person,true).ContactChannel,'WhatsApp');
  assert.equal(contactPayload(person,true).Phone,'+41 079 012 34 56');
  assert.deepEqual(contactReference(person.id),{customer_id:12,provider_id:null});
});
test('does not invent consent for legacy customers',()=>{
  const person=mapCustomer({id:1,Name:'Legacy',Email:'legacy@example.org',Phone:null,ContactChannel:null});
  assert.equal(person.channel,'');
  assert.equal(contactPayload(person).ContactChannel,null);
});
test('provider IDs, company and course selections stay distinct from customers',()=>{
  const person=mapProvider({id:'0e8ccf9d-1b77-4a42-8c57-f0de53e3cc42',contact:'Tom',company:'Studio',email:'tom@example.org',category:'Yoga & Wellness',offer_type:'Beides'});
  const payload=contactPayload(person,true);
  assert.equal(payload.company,'Studio');assert.equal(payload.contact,'Tom');assert.equal(payload.offer_type,'Beides');
  assert.equal(payload.crm_source,'CRM');
  assert.equal(contactReference(person.id).customer_id,null);
  assert.throws(()=>contactPayload({...person,offer_type:''}));
  assert.throws(()=>contactPayload({...person,interest:'Unknown'}));
});
test('hidden providers stay live and the flag is never sent with a contact save',()=>{
  const person=mapProvider({id:'0e8ccf9d-1b77-4a42-8c57-f0de53e3cc42',contact:'Tom',company:'Studio',email:'tom@example.org',category:'Yoga & Wellness',offer_type:'Beides',crm_status:'Live',hidden_at:'2026-12-29T12:00:00Z'});
  assert.equal(person.hidden_at,'2026-12-29T12:00:00Z');
  assert.equal(isApprovedProvider(person),true);
  assert.equal('hidden_at' in contactPayload(person),false);
  assert.equal(mapProvider({id:person.id}).hidden_at,null);
});
test('rejects invalid contact IDs and invalid email addresses',()=>{
  for(const id of ['customer:abc','provider:1','customer:1:extra','customer:9007199254740993']) assert.throws(()=>contactReference(id));
  const person=mapCustomer({id:1,Name:'Test',Email:'invalid'});
  assert.throws(()=>contactPayload(person));
});

test('website submissions remain requests until staff confirm them',()=>{
  const request=mapProvider({id:'0e8ccf9d-1b77-4a42-8c57-f0de53e3cc42',contact:'Tom',company:'Studio',email:'tom@example.org',category:'Yoga & Wellness',offer_type:'Beides'});
  for(const status of ['Neu','Kontaktiert','Gespräch','Abgelehnt']) {
    assert.equal(isProviderRequest({...request,status}),true);
    assert.equal(isApprovedProvider({...request,status}),false);
  }
  const approved={...request,status:'Partner'};
  assert.equal(isApprovedProvider(approved),true);
  assert.equal(isProviderRequest(approved),false);
  const live={...request,status:'Live'};
  assert.equal(isApprovedProvider(live),true);
  assert.equal(isProviderRequest(live),false);
  assert.equal(isApprovedProvider({...approved,archived_at:'2026-10-04T10:00:00Z'}),false);
  assert.equal(isProviderRequest({...request,archived_at:'2026-10-04T10:00:00Z'}),false);
});

test('provider website is optional and accepts only web links',()=>{
  const provider=mapProvider({id:'0e8ccf9d-1b77-4a42-8c57-f0de53e3cc42',contact:'Tom',company:'Studio',email:'tom@example.org',category:'Yoga & Wellness',offer_type:'Beides',website_url:'https://example.org/kurse'});
  assert.equal(contactPayload(provider).website_url,'https://example.org/kurse');
  assert.equal(contactPayload({...provider,website_url:''}).website_url,'');
  assert.throws(()=>contactPayload({...provider,website_url:'javascript:alert(1)'}));
  assert.throws(()=>contactPayload({...provider,website_url:'https://user:password@example.org'}));
});
test('provider locations round-trip, trim and retain legacy compatibility',()=>{
 const person=mapProvider({id:'0e8ccf9d-1b77-4a42-8c57-f0de53e3cc42',contact:'Tom',company:'Studio',email:'tom@example.org',category:'Yoga & Wellness',offer_type:'Beides',location:'  Bahnhofstrasse 10, 6300 Zug  '});
 assert.equal(contactPayload(person).location,'Bahnhofstrasse 10, 6300 Zug');
 assert.equal(contactPayload({...person,location:undefined}).location,'');
 assert.throws(()=>contactPayload({...person,location:'a'.repeat(301)}));
});
