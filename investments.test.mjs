import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=['manual','categories','transfers','splits','investments','stats','budgets']
  .map(name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8')).join('\n');
const {Manual:M,Categories:C,Transfers:T,Splits:S,Investments:I,Stats,Budgets}=runInNewContext(
  source+'\n;({Manual,Categories,Transfers,Splits,Investments,Stats,Budgets})');
const clone=v=>JSON.parse(JSON.stringify(v));
const tx=(localId,date,cents=-1000,title='Piano titoli')=>({localId,date,cents,title,currency:'EUR'});
const anchor=tx('base','2025-01-15');
const initial=()=>I.mark(M.empty(),'2025-01-01',10000);
function show(data,cash){
  const tr={id:'tr',status:'ok',balance:{cents:9400,currency:'EUR'},transactions:cash};
  const rows=[tr,...M.accounts(data)];
  return I.apply(data,S.apply(data,T.apply(data,rows)));
}
const account=(view,id)=>view.find(a=>a.id===id);
const portfolio=view=>account(view,'invest');
const row=(view,id)=>account(view,'tr').transactions.find(t=>t.localId===id);
const picks=view=>Array.from(account(view,'tr').transactions.filter(t=>t.investment),t=>t.localId);
const choose=(data,cash,id,repeat=false)=>{
  const view=show(data,cash);
  return I.set(data,view,row(view,id),true,repeat);
};

test('Valutazioni a fine giornata, versamenti, vendita, patrimonio e budget senza doppio conteggio',()=>{
  const cash=[tx('prima','2025-01-14',-1100),tx('stesso','2025-01-31',-1200),tx('dopo','2025-02-03',-500),
    tx('vendita','2025-02-15',600),tx('ultimo','2025-03-07'),tx('spesa','2025-02-18',-350,'Conad')];
  const before=clone(cash);
  let data=I.mark(M.empty(),'2025-02-28',9700);
  data=I.mark(data,'2025-01-31',10000);
  data=Budgets.set(Budgets.set(data,'2025-02','all',1000),'2025-02','groceries',600);
  for(const t of cash.slice(0,5))data=choose(data,cash,t.localId);
  const saved=clone(data);
  I.validate(saved);
  const view=show(saved,cash), inv=portfolio(view);
  assert.deepEqual(cash,before);
  assert.equal(account(view,'tr').balance.cents,9400);
  assert.equal(inv.balance.cents,10700);
  assert.equal(inv.asOf,'2025-02-28');
  assert.deepEqual(Array.from(inv.transactions.filter(t=>t.valuation),t=>t.cents),[7700,-200]);
  for(const t of cash.slice(0,5)){
    const peer=inv.transactions.find(r=>r.localId===t.localId);
    assert.equal(peer.cents,-t.cents);
    assert.equal(peer.peer,'tr');
    assert.equal(row(view,t.localId).peer,'invest');
    assert.ok([peer,row(view,t.localId)].every(x=>x.investment && x.transfer==='matched'));
    assert.equal(S.canSet(saved,view,'invest',peer),false);
    assert.equal(T.candidates(saved,view,'tr',row(view,t.localId)).length,0);
  }
  const feb=Stats.month(view,saved,'2025-02');
  assert.deepEqual([feb.total,feb.income,feb.expenses,feb.savings],[20100,0,350,-350]);
  assert.deepEqual(Array.from(Budgets.rows(saved,view,'2025-02'),r=>r.spent),[350,350]);
  assert.deepEqual(Array.from(Stats.series(view,saved,'2025-03').slice(-3),p=>[p.wealth,p.income,p.expenses]),
    [[20650,0,0],[20100,0,350],[20100,0,0]]);
  assert.deepEqual(show(saved,cash),view);
  assert.deepEqual(saved,clone(data));
});

test('Regola esplicita solo dal mese seguente con nome, segno, centesimi e giorno ±3 univoci',()=>{
  const cash=[anchor,tx('passato','2024-12-15'),tx('stesso','2025-01-16'),
    tx('meno3','2025-02-12',-1000,'  PIANO  titoli '),tx('piu3','2025-03-18'),
    tx('meno4','2025-04-11'),tx('piu4','2025-05-19'),tx('segno','2025-06-15',1000),
    tx('centesimo','2025-07-15',-1001),tx('nome','2025-08-15',-1000,'Piano diverso'),
    tx('doppio','2025-09-15'),tx('anche','2025-09-16')];
  const single=choose(initial(),cash,'base');
  assert.deepEqual(picks(show(single,cash)),['base']);
  const data=clone(choose(initial(),cash,'base',true));
  I.validate(data);
  assert.deepEqual(picks(show(data,cash)),['base','meno3','piu3']);
  assert.throws(()=>choose(data,cash,'stesso',true));
  assert.throws(()=>choose(data,cash,'segno',true));
  const two=[anchor,tx('venti','2025-01-20'),tx('dubbio','2025-02-18')];
  assert.deepEqual(picks(show(choose(data,two,'venti',true),two)),['base','venti']);
});

test('Esclusione singola, stop della regola e archiviazione mantengono le scelte precedenti',()=>{
  const cash=[anchor,tx('a','2025-02-14'),tx('b','2025-03-15')];
  const data=choose(initial(),cash,'base',true);
  assert.throws(()=>M.archive(data,'invest'));
  const view=show(data,cash), excluded=I.set(data,view,row(view,'a'),false);
  assert.deepEqual(picks(show(clone(excluded),cash)),['base','b']);
  const stopped=I.stop(excluded,show(excluded,cash),excluded.investments.rules[0]);
  const archived=M.archive(stopped,'invest');
  assert.deepEqual(picks(show(archived,[...cash,tx('nuovo','2025-04-15')])),['base','b']);
  assert.equal(stopped.investments.rules.length,0);
  assert.equal(data.investments.rules.length,1);
  assert.throws(()=>I.mark(archived,'2025-04-20',100));
  assert.throws(()=>choose(archived,cash,'a'));
});

test('La regola rispetta categoria, regole utente, divisioni e collegamenti preesistenti',()=>{
  const next=tx('b','2025-02-15'), cash=[anchor,next];
  const data=choose(initial(),cash,'base',true);
  for(const remember of [false,true]){
    const categorized=C.assign(data,'tr',next,'finance','Finanziamenti',remember);
    assert.deepEqual(picks(show(categorized,cash)),['base']);
    if(remember)assert.deepEqual(picks(show(categorized,[anchor,tx('altra','2025-03-15')])),['base']);
  }
  const before=show(data,[anchor]);
  const banks=[{id:'tr',transactions:cash},...M.accounts(data)];
  const divided=S.set(data,banks,'tr',next,[{id:'finance',cents:200},{id:'other',cents:800}]);
  assert.ok(row(show(divided,cash),'b').split);
  assert.deepEqual(picks(show(divided,cash)),['base']);
  const linked=T.counterpart(data,banks,'tr',next,'cash');
  assert.equal(row(show(linked,cash),'b').peer,'cash');
  assert.deepEqual(picks(show(linked,cash)),['base']);
  assert.deepEqual(picks(before),['base']);
});

test('ID ambigui e cambiamenti fra scelta e salvataggio non spostano altre operazioni',()=>{
  const data=initial(), selected=choose(data,[anchor],'base');
  for(const t of [{...anchor,cents:-1},{...anchor,date:'2025-01-16'},{...anchor,currency:'USD'},
    {...anchor,transfer:'possible'},{...anchor,transfer:'matched',peer:'bcc'}]){
    assert.deepEqual(picks(show(selected,[t])),[]);
    assert.throws(()=>I.set(data,show(data,[t]),anchor,true));
  }
  assert.throws(()=>I.set(data,show(data,[{...anchor,title:'Altro'}]),anchor,true));
  assert.deepEqual(picks(show(selected,[anchor,anchor])),[]);
  assert.throws(()=>choose(data,[anchor,anchor],'base'));
  assert.equal(I.eligible({...anchor,localId:''}),false);
  assert.equal(I.eligible({...anchor,date:null}),false);
});

test('Un versamento manuale speculare entro sette giorni non duplica il valore del portafoglio',()=>{
  const data=initial(), cash=[anchor];
  const entry={wallet:'invest',kind:'in',title:'Versamento',cents:1000,date:'2025-01-22'};
  const manual=M.save(data,entry);
  assert.throws(()=>choose(manual,cash,'base'));
  const added=M.save(choose(data,cash,'base'),entry);
  const view=show(added,cash);
  assert.equal(portfolio(view).balance.cents,11000);
  assert.deepEqual(picks(view),[]);
  const [{a,t}]=T.candidates(added,view,'tr',anchor);
  const linked=T.link(added,view,'tr',anchor,a.id,t);
  assert.equal(portfolio(show(linked,cash)).balance.cents,11000);
  assert.equal(Stats.month(show(linked,cash),linked,'2025-01').expenses,0);
  const automatic=M.save(choose(data,cash,'base',true),{...entry,date:'2025-02-15'});
  assert.deepEqual(picks(show(automatic,[anchor,tx('altro','2025-02-15')])),['base']);
});

test('Le valutazioni sostituiscono il valore dello stesso giorno. Ripristino rigoroso',()=>{
  const first=initial(), changed=I.mark(first,'2025-01-01',0);
  assert.equal(changed.investments.marks.length,1);
  assert.equal(first.investments.marks[0].cents,10000);
  assert.equal(portfolio(show(changed,[])).balance.cents,0);
  const second=I.mark(changed,'2025-02-28',1200);
  assert.deepEqual(clone(I.mark(second,'2025-02-28',null)),clone(changed));
  const cleared=I.mark(first,'2025-01-01',null);
  I.validate(cleared);
  assert.equal(cleared.investments.marks.length,0);
  assert.throws(()=>I.mark(cleared,'2025-01-01',null));
  const data=clone(choose(second,[anchor],'base',true));
  const {marks,items,rules}=data.investments;
  I.validate(data);
  I.validate(M.empty());
  assert.throws(()=>I.validate(M.setOpening(M.empty(),'invest',1)));
  for(const patch of [{marks:null},{marks:marks.slice().reverse()},{marks:[marks[0],marks[0]]},
    {marks:[{date:'2025-02-29',cents:1}]},{marks:[{...marks[0],cents:-1}]},
    {marks:[{...marks[0],cents:Number.MAX_SAFE_INTEGER+1}]},{items:[items[0],items[0]]},
    {items:[{...items[0],include:'true'}]},{rules:[rules[0],rules[0]]},{rules:[{...rules[0],cents:1}]},
    {rules:[{...rules[0],title:'   '}]},{extra:true}])
    assert.throws(()=>I.validate({...data,investments:{...data.investments,...patch}}));
});

test('Oltre il limite dei centesimi una somma o una rettifica è indisponibile, mai arrotondata',()=>{
  const big=Number.MAX_SAFE_INTEGER;
  for(const [t,value] of [[tx('dopo','2025-02-01'),big],[tx('prima','2024-12-31',20000),big-9400]]){
    const base=I.mark(M.empty(),'2025-01-01',value);
    const data=choose(base,[t],t.localId), view=show(data,[t]), inv=portfolio(view);
    if(t.localId==='dopo')assert.equal(inv.balance.cents,null);
    else assert.equal(inv.transactions.find(p=>p.valuation).cents,null);
    assert.ok(inv.transactions.every(p=>Number.isSafeInteger(p.cents) || p.cents===null));
    assert.equal(Stats.month(view,data,'2025-01').partial,true);
  }
});

test('Modificare una regola titoli mantiene storico, valutazione e giroconti espliciti dopo la rilettura',()=>{
  const base=initial(), original=clone(base);
  const rule={date:'2025-01-02',days:[5,20],title:anchor.title,cents:anchor.cents};
  const data=clone(I.editRule(base,show(base,[]),null,rule));
  const history=[tx('a','2025-02-05'),tx('b','2025-02-22')], before=show(data,history);
  assert.deepEqual(picks(before),['a','b']);
  const edited=clone(I.editRule(data,before,data.investments.rules[0],
    {...rule,date:'2025-02-26',days:[31],cents:-1555}));
  I.validate(edited);
  assert.deepEqual(edited.investments.marks,original.investments.marks);
  assert.deepEqual(clone(base),original);
  const rows=[...history,tx('c','2025-03-05'),tx('d','2025-03-29',-1555)];
  const active=show(edited,rows);
  assert.deepEqual(picks(active),['a','b','d']);
  assert.equal(portfolio(active).balance.cents,13555);
  const stopped=clone(I.stop(edited,active,edited.investments.rules[0]));
  assert.equal(portfolio(show(stopped,rows)).balance.cents,13555);
  assert.equal(stopped.investments.items.length,3);
  assert.equal(Stats.month(show(stopped,rows),stopped,'2025-03').expenses,1000);
  assert.equal(stopped.trPlan,undefined);
});

test('Rimuovere un solo versamento da una coppia identica mantiene il secondo nei titoli',()=>{
  const rows=[anchor,{...anchor,localId:'gemello'}], data=choose(choose(initial(),rows,'base'),rows,'gemello');
  const current=show(data,rows);
  assert.deepEqual(picks(current),['base','gemello']);
  const corrected=I.set(data,current,row(current,'base'),false);
  assert.deepEqual(picks(show(corrected,rows)),['gemello']);
  assert.equal(portfolio(show(corrected,rows)).balance.cents,11000);
  assert.equal(Stats.month(show(corrected,rows),corrected,'2025-01').expenses,1000);
});
