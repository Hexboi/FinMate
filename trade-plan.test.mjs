import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=['manual','categories','transfers','splits','investments','stats','budgets','trade-plan']
  .map(name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8')).join('\n');
const {Manual,Categories,Transfers,Splits,Investments,Stats,Budgets,TradePlan:P}=runInNewContext(
  source+'\n;({Manual,Categories,Transfers,Splits,Investments,Stats,Budgets,TradePlan})');
const clone=v=>JSON.parse(JSON.stringify(v));
const tx=(localId,date,cents=-1000,title='Addebito')=>({localId,date,cents,title,currency:'EUR'});
const anchor=tx('base','2025-02-15');
const bank=(id,cents,transactions)=>({id,status:'ok',balance:{cents,currency:'EUR'},transactions});
const tr=view=>view.find(a=>a.id==='tr').transactions;
const plans=view=>Array.from(tr(view).filter(t=>t.investment),t=>t.localId);
function accounts(data,rows,bcc=[]){
  const raw=[bank('bcc',5600,bcc),bank('tr',9400,rows),...Manual.accounts(data)];
  return Splits.apply(data,Transfers.apply(data,raw));
}
const view=(data,rows)=>P.apply(data,accounts(data,rows));
const confirm=(rows,repeat=false)=>P.choose(Manual.empty(),[bank('tr',9400,rows)],anchor,true,repeat);

test('Un suggerimento non cambia i flussi. Il giroconto conserva il saldo bancario e accredita una sola volta i titoli',()=>{
  const ym='2025-02', data=Budgets.set(Manual.empty(),ym,'all',2000);
  const raw=accounts(data,[anchor,tx('spesa','2025-02-11',-325),tx('credito','2025-02-12',700)]);
  const initial=clone([data,raw]), before=P.apply(data,raw);
  assert.deepEqual(Array.from(tr(before),t=>!!t.planCandidate),[true,true,false]);
  const summary=(d,a)=>{
    const m=Stats.month(a,d,ym);
    return [m.total,m.income,m.expenses,m.savings,Budgets.rows(d,a,ym)[0].spent];
  };
  assert.deepEqual(summary(data,before),[15000,700,1325,-625,1325]);
  const saved=clone(P.choose(data,before,tr(before)[0],true));
  const after=P.apply(saved,raw), picked=tr(after)[0];
  assert.equal(picked.investment,true);
  assert.equal(picked.transfer,'matched');
  assert.deepEqual(summary(saved,after),[16000,700,325,375,325]);
  const totals=a=>Array.from(a,x=>[x.id,x.balance.cents,x.transactions.length]);
  assert.deepEqual(totals(after),[...totals(raw),['invest',1000,1]]);
  assert.deepEqual(clone(P.apply(saved,after)),clone(after));
  assert.deepEqual(saved.opening,{...initial[0].opening,invest:0});
  assert.deepEqual(saved.entries,[]);
  assert.deepEqual(clone([data,raw]),initial);
  const excluded=P.choose(saved,after,picked,false), again=P.apply(excluded,raw);
  assert.ok(!tr(again)[0].planCandidate && !tr(again)[0].investment);
  assert.deepEqual(summary(excluded,again),summary(data,before));
});

test('La ricorrenza parte dal mese seguente e richiede una sola corrispondenza entro tre giorni',()=>{
  const rows=[anchor,tx('prima','2025-01-15'),tx('stesso','2025-02-16'),
    tx('meno3','2025-03-12'),tx('piu3','2025-04-18'),tx('meno4','2025-05-11'),
    tx('piu4','2025-06-19'),tx('segno','2025-07-15',1000),tx('centesimo','2025-08-15',-1001),
    tx('nome','2025-09-15',-1000,'Altro'),tx('uno','2025-10-14'),tx('due','2025-10-16')];
  assert.deepEqual(plans(view(confirm(rows),rows)),['base']);
  const data=clone(confirm(rows,true)), active=view(data,rows);
  assert.deepEqual(plans(active),['base','meno3','piu3']);
  const excluded=clone(P.choose(data,active,tr(active)[3],false));
  const again=view(excluded,rows);
  assert.deepEqual(plans(again),['base','piu3']);
  assert.ok(!tr(again)[3].planCandidate);
  assert.deepEqual(plans(view(data,rows)),['base','meno3','piu3']);
});

test('Esclusione immediata, categorie già assegnate e stop della regola non creano nuovi giroconti',()=>{
  const next=tx('marzo','2025-03-15'), later=tx('aprile','2025-04-15');
  const data=confirm([anchor],true), rows=[anchor,next], raw=view(data,rows);
  const excluded=P.choose(data,raw,next,false);
  const stopped=P.stop(data,view(data,rows),data.investments.rules[0]);
  assert.deepEqual(plans(view(stopped,[...rows,later])),['base','marzo']);
  assert.deepEqual(plans(view(excluded,[...rows,later])),['base','aprile']);
  const categorized=Categories.assign(data,'tr',next,'finance','Finanziamenti',false);
  assert.deepEqual(plans(view(categorized,[...rows,later])),['base','aprile']);
  assert.ok(tr(view(categorized,rows)).every(t=>!t.planCandidate));
  const empty=Manual.empty(), candidate=view(empty,[anchor]);
  const dismissed=P.choose(empty,candidate,tr(candidate)[0],false);
  assert.deepEqual(clone(tr(view(dismissed,[anchor]))),[anchor]);
});

test('I giroconti BCC confermati o da verificare restano riconoscibili e invariati',()=>{
  const data=confirm([anchor],true);
  for(const transfer of ['matched','possible']){
    const t={...anchor,transfer,peer:'bcc'}, b={...tx('versamento',anchor.date,1000),transfer,peer:'tr'};
    const raw=accounts(data,[t],[b]), before=clone(raw), result=P.apply(data,raw);
    assert.deepEqual(clone(result),before);
    assert.throws(()=>P.choose(data,result,t,true));
    const m=Stats.month(result,data,'2025-02');
    assert.deepEqual([m.income,m.expenses,m.possible],transfer==='matched'?[0,0,0]:[1000,1000,2]);
  }
});

test('Una scelta non si estende a ID ambigui, dati cambiati o righe incompatibili',()=>{
  const data=confirm([anchor]);
  for(const rows of [[anchor,{...anchor,cents:-1}],[{...anchor,currency:'USD'}],[{...anchor,cents:1000}],
    [{...anchor,date:null}],[{...anchor,localId:''}],[{...anchor,staleLink:true}]]){
    const raw=accounts(data,rows);
    assert.ok(tr(P.apply(data,raw)).every(t=>!t.investment && !t.planCandidate));
    assert.throws(()=>P.choose(data,raw,rows[0],true));
  }
  for(const next of [{...anchor,date:'2025-02-16'},{...anchor,cents:-999}]){
    assert.deepEqual(plans(view(data,[next])),[]);
    assert.throws(()=>P.choose(data,accounts(data,[next]),anchor,true));
  }
});

test('Collegamenti, frazionamenti e versamenti ai titoli preesistenti hanno precedenza',()=>{
  const next=tx('altro','2025-03-15'), rows=[anchor,next], data=confirm(rows,true);
  const raw=accounts(data,rows), marked=Investments.mark(data,'2025-03-01',10000);
  assert.deepEqual(plans(view(marked,rows)),['base','altro']);
  for(const d of [Transfers.counterpart(data,raw,'tr',next,'cash'),
    Splits.set(data,raw,'tr',next,[{id:'finance',cents:200},{id:'other',cents:800}])]){
    const before=accounts(d,rows), after=P.apply(d,before);
    assert.deepEqual(plans(after),['base']);
    assert.deepEqual(clone(tr(after)[1]),clone(tr(before)[1]));
    assert.throws(()=>P.choose(d,before,next,true));
  }
});

test('Ripristino dei dati vecchi e nuovi, rifiuto di scelte o regole incoerenti',()=>{
  P.validate(Manual.empty());
  const data=clone(confirm([anchor],true)), {items,rules}=data.investments;
  P.validate({trPlan:{items,rules}});
  Investments.validate(data);
  for(const patch of [{items:null},{rules:null},{items:[items[0],items[0]]},
    {items:[{...items[0],include:'true'}]},{items:[{...items[0],cents:1000}]},
    {items:[{...items[0],date:'2025-02-29'}]},{rules:[rules[0],rules[0]]},
    {rules:[{...rules[0],title:'   '}]},{rules:[{...rules[0],cents:-1.5}]},{extra:true}])
    assert.throws(()=>P.validate({...data,trPlan:{items,rules,...patch}}));
});

test('Addebiti su date coincidenti con i vecchi piani richiedono sempre la scelta del titolare',()=>{
  const data=Manual.empty(), rows=[tx('d2','2026-12-02'),tx('d16','2026-12-16'),
    tx('g4','2027-01-04'),tx('g17','2027-01-17'),tx('g18','2027-01-18'),tx('f16','2027-02-16')];
  assert.deepEqual(plans(view(data,rows)),[]);
  const seeded=rows.slice(0,2).reduce((d,t)=>P.choose(d,view(d,rows),t,true,true),data);
  const v=view(seeded,rows);
  assert.deepEqual(plans(v),['d2','d16','g4','f16']);
  assert.equal(seeded.investments.rules.length,2);
  const stopped=P.stop(seeded,v,seeded.investments.rules[0]);
  assert.equal(stopped.investments.rules.length,1);
  const excluded=P.choose(seeded,v,tr(v)[0],false);
  assert.ok(!tr(view(excluded,rows))[0].investment);
});

test('Nuova regola su più giorni, febbraio e modifiche future conservano i versamenti e le correzioni',()=>{
  const base=Manual.empty(), before=clone(base);
  const rows=[tx('gen','2025-01-02'),tx('feb','2025-02-02'),tx('fine','2025-02-28'),
    tx('mar','2025-03-01'),tx('mar31','2025-03-31'),tx('nuova','2025-03-16',-1499)];
  const input={title:'  ADDEBITO ',date:'2025-01-01',cents:-1000,days:[31,2]};
  const data=clone(Investments.editRule(base,view(base,rows),null,input));
  Investments.validate(data);
  assert.deepEqual(clone(base),before);
  assert.deepEqual(input.days,[31,2]);
  assert.deepEqual(data.investments.rules[0].days,[2,31]);
  assert.deepEqual(plans(view(data,rows)),['feb','fine','mar','mar31']);
  const old=rows.slice(0,3), active=view(data,old);
  const corrected=P.choose(data,active,tr(active)[2],false);
  const changed=clone(Investments.editRule(corrected,view(corrected,old),corrected.investments.rules[0],
    {date:'2025-02-28',cents:-1499,title:'Addebito',days:[16]}));
  Investments.validate(changed);
  assert.deepEqual(plans(view(changed,rows)),['feb','nuova']);
  assert.deepEqual(changed.investments.items.map(t=>[t.localId,t.include]),[['fine',false],['feb',true]]);
  assert.equal(Stats.month(view(changed,rows),changed,'2025-02').expenses,1000);
  const off=clone(P.stop(changed,view(changed,rows),changed.investments.rules[0]));
  assert.deepEqual(plans(view(off,[...rows,tx('apr','2025-04-16',-1499)])),['feb','nuova']);
  assert.equal(off.investments.items.length,3);
  assert.deepEqual(off.investments.rules,[]);
  assert.deepEqual(off.entries,[]);
  assert.deepEqual(off.opening,{...before.opening,invest:0});
  assert.throws(()=>P.stop(off,view(off,rows),changed.investments.rules[0]));
});

test('Finestre sovrapposte, giorni doppi e due possibili addebiti non producono abbinamenti arbitrari',()=>{
  const empty=Manual.empty(), rule={date:'2025-01-01',days:[7,12],title:'addebito',cents:-1000};
  const data=Investments.editRule(empty,[],null,rule);
  const rows=[tx('unico','2025-02-10'),tx('vicino','2025-03-10'),tx('altro','2025-03-12'),
    tx('uno','2025-04-06'),tx('due','2025-04-12')];
  assert.deepEqual(plans(view(data,rows)),['uno','due']);
  for(const days of [[7],[9],[12,17],[16,16],[22,23]])
    assert.throws(()=>Investments.editRule(data,view(data,rows),null,{...rule,date:'2025-04-03',days}));
  const damaged=days=>({trPlan:{items:[],rules:[{...rule,days}]}});
  for(const days of [null,[],[1,2.4],[2,1],[0],[32],['7'],[7,7]])assert.throws(()=>P.validate(damaged(days)));
  assert.throws(()=>P.validate({trPlan:{items:[],rules:[rule,{...rule,date:'2024-12-01'}]}}));
});

test('Un addebito categorizzato può essere confermato da solo e poi recupera la categoria precedente',()=>{
  const data=Categories.assign(Manual.empty(),'tr',anchor,'food','Caffetteria',false);
  const current=view(data,[anchor]), original=clone(data.categories);
  assert.ok(!tr(current)[0].planCandidate);
  const yes=clone(P.choose(data,current,anchor,true)), marked=view(yes,[anchor]);
  assert.equal(Stats.month(marked,yes,'2025-02').expenses,0);
  assert.deepEqual(yes.investments.rules,[]);
  const no=clone(P.choose(yes,marked,tr(marked)[0],false)), again=view(no,[anchor]);
  assert.deepEqual(no.categories,original);
  assert.equal(Categories.get(no,'tr',tr(again)[0]).sub,'Caffetteria');
  assert.equal(Stats.month(again,no,'2025-02').expenses,1000);
  assert.deepEqual(plans(view(P.choose(no,again,anchor,true),[anchor])),['base']);
  const seed=[tx('prima','2026-12-02'),tx('seconda','2026-12-16')];
  const categorized=Categories.assign(data,'tr',seed[0],'other','',false);
  assert.deepEqual(plans(view(categorized,seed)),[]);
});

test('Due acquisti uguali con ID distinti consentono conferme singole anche dopo un’esclusione',()=>{
  const rows=[anchor,{...anchor,localId:'gemello'}], data=Manual.empty(), first=view(data,rows);
  const scope={walletData:data,walletPort:{},privateMode:false,accounts:first};
  const canChoose=runInNewContext(source+'\n'+readFileSync(new URL('./android/trade-ui.js',import.meta.url),'utf8')+
    '\n;canPlanDebit',scope);
  assert.ok(rows.every(t=>canChoose(t)));
  const one=P.choose(data,first,anchor,true), second=view(one,rows);
  assert.deepEqual(plans(second),['base']);
  scope.walletData=one;
  scope.accounts=second;
  assert.ok(!canChoose(anchor) && canChoose(rows[1]));
  const two=P.choose(one,second,rows[1],true), both=view(two,rows);
  assert.deepEqual(plans(both),['base','gemello']);
  const no=P.choose(two,both,tr(both)[0],false);
  assert.deepEqual(plans(view(no,rows)),['gemello']);
  scope.walletData=no;
  scope.accounts=view(no,rows);
  assert.ok(canChoose(anchor));
  scope.privateMode=true;
  assert.equal(canChoose(anchor),false);
  scope.privateMode=false;
  scope.accounts=view(no,[anchor,anchor]);
  assert.equal(canChoose(anchor),false);
});

test('Vista comune, backup precedente e regole storiche. Il giroconto rimane unico anche in Analisi',()=>{
  const html=readFileSync(new URL('./android/index.html',import.meta.url),'utf8');
  const js=html.split('<script id="ledgerCore">')[1].split('</script>')[0]
    .replace(/\/\* ([a-z-]+\.js) \*\//g,(_,name)=>readFileSync(new URL('./android/'+name,import.meta.url),'utf8'));
  const {projectedAccounts:project,syncedBudgetIds}=runInNewContext(js+'\n;({projectedAccounts,syncedBudgetIds})');
  const rows=[anchor,tx('marzo','2025-03-15'),tx('aprile','2025-04-15')];
  const banks=[bank('tr',7000,rows)];
  const {rules,items}=confirm(rows,true).investments;
  const legacy=clone({...Budgets.set(Manual.empty(),'2025-03','all',500),trPlan:{items,rules}});
  const original=clone([legacy,banks]);
  const a=project(legacy,banks), portfolio=a=>a.find(x=>x.id==='invest');
  assert.equal(portfolio(a).balance.cents,3000);
  assert.equal(portfolio(a).transactions.length,3);
  assert.equal(Stats.month(a,legacy,'2025-03').total,10000);
  assert.deepEqual(clone(syncedBudgetIds(legacy,banks,'2025-03')),[]);
  assert.deepEqual(clone(project(legacy,banks)),clone(a));
  assert.deepEqual(clone(P.apply(legacy,a)),clone(a));
  const checked=Investments.prepare(legacy);
  assert.equal(checked.trPlan,undefined);
  assert.equal(Investments.prepare(checked),checked);
  assert.deepEqual(checked.investments.rules,legacy.trPlan.rules);
  assert.deepEqual(clone([legacy,banks]),original);
  for(const [account,expected] of [['tr',[0,1000]],['invest',[1000,0]],['',[1000,1000]]]){
    const f=Stats.analysis(a,checked,'2025-03',{account,transfers:'only',query:'Versamento in titoli'}).month;
    assert.deepEqual([f.income,f.expenses],expected);
  }
  const dated=clone(Investments.mark(legacy,'2025-03-15',2300)), current=project(dated,banks);
  Investments.validate(dated);
  assert.equal(portfolio(current).balance.cents,3300);
  assert.equal(Stats.series(current,dated,'2025-04').at(-2).wealth,10300);
  const recategorized=P.choose(dated,current,tr(current)[1],false);
  assert.equal(portfolio(project(recategorized,banks)).balance.cents,3300);
  assert.equal(Stats.month(project(recategorized,banks),recategorized,'2025-03').expenses,1000);
  assert.equal(syncedBudgetIds(recategorized,banks,'2025-03').length,1);
  const noMark=Investments.mark(recategorized,'2025-03-15',null);
  assert.equal(portfolio(project(noMark,banks)).balance.cents,2000);
  assert.deepEqual(clone([legacy,banks]),original);
});
