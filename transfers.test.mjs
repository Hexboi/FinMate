import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8');
const {Transfers:T,Manual:M,Categories:C,Stats:S}=runInNewContext(
  ['manual','categories','stats','transfers'].map(script).join('\n')+'\n;({Transfers,Manual,Categories,Stats})');
const copy=v=>JSON.parse(JSON.stringify(v));
const tx=(localId,cents,date='2025-03-10',extra)=>({localId,cents,date,currency:'EUR',title:'Titolo privato',...extra});
const bank=(id,...transactions)=>({id,status:'ok',balance:{cents:10000},transactions});
const debit=tx('debit',-1200), credit=tx('credit',1200,'2025-03-17');
const rows=(accounts,id)=>accounts.find(a=>a.id===id).transactions;
const raw=data=>[bank('bcc',debit),...M.accounts(data)];
const month=(accounts,data)=>S.month(accounts,data,'2025-03');

test('Scelta esplicita, sette giorni inclusi, importi opposti e ID univoci',()=>{
  const data=M.empty();
  const earlier=tx('earlier',1200,'2025-03-03',{transfer:'possible'});
  const accounts=[bank('bcc',debit,tx('same-bank',1200)),bank('tasca',earlier,credit,
    tx('late',1200,'2025-03-18'),tx('early',1200,'2025-03-02'),tx('bad',1200,'2025-02-30'),
    tx('same-sign',-1200),tx('wrong',1201),tx('fx',1200,undefined,{currency:'USD'}),
    tx('native',1200,undefined,{transfer:'matched'}),tx('dup',1200),tx('dup',900),tx(null,1200))];
  const original=copy(accounts);
  const options=T.candidates(data,accounts,'bcc',debit);
  assert.deepEqual(copy(options.map(p=>p.t.localId)),['earlier','credit']);
  assert.deepEqual(copy(T.apply(data,accounts)),original);
  const next=T.link(data,accounts,'bcc',debit,'tasca',credit);
  assert.equal(data.links,undefined);
  assert.doesNotMatch(JSON.stringify(next.links),/Titolo privato|title|description/);
  const view=T.apply(next,accounts);
  assert.equal(rows(view,'bcc')[0].linked,true);
  assert.equal(rows(view,'tasca')[1].peer,'bcc');
  assert.equal(rows(view,'tasca')[0].transfer,'possible');
  assert.deepEqual(copy(accounts),original);
  assert.equal(T.candidates(next,view,'bcc',debit).length,0);
  assert.throws(()=>T.link(next,accounts,'bcc',debit,'tasca',earlier));
  assert.throws(()=>T.link(data,accounts,'tr',debit,'tasca',credit));
  assert.throws(()=>T.link(data,accounts,'bcc',debit,'tasca',{...credit,date:debit.date}));
  assert.throws(()=>T.link(data,accounts,'bcc',debit,'tasca',tx('dup',1200)));
});

test('Contropartita singola, saldi e statistiche, ripristino delle categorie dopo lo scollegamento',()=>{
  const data=C.assign(M.empty(),'bcc',debit,'food','Pizzeria',false);
  const before=raw(data);
  assert.equal(T.canCreate(data,before,'bcc',debit,'cash'),true);
  const next=copy(T.counterpart(data,before,'bcc',debit,'cash'));
  T.validate(next.links,next.entries);
  const view=T.apply(next,raw(next)), manual=rows(view,'cash')[0];
  assert.equal(manual.title,'Prelievo da BCC');
  assert.equal(manual.cents,1200);
  assert.equal(T.has(next,'cash',manual),true);
  assert.equal(month(view,next).total,11200);
  assert.equal(month(view,next).income,0);
  assert.equal(month(view,next).expenses,0);
  assert.equal(C.get(next,'bcc',rows(view,'bcc')[0]).id,'transfer');
  assert.throws(()=>T.counterpart(next,view,'bcc',debit,'cash'));
  const detached=T.unlink(next,'cash',manual);
  assert.equal(detached.links.length,0);
  assert.equal(detached.entries.length,1);
  assert.equal(next.links.length,1);
  const unlinked=T.apply(detached,raw(detached));
  assert.equal(month(unlinked,detached).income,1200);
  assert.equal(month(unlinked,detached).expenses,1200);
  assert.equal(month(unlinked,detached).categories[0].id,'food');
  assert.equal(T.canCreate(detached,before,'bcc',debit,'cash'),false);
  assert.throws(()=>T.counterpart(detached,before,'bcc',debit,'cash'));
  const cash=rows(unlinked,'cash')[0];
  assert.equal(T.canCreate(detached,unlinked,'cash',cash,'satispay'),false);
  assert.throws(()=>T.counterpart(detached,unlinked,'cash',cash,'satispay'));
  const again=T.link(detached,unlinked,'cash',cash,'bcc',debit);
  assert.deepEqual(again.entries,detached.entries);
  assert.equal(again.entries.length,1);
});

