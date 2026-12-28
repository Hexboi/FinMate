import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8');
const {Stats:S,Categories:C}=runInNewContext(script('manual')+'\n'+script('categories')+'\n'+script('stats')+'\n;({Stats,Categories})');
const copy=value=>JSON.parse(JSON.stringify(value));
const tx=(date,cents,title,extra)=>({date,cents,title,currency:'EUR',...extra});
const account=(id,cents,transactions,extra)=>({id,balance:{cents,currency:'EUR'},status:'ok',transactions,...extra});

test('Flussi in centesimi, categorie per ID e regole, possibili inclusi e confermati esclusi',()=>{
  const personal=tx('2025-01-02',-110,'Nome libero',{localId:'a'});
  const data=C.assign({},'bcc',personal,'food','Caffetteria',true);
  const accounts=[
    account('bcc',5600,[personal,tx('2025-01-03',-400,'Lidl'),tx('2025-01-05',-250,'Caffè Roma'),
      tx('2025-01-06',1500,'Bonifico',{transfer:'possible'}),
      tx('2025-01-07',-700,'Giroconto',{transfer:'matched'}),tx('2024-12-10',-900,'Coop')]),
    account('cash',300,[tx('2025-01-07',700,'Giroconto',{transfer:'matched'}),
      tx('2025-01-12',-120,'Nome libero',{manualId:7}),
      tx('2025-01-15',-300,'Bonifico',{transfer:'possible'}),
      tx('2025-02-01',-800,'Bonifico',{transfer:'possible'})],{status:'manual'})
  ];
  const before=copy({data,accounts});
  const result=S.month(accounts,data,'2025-01');
  const {categories,...summary}=result;
  assert.deepEqual(summary,{income:1500,expenses:1180,savings:320,total:5900,partial:false,
    possible:2,undated:0,available:true});
  assert.deepEqual(copy(categories.map(c=>[c.id,c.cents])),[['food',480],['groceries',400],['other',300]]);
  assert.ok(categories.every(c=>c.name && c.icon && c.color));
  assert.equal(categories.reduce((sum,c)=>sum+c.cents,0),result.expenses);
  assert.deepEqual(copy({data,accounts}),before);
});

test('Sei mesi a cavallo d’anno, ricostruzione dalla data corrente e giroconto su due mesi',()=>{
  const accounts=[
    account('bcc',10000,[tx('2024-12-03',20000),tx('2024-12-31',-3000,'',{transfer:'matched'}),
      tx('2025-01-10',-1000),tx('2025-02-11',500),tx('2025-03-05',-700)]),
    account('tr',2500,[tx('2025-01-02',3000,'',{transfer:'matched'})])
  ];
  const series=copy(S.series(accounts,{},'2025-02'));
  assert.deepEqual(series.map(r=>r.ym),['2024-09','2024-10','2024-11','2024-12','2025-01','2025-02']);
  assert.deepEqual(series.map(r=>r.wealth),[null,null,null,10700,12700,13200]);
  assert.deepEqual(series.map(r=>r.available),[false,false,false,true,true,true]);
  assert.deepEqual(series[4],{ym:'2025-01',income:0,expenses:1000,savings:-1000,available:true,wealth:12700});
  assert.equal(series[3].expenses,0);
  assert.equal(S.series(accounts,{},'2025-03')[5].wealth,12500);
});

test('Mesi senza fonti, saldi datati, letture senza movimenti e assenza di previsioni',()=>{
  const accounts=[account('bcc',0,[tx('2024-02-29',-50)],{
    updatedAt:'2024-05-01T04:30:00Z',balance:{cents:0,date:'2024-04-30'}
  })];
  const series=copy(S.series(accounts,{},'2024-05'));
  assert.deepEqual(series.map(r=>r.available),[false,false,true,false,true,true]);
  assert.deepEqual(series.map(r=>r.wealth),[null,null,0,null,0,0]);
  assert.equal(S.month(accounts,{},'2024-03').available,false);
  assert.equal(S.month(accounts,{},'2024-05').available,true);
  assert.ok(S.series([],{},'2024-05').every(r=>!r.available && r.wealth===null));
  const future=S.month([account('bcc',700,[tx('9999-12-12',900)])],{},'9999-12');
  assert.equal(future.available,false);
  assert.equal(future.income,0);
  assert.throws(()=>S.month([],{},'2024-13'));
  assert.throws(()=>S.series([],{},'2024-1'));
});

