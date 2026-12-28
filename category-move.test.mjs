import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Stessi modelli e validatore del ripristino della WebView, con dati sintetici.
const file=name=>readFileSync(new URL('./android/'+name,import.meta.url),'utf8');
const read=file('index.html').match(/function readWallet\(json\) \{[\s\S]*?\n\}/)[0];
const models=['manual','subicons','categories','transfers','splits','duplicates','investments',
  'trade-plan','stats','budgets','plans','preferences'].map(name=>file(name+'.js'));
const {Categories:C,Manual:M,Splits:S,Transfers:T,readWallet}=runInNewContext(
  models.concat(read,';({Categories,Manual,Splits,Transfers,readWallet})').join('\n'),{L:s=>s});
const copy=x=>JSON.parse(JSON.stringify(x));
const reload=data=>copy(readWallet(JSON.stringify(data)));
const bank='bank0123456789abcdef', date='2025-03-16';
const tx={localId:'esempio',date,currency:'EUR',title:'Locanda del lago',cents:-1000};
const automatic=(data,title)=>{
  const c=C.get(data,bank,{title,cents:-1});
  assert.equal(c.source,'auto');
  return [c.id,c.subId];
};
const filter=(category,sub,name='Prova')=>({name,period:'month',filters:{category,...(sub?{sub}:{}),min:1}});

test('Spesa → Ristorante confluisce nella principale, incluse regole, quote, filtri e classificazione futura',()=>{
  let data=C.create(C.rename(M.fresh(),'food','Spesa'),'Ristorante');
  data=C.merge(data,'food','Ristorante','Pizzeria');
  data=C.merge(data,'groceries','food','',{'':'Ristorante',Supermercato:'Caffetteria'});
  data=M.save(data,{kind:'out',wallet:'cash',title:'Contanti',date,cents:100});
  data=C.assign(data,'cash',M.accounts(data).find(a=>a.id==='cash').transactions[0],'food','Ristorante');
  data=C.assign(data,bank,tx,'food','Ristorante',true);
  const partner={...tx,localId:'quota',cents:200};
  data=S.set(data,[{id:bank,transactions:[tx]},{id:'tr',transactions:[partner]}],bank,tx,[
    {id:'food',sub:'Ristorante',cents:700},{id:'food',sub:'Caffetteria',cents:100},
    {peer:T.rows.ref('tr',partner),cents:200}]);
  data.analysis=[filter('food','Ristorante'),filter('food','','Intera categoria')];
  data.budgets={recurring:{food:20000,c1:10000}};
  const before=reload(data), next=reload(C.moveSub(data,'food','Ristorante','c1',true));
  assert.deepEqual(copy(data),before);
  assert.equal(C.validChoice(next,'food','Ristorante'),false);
  assert.equal(C.resolve(next,'c1').options.length,0);
  assert.deepEqual(next.categories.items['b:'+bank+':esempio'],{id:'c1',sub:''});
  assert.deepEqual(next.categories.items['m:1'],{id:'c1',sub:''});
  const remembered=C.get(next,'tr',tx);
  assert.deepEqual([remembered.id,remembered.subId,remembered.source],['c1','','rule']);
  assert.deepEqual(next.analysis,[filter('c1',''),before.analysis[1]]);
  assert.deepEqual(next.splits[0].parts,[{id:'c1',sub:'',cents:700},...before.splits[0].parts.slice(1)]);
  for (const k of ['entries','budgets','opening','nextId']) assert.deepEqual(next[k],before[k]);
  for (const title of ['Cena','Pizzeria','Panetteria']) assert.deepEqual(automatic(next,title),['c1','']);
  assert.deepEqual(automatic(next,'Conad'),['food','Caffetteria']);
  const gone=reload(C.merge(next,'food','other'));
  for (const title of ['Cena','Pizzeria','Panetteria']) assert.deepEqual(automatic(gone,title),['c1','']);
  assert.deepEqual(automatic(gone,'Conad'),['other','']);
  const final=reload(C.merge(gone,'c1','home'));
  for (const title of ['Cena','Pizzeria','Panetteria']) assert.deepEqual(automatic(final,title),['home','']);
});

function branch() {
  let d=C.create(M.fresh(),'Locali','food',{icon:'food',color:'#112233'});
  d=C.create(d,'Pranzo fuori','food',{icon:'restaurant',color:'#445566'},'s1');
  d=C.archive(C.create(d,'Cena fuori','food',null,'s1'),'food',true,'s3');
  d=C.merge(d,'food','s1','Ristorante');
  d=C.merge(d,'groceries','food','',{'':'s2'});
  d=C.assign(d,bank,tx,'food','s2',true);
  d.analysis=[filter('food','s1'),filter('food','s2','Figlia'),filter('food','s3','Archiviata')];
  return d;
}

