import test from 'node:test';
import assert from 'node:assert/strict';
import { matchTransfers } from './giroconti.mjs';

// Identificativi sintetici, nessuna chiamata a istituti o servizi.
const iban = 'DE00 0000 0000 0000 0000 11';
const other = 'DE00 0000 0000 0000 0000 22';
const b = Object.freeze({date:'2026-03-27', currency:'EUR', cents:-1500, title:'Bonifico', partyIban:iban});
const t = Object.freeze({date:'2026-03-30', currency:'EUR', cents:1500, title:'Accredito'});

function pair(bcc, tr, status, own = iban) {
  const a = Object.freeze([Object.freeze(bcc)]), z = Object.freeze([Object.freeze(tr)]);
  const result = matchTransfers(a, z, own);
  assert.notEqual(result.bcc, a);
  assert.notEqual(result.tr, z);
  assert.notEqual(result.bcc[0], bcc);
  assert.notEqual(result.tr[0], tr);
  assert.deepEqual(result, {
    bcc:[status ? {...bcc, transfer:status, peer:'tr'} : bcc],
    tr:[status ? {...tr, transfer:status, peer:'bcc'} : tr]
  });
}

test('Importi opposti, IBAN esplicito, date di venerdì e lunedì. Input immutabili', () => {
  pair(b,t,'matched');
  pair({...b,cents:1500,date:t.date,partyIban:null,description:'Da de00-0000-0000-0000-0000-11.'},
       {...t,cents:-1500,date:b.date,title:''},'matched');
  pair({...b,partyIban:null,title:'Destinatario '+iban.replaceAll(' ','')},t,'matched');
  pair(b,{...t,date:'2026-03-31'},'matched');
});

test('Il confronto usa le date contabili e lascia due IBAN testuali diversi da verificare',()=>{
  pair({...b,date:'2026-03-23',bookingDate:'2026-03-30'},t,'matched');
  pair({...b,bookingDate:'2026-03-25'},t);
  pair({...b,partyIban:null,description:other+' / '+iban},t,'possible');
  pair({...b,partyIban:null,description:'IBAN'+iban,title:iban},t,'matched');
  pair({...b,partyIban:null,description:'IBAN DE 00 0000 0000 0000 0000 11'},t,'matched');
});

test('Il nome esplicito di Trade Republic senza prova IBAN è solo un indizio', () => {
  pair({...b,partyIban:null,title:'Trade Republic Bank GmbH'},t,'possible');
  pair({...b,description:'Bonifico TRADE-REPUBLIC'},t,'possible',null);
  pair({...b,partyIban:other,description:'Trade Republic '+iban},t);
  pair({...b,partyIban:null,description:'Bonifico TR'},t);
  pair({...b,partyIban:null,description:iban+'9'},t);
  pair({...b,partyIban:null},t);
});

test('Nessuna etichetta per importo, valuta, data o segno incompatibili', () => {
  for (const fields of [{cents:-1500},{cents:1499},{currency:'USD'},{date:null},
                        {date:'2026-04-01'},{date:'2026-02-30'}]) pair(b,{...t,...fields});
  pair({...b,date:null},t);
  pair({...b,cents:0},{...t,cents:0});
  pair({...b,cents:-1.5},{...t,cents:1.5});
  assert.deepEqual(matchTransfers([b],[],iban),{bcc:[b],tr:[]});
});

test('Ambiguità da entrambi i lati, anche tra giorni adiacenti e prove diverse', () => {
  for (const [left,right] of [
    [[b,b],[t]], [[b],[t,t]], [[b],[t,{...t,date:b.date}]],
    [[b,{...b,partyIban:null,description:'TradeRepublic'}],[t]]
  ]) {
    const result = matchTransfers(left,right,iban);
    assert.deepEqual(result.bcc,left.map(row=>({...row,transfer:'possible',peer:'tr'})));
    assert.deepEqual(result.tr,right.map(row=>({...row,transfer:'possible',peer:'bcc'})));
  }
});

test('Rapporti indipendenti, ordine invariato e rivalutazione senza etichette residue', () => {
  const unlinked = {...b,partyIban:other};
  const left = [unlinked,b,{...b,cents:2500}], right = [{...t,cents:-2500},t];
  const result = matchTransfers(left,right,iban);
  assert.deepEqual(result.bcc.map(row=>row.transfer),[undefined,'matched','matched']);
  assert.deepEqual(result.tr.map(row=>row.cents),[-2500,1500]);
  assert.deepEqual(matchTransfers(result.bcc,[],iban),{bcc:left,tr:[]});
});

test('Molti importi uguali conservano ogni occorrenza senza scegliere la prima', () => {
  const size=12000;
  const result=matchTransfers(Array(size).fill(b),Array(size).fill(t),iban);
  for(const rows of Object.values(result)) {
    assert.equal(rows.length,size);
    assert.ok(rows.every(row=>row.transfer==='possible'));
  }
});