test('Saldi incompleti o vecchi: totale parziale, patrimonio storico non disponibile',()=>{
  const good=account('bcc',500,[tx('2025-01-02',-100)]);
  for (const [extra,total] of [
    [{id:'tr',status:'unlinked'},500],
    [account('tr',300,[],{status:'error'}),800],
    [account('tr',-250,[],{status:'expired'}),250],
    [account('tr',0,[],{balance:{cents:900,currency:'USD'}}),500],
    [account('tr',1.25,[]),500]
  ]) {
    const accounts=[good,extra], summary=S.month(accounts,{},'2025-01');
    assert.equal(summary.total,total);
    assert.equal(summary.partial,true);
    assert.equal(summary.expenses,100);
    assert.equal(S.series(accounts,{},'2025-01')[5].wealth,null);
  }
  assert.throws(()=>S.month([good,account('tr',Number.MAX_SAFE_INTEGER,[])],{},'2025-01'));
});

test('Righe senza data o data impossibile: non si attribuiscono al mese e segnalano incertezza',()=>{
  const accounts=[account('bcc',0,[tx('2025-01-05',200),tx(null,-350),tx('2025-02-29',150)])];
  const result=S.month(accounts,{},'2025-01');
  assert.equal(result.undated,2);
  assert.equal(result.expenses,0);
  assert.equal(result.income,200);
  assert.equal(result.partial,false);
  assert.equal(S.series(accounts,{},'2025-01')[5].wealth,null);
  assert.equal(S.month(accounts,{},'2025-02').available,false);
});

test('Serie con 12.000 movimenti: nessuna classificazione delle descrizioni',()=>{
  const S2=runInNewContext(script('stats')+'\n;Stats');
  const rows=Array.from({length:12000},(_,i)=>tx('2025-01-10',i%2?-1:2));
  const result=S2.series([account('bcc',6000,rows)],{},'2025-01')[5];
  assert.equal(result.income,12000);
  assert.equal(result.expenses,6000);
  assert.equal(result.savings,6000);
  assert.equal(result.wealth,6000);
});

test('Analisi filtrata per conto, segno, giorni e importo inclusivi, senza effetti sulla vista normale',()=>{
  const accounts=[
    account('bcc',3234,[tx('2025-02-05',-250,'Caffè Roma'),tx('2025-02-06',-250,'Caffè Roma'),
      tx('2025-02-05',-251,'Caffè Roma'),tx('2025-02-05',250,'Caffè Roma'),
      tx('2025-01-05',-250,'Caffè Roma'),tx('2025-01-09',-600,'Ristorante')]),
    account('w1',150,[tx('2025-02-05',-250,'Caffè Roma')],{status:'manual',archived:true})];
  const ym='2025-02', initial=copy(accounts), base=S.analysis(accounts,{},ym);
  assert.equal(base.filtered,false);
  assert.deepEqual(base.month,S.month(accounts,{},ym));
  assert.deepEqual(base.series,S.series(accounts,{},ym));
  const f={account:'bcc',direction:'out',min:250,max:250,from:5,to:5,query:'  CAFFE Roma  '};
  const {month:m,series,filtered}=S.analysis(accounts,{},ym,f);
  assert.equal(filtered,true);
  assert.deepEqual([m.income,m.expenses,m.savings,m.total],[0,250,-250,null]);
  assert.ok(series.every(p=>p.wealth===null));
  assert.deepEqual(copy(series.slice(-2).map(p=>p.expenses)),[250,250]);
  const incoming=S.analysis(accounts,{},ym,{...f,direction:'in'}).month;
  assert.deepEqual([incoming.income,incoming.expenses],[250,0]);
  assert.equal(S.analysis(accounts,{},ym,{...f,account:'w1'}).month.expenses,250);
  const none=S.analysis(accounts,{},ym,{query:'assente'});
  assert.equal(none.month.available,true);
  assert.equal(none.month.expenses,0);
  assert.equal(none.series[0].available,false);
  assert.deepEqual(S.month(accounts,{},ym),base.month);
  assert.deepEqual(copy(accounts),initial);
});

