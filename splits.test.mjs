import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8');
const {Manual:M,Categories:C,Transfers:T,Splits:S,Stats,Budgets}=runInNewContext(
  ['manual','categories','transfers','splits','stats','budgets'].map(script).join('\n')+
  '\n;({Manual,Categories,Transfers,Splits,Stats,Budgets})');
const clone=v=>JSON.parse(JSON.stringify(v));
const date='2025-03-10', month='2025-03';
const tx=(localId,cents,extra)=>({localId,cents,date,currency:'EUR',title:'Descrizione privata',...extra});
const bank=(id,...transactions)=>({id,status:'ok',balance:{cents:10000,currency:'EUR'},transactions});
const debit=tx('pos',-1234), credit=tx('rimborso',500);
const banks=[bank('bcc',debit),bank('tasca',credit)];
const raw=(data,b=banks)=>[...b,...M.accounts(data)];
const show=(data,b)=>S.apply(data,T.apply(data,raw(data,b)));
const first=(accounts,id)=>accounts.find(a=>a.id===id).transactions[0];
const food=cents=>({cents,id:'food',sub:'Pizzeria'});
const part=(t,id='tasca')=>({cents:Math.abs(t.cents),peer:{accountId:id,...t}});
const verify=data=>S.validate(data.splits,data.entries,data.links,data);
const save=(data,parts)=>S.set(data,show(data),'bcc',debit,parts);
const split=[food(734),part(credit)];

test('Quote esatte, statistiche e budget per categoria, giroconto escluso dai flussi',()=>{
  const data=Budgets.set(C.assign(M.empty(),'bcc',debit,'other'),'2025-03','food',500);
  const old=clone(data), next=clone(save(data,[food(501),{id:'home',cents:233},part(credit)]));
  verify(next);
  assert.deepEqual(clone(data),old);
  assert.doesNotMatch(JSON.stringify(next.splits),/privata|title|balance/);
  const accounts=show(next), origin=first(accounts,'bcc'), peer=first(accounts,'tasca');
  assert.equal(accounts[0].transactions.length,1);
  assert.equal(origin.cents,-1234);
  assert.deepEqual(clone(origin.split.map(p=>p.cents)),[-501,-233,-500]);
  assert.equal(origin.split[0].category.sub,'Pizzeria');
  assert.equal(origin.split[2].peer,'tasca');
  assert.equal(peer.transfer,'matched');
  assert.equal(peer.splitPeer,true);
  const detail=Stats.month(accounts,next,month);
  assert.deepEqual([detail.total,detail.income,detail.expenses,detail.savings],[20000,0,734,-734]);
  assert.deepEqual(clone(detail.categories.map(g=>[g.id,g.cents])),[['food',501],['home',233]]);
  assert.equal(Budgets.rows(next,accounts,month)[0].spent,501);
  assert.equal(Stats.series(accounts,next,month).at(-1).expenses,734);
  const restored=S.remove(next,'tasca',peer);
  assert.equal(C.get(restored,'bcc',first(show(restored),'bcc')).id,'other');
  assert.equal(Stats.month(show(restored),restored,month).expenses,1234);
});

test('Controparte manuale nuova in un mese diverso, modifica e annullamento senza duplicazioni',()=>{
  const original=M.empty(), create={create:'satispay',cents:500,date:'2025-04-04'};
  const data=clone(save(original,[food(734),create])), view=show(data), source=first(view,'bcc');
  assert.equal(data.entries[0].date,create.date);
  assert.equal(view.find(a=>a.id==='satispay').balance.cents,500);
  assert.equal(Stats.month(view,data,'2025-04').income,0);
  assert.equal(Stats.series(view,data,'2025-04').at(-2).wealth,20000);
  assert.ok(!S.canCreate(data,view,'bcc',source,500,'satispay',create.date));
  assert.throws(()=>save(data,[food(734),create]));
  const parts=S.find(data,'bcc',source).parts;
  const again=S.set(data,view,'bcc',source,clone(parts));
  assert.deepEqual(clone(again),data);
  const edited=S.set(data,view,'bcc',source,[{cents:734,id:'home'},parts[1]]);
  assert.equal(edited.entries.length,1);
  const detached=S.remove(edited,'bcc',source);
  assert.equal(detached.entries.length,1);
  assert.equal(Stats.month(show(detached),detached,'2025-04').income,500);
  assert.equal(original.entries.length,0);
});