test('Spostamento di un ramo con stili e figlie archiviate, ID occupati o ritirati e successiva unione',()=>{
  let d=C.create(branch(),'Preesistente','home');
  d=C.merge(C.create(d,'Ritirata','home'),'home','','s2');
  const moved=reload(C.moveSub(d,'food','s1','home'));
  const opt=C.resolve(moved,'home').options.filter(o=>/^s\d/.test(o.id));
  assert.deepEqual(copy(opt.map(o=>[o.id,o.name,o.archived])),[
    ['s1','Preesistente',false],['s3','Locali',false],['s4','Locali › Pranzo fuori',false],['s5','Locali › Cena fuori',true]]);
  assert.deepEqual(copy(C.style(moved,'home','s3')),{icon:'food',color:'#112233'});
  assert.deepEqual(copy(C.style(moved,'home','s4')),{icon:'restaurant',color:'#445566'});
  assert.deepEqual(moved.analysis,[filter('home','s3'),filter('home','s4','Figlia'),filter('home','s5','Archiviata')]);
  assert.deepEqual(moved.categories.items['b:'+bank+':esempio'],{id:'home',sub:'s4'});
  assert.deepEqual(automatic(moved,'Cena'),['home','s3']);
  assert.deepEqual(automatic(moved,'Conad'),['home','s4']);
  const back=reload(C.moveSub(moved,'home','s3','food'));
  assert.deepEqual(automatic(back,'Cena'),['food','s4']);
  assert.deepEqual(automatic(back,'Conad'),['food','s5']);
  const final=reload(C.merge(back,'food','Caffetteria','s4'));
  assert.deepEqual(automatic(final,'Cena'),['food','Caffetteria']);
  assert.equal(C.resolve(final,'food','s5').under,'Caffetteria');
});

test('Assorbire promuove le figlie. Spostare una sola foglia usa il nome semplice e lascia gli altri riferimenti intatti',()=>{
  const data=branch();
  const promoted=reload(C.moveSub(data,'food','s1','home',true));
  assert.deepEqual(automatic(promoted,'Cena'),['home','']);
  assert.deepEqual(automatic(promoted,'Conad'),['home','s1']);
  assert.equal(C.resolve(promoted,'home','s1').sub,'Pranzo fuori');
  assert.equal(C.resolve(promoted,'home','s2').subArchived,true);
  assert.deepEqual(promoted.analysis,[filter('home',''),filter('home','s1','Figlia'),filter('home','s2','Archiviata')]);
  const leaf=reload(C.moveSub(data,'food','s2','home'));
  assert.equal(C.resolve(leaf,'home','s1').sub,'Pranzo fuori');
  assert.equal(C.resolve(leaf,'food','s3').under,'s1');
  assert.deepEqual(automatic(leaf,'Cena'),['food','s1']);
  assert.deepEqual(automatic(leaf,'Conad'),['home','s1']);
  assert.deepEqual(reload(C.moveSub(data,'food','s1','food',true)),reload(C.merge(data,'food','','s1')));
});

test('Omonimie, archivi e destinazioni non valide non alterano la sorgente',()=>{
  const data=branch(), before=copy(data);
  const duplicate=C.archive(C.create(data,'Locàli','home'),'home',true,'s1');
  assert.throws(()=>C.moveSub(duplicate,'food','s1','home'),/Nome già in uso/);
  const child=C.create(data,'Pranzo fuori','home');
  assert.throws(()=>C.moveSub(child,'food','s1','home',true),/Nome già in uso/);
  assert.throws(()=>C.moveSub(child,'food','s2','home'),/Nome già in uso/);
  for (const args of [['food','s1','food'],['food','s1','transfer'],['transfer','s1','food'],
    ['food','','home'],['food','s3','home'],['food','s8','home'],['food','s1','c42'],
    ['food','s1','home','false']]) assert.throws(()=>C.moveSub(data,...args));
  for (const id of ['food','home']) assert.throws(()=>C.moveSub(C.archive(data,id,true),'food','s1','home'));
  assert.deepEqual(copy(data),before);
});

test('Il ripristino rifiuta riferimenti ambigui o indiretti anche nelle vecchie regole automatiche',()=>{
  const d=reload(C.moveSub(branch(),'food','s1','home'));
  for (const target of [{id:'home',sub:'s7'},{id:'transfer',sub:''},{id:'c99',sub:''},
    {id:'food',sub:'s1'},{id:'home',sub:'s1',extra:true},{id:'home'},null,[],42]) {
    const broken=copy(d);
    broken.categories.catalog.find(r=>r.parent==='food' && r.id==='Ristorante').to=target;
    assert.throws(()=>reload(broken));
    const alias=copy(d);
    alias.categories.catalog.find(r=>!r.parent && r.id==='groceries').routes['']=target;
    assert.throws(()=>reload(alias));
  }
});