test('Quote per categoria e sottocategoria archiviate, con titolo originale e centesimi della singola quota',()=>{
  let data=C.rename({},'food','Colazione','Caffetteria');
  data=C.archive(data,'food',true,'Caffetteria');
  const date='2025-01-08', part=tx(date,-350,undefined,{category:C.resolve(data,'food','Caffetteria')});
  const accounts=[account('bcc',100,[tx(date,-1000,'Gita',{split:[part,
    tx(date,-150,undefined,{category:C.resolve(data,'other')}),
    tx(date,-500,undefined,{transfer:'matched',peer:'cash'})]})]),
    account('cash',500,[tx(date,500,'Rimborso',{transfer:'matched',peer:'bcc',splitPeer:true})])];
  const read=f=>S.analysis(accounts,data,'2025-01',f).month;
  const filter={category:'food',sub:'Caffetteria',query:'gita',min:350,max:350};
  assert.equal(read(filter).expenses,350);
  assert.equal(read({...filter,query:'colazione'}).expenses,350);
  assert.equal(read({...filter,sub:'Colazione'}).expenses,0);
  assert.equal(read({...filter,min:351,max:1000}).expenses,0);
  assert.equal(read({}).expenses,500);
  const transfers=read({transfers:'only'});
  assert.deepEqual([transfers.expenses,transfers.income,transfers.savings],[500,500,0]);
  assert.deepEqual(copy(transfers.categories.map(c=>[c.id,c.cents])),[['transfer',500]]);
  const all=read({transfers:'include'});
  assert.deepEqual([all.expenses,all.income,all.savings],[1000,500,-500]);
  assert.equal(read({transfers:'only',account:'bcc'}).income,0);
});

test('Giroconti, piano TR senza contropartita e rettifiche del valore non generano entrate fittizie',()=>{
  const date='2025-03-16', accounts=[
    account('bcc',100,[tx(date,-400,'Versamento',{transfer:'matched',peer:'tr'}),
      tx(date,-75,'Da verificare',{transfer:'possible'})]),
    account('tr',700,[tx(date,400,'Accredito',{transfer:'matched',peer:'bcc'}),
      tx(date,-600,'Addebito',{transfer:'matched',plan:true,peer:'invest'})]),
    account('invest',7400,[tx(date,7400,'Stima',{valuation:true})])];
  for (const [filters,income,expenses,possible] of [[{},0,75,1],[{transfers:'include'},400,1075,1],
    [{transfers:'only'},400,1000,0],[{transfers:'only',account:'tr',direction:'out'},0,600,0],
    [{transfers:'only',query:'piano'},0,600,0]]) {
    const {month,series}=S.analysis(accounts,{},'2025-03',filters);
    assert.deepEqual([month.income,month.expenses,month.possible],[income,expenses,possible]);
    assert.deepEqual([series[5].income,series[5].expenses],[income,expenses]);
  }
});

test('Un giorno che manca dal calendario non produce uno zero nel grafico',()=>{
  const rows=[tx('2024-01-31',-200),tx('2024-02-29',-300),tx('2024-03-31',-100)];
  const read=from=>S.analysis([account('bcc',900,rows)],{},'2024-03',{from}).series;
  assert.deepEqual(copy(read(31).slice(-3).map(p=>p.available)),[true,false,true]);
  assert.deepEqual(copy(read(29).slice(-3).map(p=>p.expenses)),[200,300,100]);
});

test('Le descrizioni visibili dei giroconti e del piano TR sono ricercabili anche nelle quote',()=>{
  const date='2025-01-03', transfer={transfer:'matched'};
  const accounts=[account('bcc',0,[tx(date,-1100,'Bonifico',{split:[
    tx(date,-1000,undefined,{...transfer,peer:'tr'}),tx(date,-100,undefined,{category:C.resolve({},'other')})]})]),
    account('tr',0,[tx(date,1000,'Accredito',{...transfer,peer:'bcc'}),
      tx(date,-350,'Addebito',{...transfer,plan:true,peer:'invest'})])];
  for (const [query,income,expenses] of [['',1000,1350],['Giroconto',1000,1000],
    ['Versamento in titoli',0,350],['Piano di accumulo',0,350],['Addebito',0,350]]) {
    const {month,series}=S.analysis(accounts,{},'2025-01',{query,transfers:'only'});
    for (const m of [month,series[5]]) assert.deepEqual([m.income,m.expenses],[income,expenses]);
  }
});