test('Controparti esistenti, duplicati e data estesa esplicita, anche da un portafoglio',()=>{
  const data=M.save(M.empty(),{kind:'in',wallet:'cash',cents:500,date});
  const far=tx('tardi',500,{date:'2025-04-10'}), near=tx('limite',500,{date:'2025-03-17'});
  const view=show(data,[bank('bcc',debit,credit),bank('tr',far,near,tx('no',-500),
    tx('fx',500,{currency:'USD'}),tx('a',500),tx('a',501),tx('locked',500,{transfer:'matched'}))]);
  const options=all=>S.candidates(data,view,'bcc',debit,500,all).map(p=>p.t.localId || p.a.id);
  assert.deepEqual(clone(options(false)),['cash','limite']);
  assert.deepEqual(clone(options(true)),['cash','limite','tardi']);
  assert.equal(S.canCreate(data,view,'bcc',debit,500,'cash'),false);
  assert.equal(S.canCreate(data,raw(M.empty()),'bcc',debit,500,'cash'),false);
  const cash=first(view,'cash');
  const next=S.set(data,view,'bcc',debit,[part(far,'tr'),food(234),part(cash,'cash')]);
  assert.equal(next.entries.length,1);
  verify(next);
  const reverse=S.set(data,view,'cash',cash,[{id:'income',cents:200},{create:'satispay',cents:300}]);
  assert.equal(reverse.entries[0].kind,'out');
  assert.equal(first(show(reverse),'satispay').cents,-300);
  assert.equal(Stats.month(show(reverse),reverse,month).income,700);
  assert.throws(()=>S.set(data,view,'cash',cash,[food(200),{cents:300,create:'cash'}]));
});

test('Univocità e priorità dei giroconti originari anche dopo variazioni della banca',()=>{
  const data=save(M.empty(),split);
  const other=tx('altro',-500);
  const original=[bank('bcc',debit,other),bank('tasca',credit)];
  const rows=show(data,original);
  for(const view of [rows,raw(data,original)]){
    assert.equal(T.candidates(data,view,'bcc',other).length,0);
    assert.equal(T.canCreate(data,view,'bcc',debit,'cash'),false);
    assert.throws(()=>T.link(data,view,'bcc',other,'tasca',credit));
    assert.throws(()=>S.set(data,view,'tasca',credit,[food(200),food(300)]));
  }
  for(const changes of [[],[credit,credit],[{...credit,cents:501}],[{...credit,date:'2025-03-11'}],
    [{...credit,transfer:'matched',peer:'tr'}]]){
    const stale=show(data,[bank('bcc',debit),bank('tasca',...changes)]);
    assert.equal(first(stale,'bcc').staleSplit,true);
    assert.equal(first(stale,'bcc').split,undefined);
    assert.equal(Stats.month(stale,data,month).expenses,1234);
    if(changes[0]?.transfer)assert.equal(first(stale,'tasca').transfer,'matched');
  }
  assert.equal(first(show(data),'bcc').split.length,2);
  const linked=T.link(M.empty(),raw({},original),'bcc',other,'tasca',credit);
  assert.throws(()=>S.set(linked,raw(linked,original),'bcc',debit,split));
  assert.throws(()=>verify({...data,links:linked.links}));
});

test('Categorie personalizzate rinominate e archiviate mantengono lo storico',()=>{
  const custom=C.create(C.create(M.empty(),'Hobby'),'Pesca','c1');
  const choice={cents:500,id:'c1',sub:'s1'};
  const saved=save(custom,[food(734),choice]);
  const archived=clone(C.archive(C.rename(saved,'c1','Sportello','s1'),'c1',true,'s1'));
  verify(archived);
  assert.equal(first(show(archived),'bcc').split[1].category.sub,'Sportello');
  verify(save(archived,[{cents:734,id:'other'},choice]));
  assert.throws(()=>save(C.archive(custom,'c1',true),[food(734),choice]));
});

test('Convalida backup rigorosa e salvataggio atomico anche con errori dopo una creazione',()=>{
  const data=M.empty(), fresh={cents:500,create:'cash'};
  const saved=save(data,[food(734),fresh]), [row]=saved.splits;
  S.validate(undefined);
  for(const invalid of [null,{},[],[food(1234)],[food(734),food(499)],[food(734),food(501)],
    [fresh,food(1)],[food(234),fresh,fresh],[food(234),part(credit),part(credit)],
    [food(735),part(credit)],[food(734),{...fresh,date:'2025-02-31'}],[food(734),{...fresh,create:'tr'}],
    [food(734),{...food(500),sub:'altro'}],[food(734),{id:'transfer',cents:500}],
    [food(734),{...part(credit),peer:{accountId:'tasca',...credit,cents:-500}}],
    ...[0,-1,0.5,'1',NaN,Number.MAX_SAFE_INTEGER+1].map(n=>[food(n),food(1234-n)])])
    assert.throws(()=>save(data,invalid));
  assert.equal(data.entries.length,0);
  assert.throws(()=>verify({...saved,entries:[]}));
  for(const splits of [null,{},[row,row],[{...row,extra:true}],[{...row,source:{...row.source,title:'extra'}}],
    [{...row,parts:[food(734),fresh]}],[{...row,source:{...row.source,currency:'USD'}}],
    [{...row,parts:[food(734),{...row.parts[1],peer:{...row.parts[1].peer,cents:-500}}]}]])
    assert.throws(()=>verify({...saved,splits}));
});

