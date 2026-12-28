import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8');
const {Budgets:B,Categories:C,Manual:M}=runInNewContext(
  ['categories','manual','stats','budgets'].map(script).join('\n')+'\n;({Budgets,Categories,Manual})');
const copy=value=>JSON.parse(JSON.stringify(value));
const ym='2025-03';
const tx=(cents,title='Senza categoria',extra)=>({cents,title,currency:'EUR',date:ym+'-19',...extra});
const accounts=(...transactions)=>[{id:'bcc',balance:{cents:10000},status:'ok',transactions}];

test('Limite totale: soglie in centesimi esatti, anche con importi non divisibili per cinque',()=>{
  for (const limit of [1,101,10000,Number.MAX_SAFE_INTEGER]) {
    const data=B.set({},ym,'all',limit);
    const near=Number((BigInt(limit)*4n+4n)/5n);
    for (const spent of [0,near-1,near,limit,limit+1].filter(Number.isSafeInteger)) {
      const [row]=B.rows(data,accounts(tx(-spent)),ym);
      const level=spent>limit?'over':spent===limit?'reached':spent>=near?'near':'ok';
      assert.deepEqual(copy(row),{id:'all',name:'Totale spese',limit,spent,remaining:limit-spent,level,available:true});
    }
  }
});

test('Avvisi del mese per totale e categorie, dal primo centesimo oltre il limite effettivo',()=>{
  let data=B.set(M.empty(),'recurring','all',1000);
  data=B.set(B.set(data,'recurring','food',500),ym,'all',500);
  const over=(cents,month=ym)=>copy(B.over(B.rows(data,accounts(tx(cents,'Pizzeria',{date:month+'-02'})),month)));
  assert.deepEqual(over(-500),[]);
  assert.deepEqual(over(-501),['all','food']);
  assert.deepEqual(over(-501,'2025-04'),['food']);
  assert.deepEqual(over(-1001,'2025-04'),['all','food']);
  assert.deepEqual(copy(B.over(B.rows(data,accounts(tx(-9000,'Pizzeria',{transfer:'matched'})),ym))),[]);
});

test('Le spese seguono categorie, correzioni e regole. I giroconti confermati sono esclusi',()=>{
  const purchase=tx(-300,'Caffè Roma',{localId:'esempio'});
  const report=accounts(purchase,tx(-50,'CAFFE Roma'),tx(-125,'Farmacia'),
    tx(-75,'Bonifico',{transfer:'possible'}),tx(-900,'Lidl',{transfer:'matched'}),
    tx(500,'Lidl'),tx(-700,'Lidl',{date:'2025-02-28'}),tx(-999,'Lidl',{date:null}));
  let data=M.empty();
  for (const [id,limit] of [['food',200],['groceries',350],['all',500],['other',75]])
    data=B.set(data,ym,id,limit);
  const original=B.rows(data,report,ym);
  assert.equal(original.find(r=>r.id==='food').spent,350);
  data=C.assign(data,'bcc',purchase,'groceries','Supermercato',true);
  const rows=B.rows(data,report,ym);
  assert.deepEqual(copy(rows.map(r=>[r.id,r.spent,r.remaining,r.level])),[
    ['all',550,-50,'over'],['groceries',350,0,'reached'],['food',0,200,'ok'],['other',75,0,'reached']
  ]);
  assert.equal(rows[1].name,'Spesa alimentare');
});

test('Mese non osservato e mese futuro senza valori fittizi, distinti dalla spesa zero',()=>{
  const data=B.set(B.set({},ym,'all',1000),'9999-12','all',1000);
  for (const [period,source] of [[ym,[]],[ym,accounts(tx(-1,'Bar',{date:'2025-02-21'}))],['9999-12',accounts()]]) {
    const [row]=B.rows(data,source,period);
    assert.deepEqual(copy(row),{id:'all',name:'Totale spese',limit:1000,spent:null,remaining:null,level:'unknown',available:false});
  }
  const [zero]=B.rows(data,accounts(tx(1000)),ym);
  assert.equal(zero.available,true);
  assert.equal(zero.spent,0);
  assert.equal(zero.remaining,1000);
  assert.equal(zero.level,'ok');
});

test('Mesi indipendenti, salvataggio, ripristino, modifica e rimozione immutabili',()=>{
  const initial=M.empty();
  const march=B.set(initial,ym,'food',1200);
  const april=B.set(march,'2025-04','food',2400);
  const changed=B.set(april,ym,'food',1000);
  const data=copy(M.save(changed,{wallet:'cash',kind:'out',cents:900,title:'Bar Roma',date:'2025-03-19'}));
  B.validate(data.budgets);
  assert.equal(B.rows(data,M.accounts(data),ym)[0].level,'near');
  const removed=B.set(data,ym,'food',null);
  assert.equal(B.rows(removed,[],ym).length,0);
  assert.equal(B.rows(removed,[],'2025-04')[0].limit,2400);
  assert.equal(initial.budgets,undefined);
  assert.deepEqual(copy(march.budgets),{[ym]:{food:1200}});
  assert.equal(april.budgets[ym].food,1200);
  assert.equal(data.budgets[ym].food,1000);
  assert.deepEqual(removed.entries,data.entries);
});