test('Anno e mese, tre conti, entrate per categoria, quote e giorni reali',()=>{
  const a=[account('bcc',0,[tx('2024-01-02',150000,'Stipendio'),tx('2024-02-29',-2300,'Acquisto',
    {split:[tx('2024-02-29',-300,'Caffè Roma'),tx('2024-02-29',-2000,'Satispay',{transfer:'matched'})]})]),
    account('tr',0,[tx('2024-01-08',-35000,'PAC',{transfer:'matched',plan:true})]),
    account('cash',0,[tx('2024-02-02',-800,'Lidl'),tx('2023-12-31',-1000,'Test')]),
    account('tasca',0,[tx('2024-02-02',-4500,'Altro')])];
  const f={accounts:['bcc','cash','tr']};
  const y=S.report(a,{},'2024-02','year',f);
  assert.deepEqual([y.income,y.expenses,y.savings,y.points.length],[150000,1100,148900,12]);
  assert.equal(y.points[1].savings,-1100);
  assert.equal(y.incoming[0].cents,150000);
  assert.equal(y.categories.reduce((v,c)=>v+c.cents,0),1100);
  assert.equal(y.points[2].available,false);
  assert.equal(S.report(a,{},'2024-02','year',{...f,transfers:'only'}).expenses,37000);
  const m=S.report(a,{},'2024-02','month',{...f,from:2,to:29});
  assert.equal(m.points[4].to,29);
  assert.equal(m.points[4].expenses,300);
  assert.equal(S.report(a,{},'2025-02','month').points.length,4);
  assert.equal(S.report(a,{},'2024-02','month',{accounts:['w999']}).available,false);
  assert.equal(S.report(a,{},'2024-02','month',{...f,to:7}).expenses,800);
});
test('Filtri salvati, controllo importazione e duplicati',()=>{
  const item={name:'Alimentari',period:'year',filters:{accounts:['bcc','w1'],category:'food',min:20}};
  S.validate(undefined);S.validate([item]);
  for(const f of [{accounts:[]},{accounts:['bcc','bcc']},{accounts:['abc']},{min:200,max:10},{from:32},{to:-2},
      {direction:'invalid'},{transfers:'invalid'},{sub:'foo'},{unknown:1},{query:' '.repeat(101)}])
    assert.throws(()=>S.validate([{...item,filters:f}]));
  assert.throws(()=>S.validate([item,{...item,name:'ALIMENTARI'}]));
});

test('Le unioni di categorie aggiornano anche i filtri personali senza cambiare gli originali',()=>{
  const data={analysis:[{name:'Bar',period:'month',filters:{category:'food',sub:'Caffetteria',accounts:['bcc']}}]};
  const grouped=C.merge(data,'food','groceries');
  const moved=C.merge(data,'food','','Caffetteria');
  assert.deepEqual(copy(grouped.analysis[0].filters),{category:'groceries',accounts:['bcc']});
  assert.deepEqual(copy(moved.analysis[0].filters),{category:'food',accounts:['bcc']});
  assert.equal(data.analysis[0].filters.sub,'Caffetteria');
  S.validate(grouped.analysis);S.validate(moved.analysis);
});

test('Mesi non consecutivi, conti multipli ed esclusione del giorno 15 su totali, grafici e categorie',()=>{
  const data=[account('bcc',0,[tx('2024-01-03',10000,'Stipendio'),tx('2024-01-15',-3000,'Lidl'),
    tx('2024-02-01',80000,'Entrata'),tx('2024-03-15',5000,'Extra'),tx('2024-03-17',-1500,'Pizzeria')]),
    account('cash',0,[tx('2024-03-31',-200,'Caffè Roma'),tx('2024-01-31',-150,'Lidl')]),
    account('tr',0,[tx('2024-03-16',-500,'Abbonamento')])];
  const filters={months:[3,1,7],excludeDays:[15],accounts:['cash','bcc']};
  const before=copy({data,filters});
  const report=S.report(data,{},'2024-06','year',filters);
  assert.deepEqual(copy(report.points.map(p=>[p.ym,p.income,p.expenses,p.available])),[
    ['2024-01',10000,150,true],['2024-03',0,1700,true],['2024-07',0,0,false]]);
  assert.deepEqual([report.income,report.expenses,report.savings],[10000,1850,8150]);
  assert.deepEqual(copy(report.categories.map(c=>[c.id,c.cents])),[['food',1700],['groceries',150]]);
  assert.equal(report.incoming[0].cents,10000);
  assert.deepEqual(copy({data,filters}),before);
  assert.equal(S.report(data,{},'2024-06','year').points.length,12);
  assert.equal(S.month(data,{},'2024-01').expenses,3150);
  assert.equal(S.report(data,{},'2024-03','month',{days:[15]}).income,5000);
});

