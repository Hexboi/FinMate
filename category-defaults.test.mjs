import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=n=>readFileSync(new URL('./android/'+n,import.meta.url),'utf8');
const core=read('index.html').split('<script id="ledgerCore">')[1].split('</script>')[0]
  .replace(/\/\* ([\w-]+\.js) \*\//g,(_,name)=>read(name));
const {Categories:C,Manual:M,defaults}=runInNewContext(core+
  '\n;({Categories,Manual,defaults:typeof CategoryDefaults==="undefined"?null:CategoryDefaults})');
const clone=v=>JSON.parse(JSON.stringify(v));
const rows=d=>C.listFor(d,true).filter(c=>c.id!=='transfer');
const diner={localId:'lunch1',title:'Trattoria',cents:-1000,currency:'EUR',date:'2026-03-01'};

test('Primo avvio con le categorie aggiornate, nessun conto o movimento personale',()=>{
  const d=defaults?defaults.fresh():M.fresh();
  assert.equal(rows(d).length,9);
  const subs=rows(d).flatMap(c=>c.options);
  assert.equal(subs.filter(s=>!s.under).length,22);
  assert.equal(subs.filter(s=>s.under).length,16);
  assert.equal(C.resolve(d,'food').name,'Spesa');
  assert.equal(C.resolve(d,'c5').name,'Ristorante');
  assert.equal(C.validChoice(d,'food','Ristorante'),false);
  assert.equal(C.get(d,'tr',diner).name,'Ristorante');
  assert.equal(C.get(d,'tr',diner).subId,'');
  const {categories,...rest}=d;
  assert.deepEqual(clone(rest),clone(M.fresh()));
  assert.deepEqual(clone(categories.items),{});
  assert.deepEqual(clone(categories.rules),{});
  assert.deepEqual(Object.keys(categories).sort(),['catalog','items','rules']);
  categories.catalog.length=0;
  assert.equal(rows(defaults.fresh()).length,9);
});

test('Il passaggio al nuovo catalogo sposta scelte e regole esistenti, preservando il resto',()=>{
  const d=defaults?defaults.fresh():M.fresh();
  assert.equal(C.validChoice(d,'food','Ristorante'),false);
  const saved=clone(d);
  const changes=saved.categories.catalog.filter(o=>o.parent!=='food'||o.id!=='Ristorante');
  changes.unshift({parent:'food',id:'Ristorante',name:'Ristorante',archived:false,icon:'restaurant',color:'#FF4100'});
  saved.categories.catalog=changes;
  const before=M.create(C.assign(saved,'tr',diner,'food','Ristorante',true),'Cassa locale',2300);
  before.budgets={recurring:{food:10000,c5:5000}};
  const original=clone(before), next=defaults.upgrade(before);
  assert.deepEqual(clone(before),original);
  assert.equal(C.get(next,'tr',diner).id,'c5');
  assert.equal(C.get(next,'tr',diner).source,'manual');
  assert.equal(C.get(next,'tr',{...diner,localId:'lunch2'}).source,'rule');
  assert.equal(C.get(next,'tr',{...diner,localId:'lunch2'}).id,'c5');
  assert.equal(C.validChoice(next,'food','Ristorante'),false);
  assert.deepEqual(clone(next.categories.catalog),clone(d.categories.catalog));
  assert.deepEqual(clone(next.budgets),original.budgets);
  assert.deepEqual(clone(next.opening),original.opening);
  assert.deepEqual(clone(next.wallets),original.wallets);
  assert.equal(defaults.upgrade(next),next);
  const other=C.rename(before,'c5','Altro locale');
  assert.equal(defaults.upgrade(other),other);
  const fresh=M.fresh();
  assert.equal(defaults.upgrade(fresh),fresh);
});

test('Il riordino del catalogo 3.0.3 rimane locale e non altera Ristorante, filtri e regole',()=>{
  const validation=read('index.html').match(/function readWallet\(json\) \{[\s\S]*?\n\}/)[0];
  const {readWallet,Budgets}=runInNewContext([core,read('plans.js'),read('preferences.js'),validation,
    ';({readWallet,Budgets})'].join('\n'),{L:s=>s});
  const d=C.assign(defaults.fresh(),'tr',diner,'c5','s1',true);
  d.analysis=[{name:'Preferiti',period:'month',filters:{category:'c5',sub:'s1'}}];
  d.budgets={recurring:{food:10000,c5:5000}};
  const old=readWallet(JSON.stringify(d));
  const order=['c5','food','home','shopping','finance','income','other','c1','c2'];
  assert.equal(rows(old)[0].id,'food');
  const moved=C.reorder(C.reorder(old,order),['s2','s1'],'c5');
  const next=readWallet(JSON.stringify(moved));
  assert.deepEqual(Array.from(rows(next),c=>c.id),order);
  assert.deepEqual(Array.from(Budgets.targets(next).keys()).slice(0,3),['all','c5','food']);
  const choice=C.get(next,'tr',diner);
  assert.deepEqual([choice.id,choice.subId,choice.source],['c5','s1','manual']);
  assert.deepEqual(Array.from(choice.options,o=>o.id),['s2','s1']);
  assert.equal(C.get(next,'tr',{...diner,localId:'lunch2'}).source,'rule');
  assert.equal(C.get(next,'tr',{...diner,title:'Osteria',localId:'lunch3'}).id,'c5');
  assert.equal(defaults.upgrade(next),next);
  for(const field of ['analysis','budgets','opening','entries'])assert.deepEqual(clone(next[field]),clone(old[field]));
  assert.equal(rows(old)[0].id,'food');
  assert.equal(rows(defaults.fresh())[0].id,'food');
});