test('Link non più verificabile, ritorno ai flussi e priorità dei giroconti nativi',()=>{
  const data=M.empty();
  const next=T.counterpart(data,raw(data),'bcc',debit,'satispay');
  for (const change of [{date:'2025-03-11'},{cents:-1201},{currency:'USD'},{localId:'changed'},null]) {
    const accounts=[bank('bcc',...(change?[{...debit,...change}]:[])),...M.accounts(next)];
    const view=T.apply(next,accounts), manual=rows(view,'satispay')[0];
    assert.equal(manual.title,'Ricarica da BCC');
    assert.equal(manual.staleLink,true);
    assert.equal(manual.transfer,undefined);
    assert.equal(month(view,next).income,1200);
    assert.equal(T.has(next,'satispay',manual),true);
  }
  const auto={...debit,transfer:'matched',peer:'tr'};
  const view=T.apply(next,[bank('bcc',auto),bank('tr',{...credit,transfer:'matched',peer:'bcc'}),...M.accounts(next)]);
  assert.equal(rows(view,'bcc')[0],auto);
  assert.equal(rows(view,'satispay')[0].staleLink,true);
  assert.equal(month(view,next).income,1200);
  assert.equal(month(view,next).expenses,0);
  assert.equal(T.has(next,'tr',credit),false);
  const duplicate=T.apply(next,[bank('bcc',debit,debit),...M.accounts(next)]);
  assert.ok(rows(duplicate,'bcc').every(t=>t.staleLink && !t.linked));
});

test('Trasferimento verso la carta, nessuna modifica alle coppie già create da Manual',()=>{
  const data=M.save(M.empty(),{wallet:'cash',kind:'transfer',title:'Originale',cents:200,date:'2025-03-17'});
  const accounts=[bank('tasca',credit),...M.accounts(data)];
  const next=T.counterpart(data,accounts,'tasca',credit,'cash');
  assert.equal(next.entries[0].title,'Trasferimento verso TASCA');
  assert.equal(next.entries[0].kind,'out');
  const current=[bank('tasca',credit),...M.accounts(next)];
  const view=T.apply(next,current);
  for(const id of ['satispay','cash']) {
    const original=rows(current,id).find(t=>t.title==='Originale');
    assert.equal(T.has(next,id,original),false);
    assert.ok(rows(view,id).includes(original));
    assert.equal(original.transfer,'matched');
    assert.equal(T.candidates(next,view,id,original).length,0);
  }
});

test('Validazione dei backup, dei riferimenti manuali e delle coppie duplicate',()=>{
  const data=M.empty(), next=T.counterpart(data,raw(data),'bcc',debit,'cash');
  const [a,b]=next.links[0];
  T.validate(undefined,[]);
  T.validate(next.links,next.entries);
  assert.throws(()=>T.validate(next.links,[]));
  assert.throws(()=>T.validate(next.links,[{...next.entries[0],kind:'transfer'}]));
  for (const invalid of [null,{},[[a]],[[a,b],[a,b]],[[a,{...b,cents:1}]],[[a,{...b,currency:'USD'}]],
      [[a,{...b,accountId:'satispay'}]],[[{...a,date:'2025-02-31'},b]],[[{...a,title:'extra'},b]],
      [[{...a,localId:''},b]],[[a,{...a,cents:-a.cents,localId:'second'}]]])
    assert.throws(()=>T.validate(invalid,next.entries));
});

test('Portafoglio rinominato e archiviato, storico intatto e nessun nuovo collegamento',()=>{
  const data=M.rename(M.create(M.empty(),'Ferie'),'bcc','Principale');
  const next=T.counterpart(data,raw(data),'bcc',debit,'w1');
  const renamed=M.rename(next,'w1','Vacanze');
  const hidden=copy(M.archive(renamed,'w1'));
  T.validate(hidden.links,hidden.entries);
  const view=T.apply(hidden,raw(hidden)), peer=rows(view,'w1')[0];
  assert.equal(peer.title,'Ricarica da Principale');
  assert.equal(peer.transfer,'matched');
  assert.equal(month(view,hidden).expenses,0);
  assert.equal(T.canUnlink(hidden,'bcc',debit),false);
  assert.throws(()=>T.unlink(hidden,'w1',peer));
  assert.equal(M.canDelete(hidden,'w1'),false);
  const restored=M.archive(hidden,'w1',false);
  const free=T.unlink(restored,'bcc',debit);
  assert.equal(T.candidates(free,raw(free),'bcc',debit)[0].a.name,'Vacanze');
  const archived=M.archive(free,'w1');
  assert.equal(T.candidates(archived,raw(free),'bcc',debit).length,0);
  assert.equal(T.candidates(archived,raw(free),'w1',rows(raw(free),'w1')[0]).length,0);
  assert.equal(T.canCreate(M.archive(data,'w1'),raw(data),'bcc',debit,'w1'),false);
});

test('Il portafoglio titoli riceve registrazioni reali, le proiezioni restano fuori dai candidati',()=>{
  const original=M.empty(), data=M.setOpening(original,'invest',0);
  assert.equal(T.canCreate(original,raw(data),'bcc',debit,'invest'),false);
  const linked=T.counterpart(data,raw(data),'bcc',debit,'invest');
  assert.equal(rows(T.apply(linked,raw(linked)),'invest')[0].transfer,'matched');
  const view=raw(data);
  const synthetic={...credit,valuation:true};
  rows(view,'invest').push(synthetic,{...credit,investment:true,transfer:'matched',linked:true});
  view.push(bank('tr',{...credit,investment:true,transfer:'matched',linked:true}));
  assert.equal(T.candidates(data,view,'bcc',debit).length,0);
  assert.equal(C.itemKey('invest',synthetic),null);
  assert.throws(()=>C.assign(data,'invest',synthetic,'other'));
  assert.equal(month(view,data).income,0);
});