test('Backup compatibili senza limiti. Mesi, categorie e importi non validi rifiutati',()=>{
  B.validate(undefined);
  B.validate({});
  for (const invalid of [null,[],1,new Date(),{[ym]:[]},{[ym]:null},JSON.parse('{"__proto__":{}}')])
    assert.throws(()=>B.validate(invalid));
  for (const bad of [0,-1,1.1,'1',Number.MAX_SAFE_INTEGER+1,NaN,Infinity,undefined]) {
    assert.throws(()=>B.set({},ym,'all',bad));
    assert.throws(()=>B.validate({[ym]:{all:bad}}));
  }
  for (const id of ['income','transfer','nonvalido','__proto__','constructor']) {
    assert.throws(()=>B.set({},ym,id,10));
    assert.throws(()=>B.validate({[ym]:{[id]:10}}));
  }
  for (const bad of ['0000-01','2025-13','2025-00','25-01','2025-1','2025-03-01']) {
    assert.throws(()=>B.set({},bad,'all',10));
    assert.throws(()=>B.validate({[bad]:{all:10}}));
  }
});

test('Categoria personale rinominata e archiviata conserva budget, spese e modifiche al limite',()=>{
  const purchase=tx(-850,'Laboratorio',{localId:'prova1'});
  let data=C.create(M.empty(),'Creatività');
  data=C.create(data,'Ceramica','c1');
  data=C.assign(data,'bcc',purchase,'c1','s1',true);
  data=B.set(data,ym,'c1',1000);
  data=copy(C.archive(C.rename(data,'c1','Artigianato'),'c1',true));
  const report=accounts(purchase,tx(-50,'Laboratorio'));
  C.validate(data.categories,data.entries);
  B.validate(data.budgets,data);
  assert.throws(()=>B.validate(data.budgets,{}));
  assert.throws(()=>B.set(data,'2025-04','c1',500));
  assert.deepEqual(copy(B.rows(data,report,ym)),[
    {id:'c1',name:'Artigianato',limit:1000,spent:900,remaining:100,level:'near',available:true}
  ]);
  assert.equal(B.rows(B.set(data,ym,'c1',900),report,ym)[0].level,'reached');
  assert.equal(B.rows(B.set(data,ym,'c1',null),report,ym).length,0);
  const active=C.archive(data,'c1',false);
  assert.doesNotThrow(()=>B.set(active,'2025-04','c1',500));
});

test('Ogni mese ha lo stesso limite senza riporti. Il singolo mese prevale per la sola categoria scelta',()=>{
  let original=M.empty();
  original=B.set(original,'recurring','all',1000);
  original=B.set(original,'recurring','food',500);
  const local=B.set(B.set(original,ym,'food',200),'2025-04','all',700);
  const data=copy(B.set(local,'recurring','food',600));
  B.validate(data.budgets,data);
  assert.deepEqual(original.budgets.recurring.food,500);
  assert.equal(local.budgets.recurring.food,500);
  const report=accounts(tx(-300,'Bar Roma'),tx(-500,'Bar Roma',{date:'2025-04-03'}));
  const values=(d,m)=>copy(B.rows(d,report,m).map(r=>[r.id,r.limit,r.spent,r.level]));
  assert.deepEqual(values(data,ym),[['all',1000,300,'ok'],['food',200,300,'over']]);
  assert.deepEqual(values(data,'2025-04'),[['all',700,500,'ok'],['food',600,500,'near']]);
  for (const month of ['0001-01','9999-12'])
    assert.deepEqual(values(data,month),[['all',1000,null,'unknown'],['food',600,null,'unknown']]);
  const restored=B.set(data,ym,'food',null);
  assert.deepEqual(values(restored,ym),[['all',1000,300,'ok'],['food',600,300,'ok']]);
  assert.equal(restored.budgets[ym],undefined);
  assert.equal(data.budgets[ym].food,200);
  const removed=B.set(B.set(data,'recurring','all',null),'recurring','food',null);
  assert.deepEqual(removed.budgets.recurring,undefined);
  assert.deepEqual(values(removed,ym),[['food',200,300,'over']]);
  assert.deepEqual(values(removed,'2025-04'),[['all',700,500,'ok']]);
  assert.deepEqual(values(removed,'2025-05'),[]);
});