test('Inclusioni ed esclusioni per giorno usano giorni reali anche in un anno bisestile',()=>{
  const data=[account('bcc',0,[tx('2024-01-30',-200),tx('2024-01-31',-100),
    tx('2024-02-01',-800),tx('2024-02-15',-300),tx('2024-02-29',400),tx('2025-02-21',-600)])];
  const year=S.report(data,{},'2024-05','year',{months:[1,2],days:[31]});
  assert.deepEqual(copy(year.points.map(p=>[p.available,p.expenses])),[[true,100],[false,0]]);
  const read=(f,ym='2024-02')=>S.report(data,{},ym,'month',f);
  assert.equal(read({days:[29]},'2025-02').available,false);
  assert.equal(read({days:[31]}).points.length,0);
  const included=read({days:[29,15,17]});
  assert.deepEqual([included.income,included.expenses,included.savings],[400,300,100]);
  assert.deepEqual(copy(included.points.map(p=>p.days)),[[15,17],[29]]);
  const excluded=read({excludeDays:[15,18,19]});
  assert.deepEqual([excluded.income,excluded.expenses],[400,800]);
  assert.deepEqual(copy(excluded.points[2].days),[16,17,20,21]);
  assert.equal(read({excludeDays:Array.from({length:29},(_,i)=>i+1)}).available,false);
  assert.equal(read({days:[2]}).available,true);
  assert.equal(read({days:[2]}).expenses,0);
  const monthly=S.analysis(data,{},'2024-02',{days:[31]});
  assert.equal(monthly.month.available,false);
  assert.equal(monthly.series[4].expenses,100);
});

test('I filtri 2.6.0 e nuovi convivono nel backup. Selezioni vuote, ambigue o impossibili sono rifiutate',()=>{
  const old={name:'Spesa',period:'month',filters:{from:5,to:17,accounts:['cash','tasca'],min:5}};
  const current={name:'Trimestri',period:'year',filters:{months:[3,6,9,12],excludeDays:[15]}};
  const saved=copy([old,current,{name:'Fine mese',period:'month',filters:{days:[29,30,31]}}]);
  S.validate(saved);
  assert.deepEqual(saved.slice(0,2),[old,current]);
  const data=[account('cash',0,[tx('2024-02-04',-110),tx('2024-02-05',-51),tx('2024-02-17',-100)])];
  assert.equal(S.report(data,{},'2024-02','month',old.filters).expenses,151);
  assert.throws(()=>S.validate([{...old,filters:{months:[1]}}]));
  for(const filters of [{months:[]},{months:[13]},{months:[0]},{months:['1']},{months:[1,1]},
      {days:[]},{days:[1.5]},{days:[0]},{days:[32]},{days:[1,1]},{excludeDays:[]},
      {excludeDays:[15],days:[12]},{excludeDays:[15],from:4},{days:[15],to:23},
      {excludeDays:Array.from({length:31},(_,i)=>i+1)}])
    assert.throws(()=>S.validate([{...current,filters}]));
});

test('Una sottocategoria comprende le quote delle voci figlie solo nella categoria scelta',()=>{
  const date='2025-02-05';
  const part=(n,id,subId,under)=>tx(date,-n,'',{category:{id,name:id,subId,sub:subId,under}});
  const split=[part(100,'home','utility'),part(200,'home','water','utility'),
    part(300,'home','energy','utility'),part(400,'home','other'),part(500,'food','water','utility')];
  const rows=[account('bcc',0,[tx(date,-1500,'Prova',{split})])];
  const total=(sub,period='month')=>S.report(rows,{},'2025-02',period,{category:'home',sub}).expenses;
  assert.equal(total('utility'),600);
  assert.equal(total('utility','year'),600);
  assert.equal(total('water'),200);
  assert.equal(total('other'),400);
  assert.equal(total(),1000);
  assert.equal(S.analysis(rows,{},'2025-02',{category:'home',sub:'utility'}).series[5].expenses,600);
});