test('Controlli alla conferma, origine univoca, segno e centesimi al limite esatto',()=>{
  const data=M.empty();
  for(const changed of [{...debit,date:null},{...debit,date:'2025-02-31'},{...debit,cents:-1},
    {...debit,currency:'USD'},{...debit,transfer:'matched'},tx('',-1234)]){
    assert.equal(S.canSet(data,[bank('bcc',changed)],'bcc',changed),false);
  }
  assert.equal(S.canSet(data,[bank('bcc',debit,debit)],'bcc',debit),false);
  assert.throws(()=>S.set(data,[bank('bcc',{...debit,title:'Nuova causale'}),banks[1]],'bcc',debit,split));
  assert.throws(()=>S.set(data,[banks[0],bank('tasca',{...credit,title:'Cambiato'})],'bcc',debit,split));
  const self=[bank('bcc',debit,credit)];
  assert.throws(()=>S.set(data,self,'bcc',debit,[food(734),part(credit,'bcc')]));
  const max=Number.MAX_SAFE_INTEGER, big=tx('large',-max), rows=[bank('bcc',big)];
  const saved=S.set(data,rows,'bcc',big,[food(1),food(max-1)]);
  assert.equal(Stats.month(show(saved,rows),saved,month).expenses,max);
  assert.throws(()=>S.set(data,rows,'bcc',big,[food(2),food(max-1)]));
});

test('Divisione da portafoglio personalizzato a titoli, ripristino e budget dopo archiviazione',()=>{
  const custom=M.create(M.setOpening(M.empty(),'invest',0),'Famiglia');
  let data=M.save(custom,{wallet:'w1',date,cents:1234,title:'Spesa',kind:'out'});
  const t=first(show(data,[]),'w1');
  data=C.assign(data,'w1',t,'home','Affitto');
  data=Budgets.set(data,month,'food',800);
  const parts=[food(734),{create:'invest',cents:500}];
  const next=S.set(data,show(data,[]),'w1',t,parts);
  const renamed=M.rename(next,'w1','Casa e famiglia');
  const hidden=clone(M.archive(renamed,'invest'));
  verify(hidden);
  const view=show(hidden,[]);
  assert.equal(first(view,'invest').title,'Trasferimento da Famiglia');
  assert.equal(first(view,'invest').peer,'w1');
  assert.equal(first(view,'w1').split[1].peer,'invest');
  assert.equal(Budgets.rows(hidden,view,month)[0].spent,734);
  assert.equal(Stats.month(view,hidden,month).expenses,734);
  assert.equal(S.canSet(hidden,view,'w1',t),false);
  assert.throws(()=>S.remove(hidden,'w1',t));
  const detached=S.remove(M.archive(hidden,'invest',false),'w1',t);
  const archived=M.archive(detached,'w1');
  assert.equal(C.get(archived,'w1',t).sub,'Affitto');
  assert.throws(()=>C.assign(archived,'w1',t,'other'));
  assert.equal(S.canSet(archived,show(detached,[]),'w1',t),false);
  assert.equal(S.canCreate(M.archive(data,'invest'),show(data,[]),'w1',t,500,'invest'),false);
  assert.equal(M.canDelete(archived,'w1'),false);
});

test('Una rettifica di valutazione non si può frazionare o abbinare',()=>{
  const data=Budgets.set(M.setOpening(M.empty(),'invest',0),month,'all',2000);
  const view=show(data), adjustment=tx('valore',-425,{valuation:true});
  view.find(a=>a.id==='invest').transactions.push(adjustment,tx('sintetica',500));
  assert.equal(S.canSet(data,view,'invest',adjustment),false);
  assert.equal(S.candidates(data,view,'bcc',debit,500).some(r=>r.a.id==='invest'),false);
  assert.equal(Budgets.rows(data,view,month)[0].spent,1234);
});