test('Il backup accetta anche soli ricorrenti. Le date, i limiti e le categorie restano vincolati',()=>{
  const data=copy(B.set(M.empty(),'recurring','all',550));
  B.validate(data.budgets,data);
  const [row]=B.rows(data,accounts(tx(-550)),ym);
  assert.equal(row.level,'reached');
  assert.throws(()=>B.rows(data,[],'recurring'));
  for (const invalid of [[],null,{all:0},{all:-1},{food:'10'},{food:null},{income:20},{transfer:1},
    {nonvalida:50},JSON.parse('{"__proto__":42}')]) assert.throws(()=>B.validate({recurring:invalid}));
  for (const invalid of [0,-5,1.5,undefined,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>B.set(data,'recurring','all',invalid));
  assert.throws(()=>B.set(data,'recurring','income',100));
  assert.throws(()=>B.validate({monthly:{all:100}}));
});

test('Fusione, archivio e ripristino della categoria mantengono gli importi. Conflitti bloccati in entrambi i versi',()=>{
  const fresh=C.create(M.empty(),'Gelaterie');
  const data=B.set(B.set(fresh,'recurring','food',500),ym,'food',250);
  const moved=copy(C.merge(data,'food','c1'));
  B.validate(moved.budgets,moved);
  assert.deepEqual(moved.budgets,{recurring:{c1:500},[ym]:{c1:250}});
  const archived=C.archive(moved,'c1',true);
  assert.equal(B.rows(archived,[],'2025-02')[0].limit,500);
  assert.throws(()=>B.set(archived,'2025-02','c1',123));
  assert.equal(B.set(archived,'recurring','c1',300).budgets.recurring.c1,300);
  assert.equal(B.set(archived,'recurring','c1',null).budgets.recurring,undefined);
  assert.throws(()=>C.merge(data,'food','income'),/spesa/);
  for (const period of ['recurring','2025-02']) {
    const clash=B.set(data,period,'c1',75), before=copy(clash);
    assert.throws(()=>C.merge(clash,'food','c1'),/budget/);
    assert.throws(()=>C.merge(clash,'c1','food'),/budget/);
    assert.deepEqual(copy(clash),before);
  }
});

test('Cambio categoria del limite mensile ripristina la base e lascia intatti gli altri mesi',()=>{
  let original=B.set(M.empty(),'recurring','food',800);
  original=B.set(B.set(original,ym,'food',550),'2025-04','home',900);
  const before=copy(original);
  const moved=B.move(original,ym,'food','home',650);
  assert.deepEqual(copy(original),before);
  assert.deepEqual(copy(moved.budgets),{recurring:{food:800},[ym]:{home:650},'2025-04':{home:900}});
  B.validate(moved.budgets,moved);
  const lines=accounts(tx(-700,'Affitto'),tx(-300,'Caffè Roma'));
  assert.deepEqual(copy(B.rows(moved,lines,ym).map(r=>[r.id,r.limit,r.spent])),
    [['food',800,300],['home',650,700]]);
  assert.deepEqual(copy(B.over(B.rows(moved,lines,ym))),['home']);
});

test('Cambio categoria della base ricorrente conserva tutte le eccezioni sulla categoria di origine',()=>{
  let data=B.set(M.empty(),'recurring','all',1000);
  data=B.set(B.set(data,ym,'all',600),'2025-04','all',800);
  const moved=copy(B.move(data,'recurring','all','food',700));
  B.validate(moved.budgets,moved);
  assert.deepEqual(moved.budgets,{recurring:{food:700},[ym]:{all:600},'2025-04':{all:800}});
  const standalone=B.move(moved,ym,'all','groceries',600);
  assert.equal(standalone.budgets[ym].all,undefined);
  assert.equal(standalone.budgets['2025-04'].all,800);
  assert.equal(B.rows(standalone,[],'2025-05').length,1);
});

test('Nessuna sovrascrittura tra categorie, anche se la collisione riguarda un altro mese del ricorrente',()=>{
  const base=B.set(B.set(M.empty(),'recurring','all',700),ym,'all',500);
  for(const period of ['recurring',ym,'2025-04']) {
    const data=B.set(base,period,'food',500), before=copy(data);
    assert.throws(()=>B.move(data,'recurring','all','food',500),/già un budget/);
    if(period!=='2025-04')assert.throws(()=>B.move(data,ym,'all','food',500),/già un budget/);
    assert.deepEqual(copy(data),before);
  }
});

test('Spostamento da una categoria archiviata, con controllo di origine, destinazione e importo',()=>{
  let data=C.create(M.empty(),'Giardino');
  data=C.archive(B.set(data,ym,'c1',700),'c1',true);
  const before=copy(data);
  const moved=B.move(data,ym,'c1','all',700);
  assert.equal(moved.budgets[ym].all,700);
  assert.throws(()=>B.move(moved,ym,'all','c1',700));
  for (const id of ['transfer','income','__proto__','inesistente'])assert.throws(()=>B.move(data,ym,'c1',id,700));
  for (const amount of [null,undefined,0,-1,1.1,Number.MAX_SAFE_INTEGER+1])
    assert.throws(()=>B.move(data,ym,'c1','all',amount));
  assert.throws(()=>B.move(data,'recurring','c1','all',700));
  assert.throws(()=>B.move(data,ym,'home','all',700));
  assert.deepEqual(copy(data),before);
});
