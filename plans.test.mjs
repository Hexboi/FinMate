import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const scripts=['manual','plans'].map(name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8'));
const {Manual:M,Plans:P}=runInNewContext(scripts.join('\n')+'\n;({Manual,Plans})');
const plan={title:'Palestra',account:'bcc',kind:'subscription',cents:2599,
  start:'2024-01-31',end:'',frequency:'monthly'};
const fixture={...plan,id:1,done:[]};
const copy=v=>JSON.parse(JSON.stringify(v));
const dates=(data,ym)=>Array.from(P.rows(data,ym),r=>r.date);

test('Fine mese senza slittamento e termine incluso',()=>{
  const data=P.set({}, {...plan,end:'2025-03-31'});
  assert.deepEqual(dates(data,'2023-12'),[]);
  assert.deepEqual(dates(data,'2024-01'),['2024-01-31']);
  assert.deepEqual(dates(data,'2024-02'),['2024-02-29']);
  assert.deepEqual(dates(data,'2024-03'),['2024-03-31']);
  assert.deepEqual(dates(data,'2024-04'),['2024-04-30']);
  assert.deepEqual(dates(data,'2025-02'),['2025-02-28']);
  assert.deepEqual(dates(data,'2025-03'),['2025-03-31']);
  assert.deepEqual(dates(data,'2025-04'),[]);
});

test('Annuale del 29 febbraio: secoli, mesi mancanti e ripristino del giorno originario',()=>{
  const data=P.set({}, {...plan,frequency:'yearly',start:'2000-02-29'});
  assert.deepEqual(dates(data,'2001-02'),['2001-02-28']);
  assert.deepEqual(dates(data,'2004-02'),['2004-02-29']);
  assert.deepEqual(dates(data,'2004-03'),[]);
  assert.deepEqual(dates(data,'2100-02'),['2100-02-28']);
  assert.deepEqual(dates(data,'2400-02'),['2400-02-29']);
});

test('Settimanale a cavallo di anno e cambio ora. Una tantum e ordine per data e titolo',()=>{
  let data=P.set({}, {...plan,account:'satispay',kind:'expense',frequency:'weekly',
    start:'2023-12-31',end:'2024-04-07'});
  assert.deepEqual(dates(data,'2023-12'),['2023-12-31']);
  assert.deepEqual(dates(data,'2024-01'),['2024-01-07','2024-01-14','2024-01-21','2024-01-28']);
  assert.deepEqual(dates(data,'2024-03'),['2024-03-03','2024-03-10','2024-03-17','2024-03-24','2024-03-31']);
  assert.deepEqual(dates(data,'2024-04'),['2024-04-07']);
  data=P.set(data,{...plan,account:'tr',kind:'income',frequency:'once',
    start:'2024-04-07',end:'2024-04-07',title:' Accredito '});
  assert.deepEqual(Array.from(P.rows(data,'2024-04'),r=>r.title),['Accredito','Palestra']);
  assert.deepEqual(dates(data,'2024-05'),[]);
});

test('Completa e riapre una singola data senza registrare entrate o spese, anche dopo modifica',()=>{
  const original=Object.freeze({entries:[],opening:{cash:700},budgets:{'2024-03':{all:4800}}});
  const first=P.set(original,plan);
  const two=P.toggle(P.toggle(first,1,'2024-03-31'),1,'2024-02-29');
  P.validate(copy(two.plans));
  assert.equal(P.rows(two,'2024-02')[0].completed,true);
  assert.equal(P.rows(two,'2024-01')[0].completed,false);
  assert.equal(P.rows(first,'2024-02')[0].completed,false);
  const reloaded=copy(two);
  const edited=P.set(reloaded,{...plan,id:1,title:'Nuovo titolo',start:'2024-01-30',done:[]});
  assert.deepEqual(copy(edited.plans[0].done),['2024-02-29']);
  assert.deepEqual(copy(two.plans[0].done),['2024-02-29','2024-03-31']);
  assert.throws(()=>P.toggle(edited,1,'2024-03-31'));
  const open=P.toggle(edited,1,'2024-02-29');
  assert.equal(P.rows(open,'2024-02')[0].completed,false);
  const clean=P.remove(open,1);
  assert.equal(clean.plans.length,0);
  assert.equal(open.plans.length,1);
  for(const key of Object.keys(original)) {
    assert.equal(clean[key],reloaded[key]);
    assert.deepEqual(clean[key],original[key]);
  }
  assert.equal(original.plans,undefined);
  assert.throws(()=>P.remove(clean,1));
  assert.throws(()=>P.toggle(clean,1,'2024-02-29'));
  assert.throws(()=>P.set(clean,fixture));
});

test('Ripristino: date fuori ricorrenza, duplicati e campi non validi respinti',()=>{
  P.validate(undefined);
  P.validate([]);
  P.validate([{...fixture,done:['2024-02-29']}]);
  for(const invalid of [null,{},[fixture,fixture],[{...fixture,extra:true}],[null]])
    assert.throws(()=>P.validate(invalid));
  for(const patch of [
    {title:''},{title:' '},{title:'x'.repeat(71)},{cents:0},{cents:-1},{cents:1.5},
    {cents:Number.MAX_SAFE_INTEGER+1},{id:0},{id:1.5},{id:'1'},{frequency:'daily'},
    {account:'altro'},{kind:'transfer'},{start:'0000-01-01'},{start:'2023-02-29'},
    {end:'2023-12-31'},{end:'2024-04-31'},{done:undefined},{done:['2024-02-28']},
    {done:['2024-01-31','2024-01-31']},{done:['2023-12-31']},{done:['2024-02-29'],end:'2024-02-28'}
  ]) assert.throws(()=>P.validate([{...fixture,...patch}]));
  assert.throws(()=>P.rows({},'2024-13'));
  assert.throws(()=>P.set({}, {...plan,done:['2024-03-30']}));
});

test('Estremi del calendario e degli interi, ID libero dopo il ripristino',()=>{
  const old={...fixture,account:'tasca',id:Number.MAX_SAFE_INTEGER,cents:Number.MAX_SAFE_INTEGER,
    title:'x'.repeat(70),start:'0001-01-31'};
  const data=P.set({plans:[old]},{...plan,account:'cash',start:'9999-12-31'});
  P.validate(data.plans);
  assert.equal(new Set(data.plans.map(p=>p.id)).size,2);
  assert.deepEqual(dates(data,'0001-02'),['0001-02-28']);
  assert.deepEqual(dates(data,'9999-12'),['9999-12-31','9999-12-31']);
});

test('Scadenze su portafogli attivi, archiviati, assenti e conto titoli',()=>{
  let data=M.create(M.empty(),'Ferie');
  assert.equal(P.accounts(data).includes('invest'),false);
  assert.throws(()=>P.set(data,{...plan,account:'invest'}));
  data=P.set(M.setOpening(data,'invest',0),{...plan,account:'w1'});
  data=P.set(data,{...plan,account:'invest'});
  assert.equal(M.canDelete(data,'w1'),false);
  data=copy(M.archive(M.rename(data,'w1','Vacanze'),'w1'));
  P.validate(data.plans,data);
  assert.throws(()=>P.validate(data.plans,M.empty()));
  assert.equal(P.accounts(data).includes('w1'),false);
  assert.equal(P.accounts(data,true).includes('w1'),true);
  assert.equal(P.rows(data,'2024-01').length,2);
  assert.throws(()=>P.set(data,{...plan,account:'w1'}));
  assert.throws(()=>P.set(data,{...data.plans[0],title:'Cambio'}));
  const done=P.toggle(data,1,'2024-01-31');
  const moved=P.set(done,{...done.plans[0],account:'bcc'});
  assert.equal(moved.plans[0].done.length,1);
  assert.equal(M.canDelete(moved,'w1'),true);
  const clean=M.deleteWallet(moved,'w1');
  P.validate(clean.plans,clean);
  assert.throws(()=>P.validate(data.plans,clean));
  assert.equal(P.remove(done,1).plans.length,1);
});
