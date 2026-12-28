import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import D from './android/duplicates.js';

// Stesso blocco senza DOM usato da BudgetAlerts.afterSync.
const read=name=>readFileSync(new URL('./android/'+name,import.meta.url),'utf8');
const core=read('index.html').split('<script id="ledgerCore">')[1].split('</script>')[0]
  .replace(/\/\* ([\w-]+\.js) \*\//g,(_,name)=>read(name));
const {Manual,Categories,Transfers,Splits,Stats,Budgets,Investments,beforeDuplicates,projectedAccounts:view,syncedBudgetIds}=runInNewContext(
  core+'\n;({Manual,Categories,Transfers,Splits,Stats,Budgets,Investments,beforeDuplicates,projectedAccounts,syncedBudgetIds})');
const clone=v=>JSON.parse(JSON.stringify(v));
const date='2025-03-15', month=date.slice(0,7), key='a'.repeat(64), other='b'.repeat(64);
const tx=(localId,props={})=>({localId,date,dateKind:'operazione',cents:-1000,currency:'EUR',
  title:'Negozio prova',duplicateKey:key,duplicateAuto:true,...props});
const bank=(id,...transactions)=>({id,status:'ok',balance:{currency:'EUR',cents:2000},transactions});
const a=tx('a'), b=tx('b'), banks=[bank('tasca',b,a)];
const rows=view=>view.find(x=>x.id==='tasca').transactions;
const first=(data,raw=banks)=>D.groups(data,raw)[0];

test('La coppia automatica riduce le sole spese, conserva il saldo e non supera il budget',()=>{
  const data=Budgets.set(Manual.empty(),month,'all',1000), copy=clone([data,banks]);
  const group=first(data);
  assert.ok(group.automatic && group.merged && !group.manual && !group.blocked);
  assert.equal(group.keep,a);
  const merged=view(data,banks);
  assert.equal(rows(merged).length,1);
  assert.equal(rows(merged)[0].duplicateMerged,true);
  assert.equal(Stats.month(merged,data,month).expenses,1000);
  assert.equal(Stats.month(merged,data,month).total,2000);
  assert.deepEqual(clone(Budgets.over(Budgets.rows(data,merged,month))),[]);
  assert.deepEqual(clone(syncedBudgetIds(data,banks,month)),[]);
  const apart=clone(D.decide(data,banks,key,null)), separated=view(apart,banks);
  assert.deepEqual(apart.cardDuplicates,{[key]:'separate'});
  assert.ok(first(apart).manual && first(apart).automatic && !first(apart).merged);
  assert.ok(rows(separated).length===2 && rows(separated).every(t=>t.duplicateSeparated));
  assert.deepEqual(clone(Budgets.over(Budgets.rows(apart,separated,month))),['all']);
  assert.deepEqual(clone(syncedBudgetIds(apart,banks,month)),['all']);
  assert.deepEqual(clone([data,banks]),copy);
});

test('La decisione manuale segue la chiave fra letture, mai la posizione o il solo titolo',()=>{
  const raw=[bank('tasca',tx('b',{duplicateAuto:false}),tx('a',{duplicateAuto:false}))];
  const initial=Manual.empty();
  assert.equal(D.apply(initial,raw),raw);
  const saved=clone(D.decide(initial,raw,key,'a'));
  D.validate(saved.cardDuplicates);
  assert.deepEqual(saved.cardDuplicates,{[key]:'merge'});
  const next=[bank('tasca',tx('x',{duplicateAuto:false}),tx('w',{duplicateAuto:false}),
    tx('c',{duplicateKey:other,duplicateAuto:false}),tx('d',{duplicateKey:other,duplicateAuto:false}))];
  assert.ok(first(saved,next).manual && first(saved,next).merged && !first(saved,next).automatic);
  assert.deepEqual(rows(D.apply(saved,next)).map(t=>t.localId),['w','c','d']);
  assert.equal(rows(D.apply(saved,[bank('tasca',a)])).length,1);
  assert.throws(()=>D.decide(saved,next,key,'a'));
  assert.throws(()=>D.decide(saved,banks,other,null));
  const apart=D.decide(saved,next,key,null);
  assert.equal(rows(D.apply(apart,next)).length,4);
  assert.equal(saved.cardDuplicates[key],'merge');
});

test('Solo due righe TASCA con ID univoci, dettagli coerenti e segnale Java valido',()=>{
  const data={cardDuplicates:{[key]:'merge'}};
  const invalid=[[bank('bcc',a,b)],[bank('tasca',a),bank('tasca',b)],[bank('tasca',a,b,tx('c'))],
    [bank('tasca',a,b,tx('a',{duplicateKey:undefined}))]];
  for(const change of [{localId:'a'},{localId:''},{date:'2025-03-16'},{dateKind:'valuta'},
    {title:'Altro'},{cents:1000},{cents:-999},{currency:'USD'},{duplicateKey:other},{duplicateAuto:false}])
    invalid.push([bank('tasca',a,{...b,...change})]);
  for(const change of [{date:null},{date:'2025-02-29'},{dateKind:'altro'},{title:' '},{currency:'USD'},
    {cents:0},{cents:10.1},{cents:2**53},{duplicateKey:key.toUpperCase()},{duplicateKey:undefined},{duplicateAuto:1}])
    invalid.push([bank('tasca',{...a,...change},{...b,...change})]);
  for(const raw of invalid){
    assert.equal(D.groups(data,raw).length,0);
    assert.equal(D.apply(data,raw),raw);
    assert.throws(()=>D.decide(data,raw,key,'a'));
  }
  assert.equal(D.apply(null,banks),banks);
});

test('La categoria manuale prevale e due sottocategorie diverse sospendono anche una conferma',()=>{
  const food=Categories.assign(Manual.empty(),'tasca',b,'food','Pizzeria');
  assert.equal(first(food).keep,b);
  assert.throws(()=>D.decide(food,banks,key,'a'));
  const saved=D.decide(food,banks,key,'b');
  assert.equal(Stats.month(view(saved,banks),saved,month).categories[0].id,'food');
  const same=Categories.assign(saved,'tasca',a,'food','Pizzeria');
  assert.ok(first(same).merged && !first(same).blocked);
  const conflict=Categories.assign(saved,'tasca',a,'food','Caffetteria');
  assert.ok(first(conflict).blocked && !first(conflict).merged);
  assert.equal(rows(D.apply(conflict,banks)).length,2);
  assert.throws(()=>D.decide(conflict,banks,key,'a'));
  assert.equal(D.decide(conflict,banks,key,null).cardDuplicates[key],'separate');
});

test('Un giroconto mantiene entrambe le gambe, anche se la controparte scompare temporaneamente',()=>{
  const peer=tx('credit',{duplicateKey:undefined,cents:1000}), raw=[...banks,bank('bcc',peer)];
  const linked=Transfers.link(Manual.empty(),raw,'tasca',b,'bcc',peer);
  assert.equal(first(linked,raw).keep,b);
  assert.throws(()=>D.decide(linked,raw,key,'a'));
  const projected=view(clone(linked),raw), m=Stats.month(projected,linked,month);
  assert.ok(rows(projected)[0].linked && rows(projected)[0].duplicateMerged);
  assert.equal(m.income,0);
  assert.equal(m.expenses,0);
  assert.ok(rows(view(linked,banks))[0].staleLink);
  const conflict=Categories.assign(linked,'tasca',a,'home');
  assert.ok(first(conflict,raw).blocked && !first(conflict,raw).merged);
});

test('Frazionamenti protetti sia come origine sia come controparte',()=>{
  const parts=[{id:'food',cents:400},{id:'home',cents:600}];
  const split=Splits.set(Manual.empty(),banks,'tasca',b,parts);
  assert.equal(first(split).keep,b);
  const merged=view(split,banks);
  assert.equal(rows(merged)[0].split.length,2);
  assert.equal(Stats.month(merged,split,month).expenses,1000);
  const both=Splits.set(split,banks,'tasca',a,parts);
  assert.ok(first(both).blocked && !first(both).merged);
  const source=tx('credit',{duplicateKey:undefined,cents:1500}), raw=[...banks,bank('bcc',source)];
  const reverse=Splits.set(Manual.empty(),raw,'bcc',source,
    [{cents:1000,peer:{...b,accountId:'tasca'}},{cents:500,id:'income'}]);
  assert.equal(first(reverse,raw).keep,b);
  const result=view(reverse,raw);
  assert.ok(rows(result)[0].splitPeer);
  assert.equal(Stats.month(result,reverse,month).income,500);
  assert.equal(Stats.month(result,reverse,month).expenses,0);
});

test('Il rimborso ripetuto e le due spese di un altro conto restano indipendenti',()=>{
  const credit=bank('tasca',tx('x',{cents:1000}),tx('y',{cents:1000}));
  const raw=[credit,bank('bcc',a,b)], data=Manual.empty(), result=view(data,raw);
  const summary=Stats.month(result,data,month);
  assert.equal(summary.income,1000);
  assert.equal(summary.expenses,2000);
  assert.equal(summary.total,4000);
  assert.equal(rows(result).length,1);
  assert.equal(result.find(x=>x.id==='bcc').transactions.length,2);
});

test('Backup preesistenti accettati, chiavi o istruzioni sconosciute respinte',()=>{
  for(const value of [undefined,{},{[key]:'merge',[other]:'separate'}])D.validate(value);
  for(const value of [null,false,[],1,'merge',{[key]:null},{[key]:'a'},{[key]:'MERGE'},
    {[key]:{keep:'a'}},{[key.toUpperCase()]:'merge'},{[key.slice(1)]:'merge'},JSON.parse('{"__proto__":"merge"}')])
    assert.throws(()=>D.validate(value));
});

test('Due accrediti generici restano visibili fino a conferma e si possono separare',()=>{
  const credit=id=>tx(id,{title:'Accredito',cents:1000,duplicateAuto:false});
  const raw=[bank('tasca',credit('prima'),credit('seconda'))], data=Manual.empty();
  assert.equal(rows(view(data,raw)).length,2);
  const merged=D.decide(data,raw,key,first(data,raw).keep.localId);
  assert.equal(rows(view(merged,raw)).length,1);
  assert.equal(rows(view(D.decide(merged,raw,key,null),raw)).length,2);
  assert.equal(rows(raw).length,2);
});

// Proposte locali. Nessuna decisione viene dedotta da titolo e importo.
const plain=(id,change={})=>({localId:id,title:'Negozio prova',date,dateKind:'operazione',
  cents:-1000,currency:'EUR',...change});
test('Stessi ID locali su più conti non si contaminano, incluse voci storiche senza indizi nativi',()=>{
  const data=Manual.empty(), raw=['bcc','tasca','tr'].map(id=>bank(id,plain('b'),plain('a')));
  const groups=D.groups(data,raw);
  assert.deepEqual(groups.map(g=>g.accountId),['bcc','tasca','tr']);
  assert.ok(groups.every(g=>!g.automatic && !g.merged));
  const saved=clone(D.decide(data,raw,groups[0].key,'a'));
  D.validate(saved.cardDuplicates);
  const projected=view(saved,raw);
  assert.deepEqual(clone(projected.slice(0,3).map(a=>a.transactions.length)),[1,2,2]);
  assert.equal(Stats.month(projected,saved,month).expenses,5000);
  assert.equal(projected[0].balance.cents,2000);
  assert.ok(projected[0].transactions[0].duplicateMerged);
  assert.equal(D.groups(saved,raw.slice().reverse()).find(g=>g.merged).accountId,'bcc');
  assert.equal(D.groups(saved,[bank('bcc',plain('c'),plain('b'))])[0].merged,false);
  assert.equal(D.apply(saved,[bank('bcc',plain('a'))])[0].transactions.length,1);
  assert.ok(D.groups(D.decide(data,raw,groups[1].key,null),banks)[0].separated);
});

test('Contanti, Satispay e portafogli personali correggono il saldo solo dopo conferma e in modo reversibile',()=>{
  for(const [wallet,kind] of [['cash','out'],['satispay','in'],['w1','out']]){
    let data=Manual.create(Manual.empty(),'Viaggi');
    const entry={wallet,kind,cents:1000,title:'Negozio prova',date};
    data=Manual.save(Manual.save(data,entry),entry);
    const raw=Manual.accounts(data), group=D.groups(data,raw)[0];
    const account=d=>view(d,[]).find(a=>a.id===wallet);
    const cents=kind==='in'?1000:-1000;
    assert.equal(account(data).balance.cents,2*cents);
    assert.ok(!group.merged && !group.automatic && group.isManual);
    const saved=clone(D.decide(data,raw,group.key,1));
    D.validate(saved.cardDuplicates);
    assert.equal(account(saved).balance.cents,cents);
    assert.equal(account(saved).transactions.length,1);
    assert.equal(Stats.month(view(saved,[]),saved,month).total,cents);
    assert.deepEqual(clone(saved.entries),clone(data.entries));
    const extra=Manual.save(saved,entry);
    assert.equal(account(extra).balance.cents,2*cents);
    assert.deepEqual(clone(account(extra).transactions.map(t=>t.manualId)),[3,1]);
    assert.equal(account(Manual.save(data,entry)).transactions.length,3);
    const separate=D.decide(saved,raw,group.key,null);
    assert.equal(account(separate).balance.cents,2*cents);
    assert.equal(account(separate).transactions.length,2);
    const archived=Manual.archive(saved,wallet,true);
    assert.equal(account(archived).balance.cents,cents);
    assert.throws(()=>D.decide(archived,Manual.accounts(archived),group.key,null));
    assert.deepEqual(clone(Manual.save(separate,{...entry,id:1,title:'Aggiornato'}).cardDuplicates),{});
    assert.deepEqual(clone(Manual.remove(separate,2).cardDuplicates),{});
    assert.equal(saved.cardDuplicates[group.key],'merge');
  }
});

test('Niente confronti tra portafogli, su gruppi ambigui o su movimenti speciali',()=>{
  const left=plain('a'), right=plain('b');
  for(const change of [{transfer:'possible'},{transfer:'matched'},{linked:true},{investment:true},{plan:true},
    {valuation:true},{splitPeer:true},{staleSplit:true},{dateKind:'valuta'},{title:'Diverso'},{cents:1000}]){
    assert.equal(D.groups({},[bank('tr',left,{...right,...change})]).length,0);
  }
  assert.equal(D.groups({},[bank('tr',left,right,plain('c'))]).length,0);
  assert.equal(D.groups({},[bank('tr',left),bank('bcc',right)]).length,0);
  assert.equal(D.groups({trPlan:{items:[left]}},[bank('tr',left,right)]).length,0);
  const raw=[bank('bcc',left,right)];
  const split=Splits.set(Manual.empty(),raw,'bcc',right,[{id:'home',cents:500},{id:'food',cents:500}]);
  assert.equal(D.groups(split,raw).length,0);
  const tagged=Categories.assign(Manual.empty(),'bcc',right,'food');
  assert.equal(first(tagged,raw).keep,right);
  const conflict=Categories.assign(tagged,'bcc',left,'home');
  assert.throws(()=>D.decide(conflict,raw,first(conflict,raw).key,right.localId));
  for(const k of ['m:cash:2:1','m:cash:1:1','m:w0:1:2','b:cash:a:b','m:cash:1:2:3','m:cash:1:02','b:tr:a:a'])
    assert.throws(()=>D.validate({[k]:'merge'}));
});

test('Il doppione registrato dopo la valutazione di oggi non cambia il valore di mercato',()=>{
  const date='2025-04-04', entry={wallet:'invest',date,kind:'in',title:'Cedro',cents:1250};
  let data=Manual.save(Investments.opening(Manual.empty(),3000),entry);
  data=Investments.mark(data,date,4500,beforeDuplicates(data,[]));
  data=Manual.save(data,entry);
  const raw=beforeDuplicates(data,[]), [group]=D.groups(data,raw);
  assert.equal(raw.find(a=>a.id==='invest').balance.cents,5750);
  const merged={...data,cardDuplicates:{[group.key]:'merge'}};
  const account=view(merged,[]).find(a=>a.id==='invest');
  assert.equal(account.balance.cents,4500);
  assert.equal(account.transactions.find(t=>t.valuation).cents,250);
  const again=Investments.mark(merged,date,4650,beforeDuplicates(merged,[]));
  assert.equal(view(again,[]).find(a=>a.id==='invest').balance.cents,4650);
});

test('Titoli manuali, ogni accorpamento modifica solo la prima rettifica utile o il saldo successivo',()=>{
  let data=Investments.mark(Manual.empty(),'2025-03-10',2000);
  data=Investments.mark(data,'2025-03-21',5000);
  for(const [date,cents,kind] of [['2025-03-08',400,'in'],['2025-03-10',250,'out'],
      ['2025-03-20',300,'in'],['2025-03-24',100,'out']]){
    const entry={date,cents,kind,wallet:'invest',title:'Prova'};
    data=Manual.save(Manual.save(data,entry),entry);
  }
  const raw=beforeDuplicates(data,[]), original=clone(raw), choices=D.groups(data,raw);
  assert.equal(choices.length,4);
  const values=d=>{
    const account=view(d,[]).find(a=>a.id==='invest');
    return [account.balance.cents,...account.transactions.filter(t=>t.valuation).map(t=>t.cents)];
  };
  assert.deepEqual(values(data),[4800,1700,2400]);
  const merged=choices.reduce((d,g)=>D.decide(d,raw,g.key,g.keep.manualId),data);
  D.validate(merged.cardDuplicates);
  assert.deepEqual(values(clone(merged)),[4900,1850,2700]);
  assert.deepEqual(values(D.decide(merged,raw,'m:invest:3:4',null)),[4900,2100,2700]);
  const restored=choices.reduce((d,g)=>D.decide(d,raw,g.key,null),merged);
  assert.deepEqual(values(restored),values(data));
  assert.deepEqual(clone(merged.investments),clone(data.investments));
  assert.deepEqual(clone(raw),original);
});

test('Titoli, rettifiche, operazioni bancarie e giroconti sono esclusi',()=>{
  const data=Investments.mark(Manual.empty(),date,0);
  for(const field of [{valuation:true},{investment:true},{transfer:'matched',peer:'tr'},
      {localId:'bank'},{peer:'tr'},{plan:true},{linked:true},{splitPeer:true}]){
    const transactions=[1,2].map(manualId=>({...plain(undefined),manualId,...field}));
    const account={...bank('invest',...transactions),manual:true};
    assert.equal(D.groups(data,[account]).length,0);
  }
});
