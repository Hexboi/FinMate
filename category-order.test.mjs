import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=name=>readFileSync(new URL('./android/'+name,import.meta.url),'utf8');
const html=read('index.html');
const core=html.split('<script id="ledgerCore">')[1].split('</script>')[0]
  .replace(/\/\* ([\w-]+\.js) \*\//g,(_,name)=>read(name));
const restore=html.match(/function readWallet\(json\) \{[\s\S]*?\n\}/)[0];
const {Categories:C,Manual:M,CategoryDefaults,readWallet}=runInNewContext(
  [core,read('plans.js'),read('preferences.js'),restore,';({Categories,Manual,CategoryDefaults,readWallet})'].join('\n'),{L:s=>s});
const copy=x=>JSON.parse(JSON.stringify(x));
const reload=data=>copy(readWallet(JSON.stringify(data)));
const ids=rows=>Array.from(rows,o=>o.id);
const main=(d,archived)=>ids(C.listFor(d,true).filter(o=>o.id!=='transfer' && (archived===undefined || o.archived===archived)));
const options=(d,id)=>ids(C.resolve(d,id).options);
const tx={localId:'esempio',title:'Trattoria',cents:-1000,currency:'EUR'};

test('Principali attive e archiviate mantengono gli spazi reciproci. Catalogo iniziale e assegnazioni restano invariati',()=>{
  let d=CategoryDefaults.fresh();
  d=C.assign(d,'tr',tx,'c5','s1',true);
  d=C.archive(C.archive(d,'food',true),'home',true);
  const old=copy(d), before=main(d), visible=main(d,false).reverse(), hidden=main(d,true).reverse();
  const a=C.reorder(d,visible), b=C.reorder(a,hidden);
  assert.deepEqual(main(a,false),visible);
  assert.deepEqual(main(a,true),main(d,true));
  assert.deepEqual(main(b,true),hidden);
  assert.deepEqual(main(b,false),visible);
  assert.deepEqual(main(b).map(id=>hidden.includes(id)),before.map(id=>hidden.includes(id)));
  const next=reload(b);
  assert.deepEqual(main(next),main(b));
  assert.deepEqual(main(C.archive(C.archive(next,'home',false),'food',false),false),main(next));
  assert.deepEqual(copy(d),old);
  assert.deepEqual(main(d),before);
  delete next.categories.order;
  assert.deepEqual(next,old);
  assert.deepEqual(main(CategoryDefaults.fresh()),main(old));
  for (const [account,row] of [['tr',tx],['bcc',tx],['bcc',{...tx,title:'Cena'}]]) {
    const {id,subId,source}=C.get(d,account,row), c=C.get(b,account,row);
    assert.deepEqual([c.id,c.subId,c.source],[id,subId,source]);
  }
});

function branch() {
  let d=C.create(M.fresh(),'Luoghi');
  for (const label of ['Primo','Secondo','Terzo']) d=C.create(d,label,'c1');
  for (const [label,under] of [['A','s1'],['B','s1'],['C','s2'],['D','s2']]) d=C.create(d,label,'c1',null,under);
  return C.archive(C.archive(d,'c1',true,'s5'),'c1',true,'s3');
}

test('Ogni madre porta con sé tutto il ramo, anche dopo aver riordinato le sole figlie incluse le archiviate',()=>{
  const base=branch(), before=options(base,'c1');
  const a=C.reorder(base,['s5','s4'],'c1','s1');
  const b=C.reorder(a,['s2','s3','s1'],'c1');
  const c=C.reorder(b,['s7','s6'],'c1','s2');
  const expected=['s2','s7','s6','s3','s1','s5','s4'];
  assert.deepEqual(options(c,'c1'),expected);
  assert.deepEqual(options(b,'c1'),['s2','s6','s7','s3','s1','s5','s4']);
  assert.deepEqual(options(base,'c1'),before);
  assert.deepEqual(options(reload(c),'c1'),expected);
  assert.deepEqual(ids(C.listFor(c).find(o=>o.id==='c1').options),['s2','s7','s6','s1','s4']);
  const root=C.resolve(c,'c1');
  assert.deepEqual(copy(root.subs),Array.from(root.options,o=>o.name));
  assert.equal(C.resolve(c,'c1','s5').sub,'Primo › B');
  assert.deepEqual(options(C.rename(c,'c1','Nuovo','s2'),'c1'),expected);
});

test('Creazione, promozione, cambio di categoria ed eliminazione riconciliano gli ID con il nuovo albero',()=>{
  let d=branch();
  d=C.reorder(d,main(d,false).reverse());
  d=C.reorder(C.reorder(d,['s5','s4'],'c1','s1'),['s2','s3','s1'],'c1');
  d=reload(C.create(d,'Quarto','c1'));
  assert.deepEqual(options(d,'c1'),['s2','s6','s7','s3','s1','s5','s4','s8']);
  d=reload(C.merge(d,'c1','','s1'));
  assert.deepEqual(options(d,'c1'),['s2','s6','s7','s3','s5','s4','s8']);
  const home=options(d,'home').reverse();
  d=reload(C.reorder(d,home,'home'));
  d=reload(C.moveSub(d,'c1','s2','home'));
  assert.deepEqual(options(d,'c1'),['s3','s5','s4','s8']);
  assert.deepEqual(options(d,'home'),[...home,'s1','s2','s3']);
  d=reload(C.merge(d,'home','','s1'));
  assert.deepEqual(options(d,'home'),[...home,'s2','s3']);
  const prior=main(d);
  d=reload(C.create(d,'Nuova'));
  assert.deepEqual(main(d),[...prior,'c2']);
  d=reload(C.merge(d,'c1','c2'));
  assert.deepEqual(main(d),[...prior.filter(id=>id!=='c1'),'c2']);
  assert.equal('c1' in d.categories.order,false);
});

test('Ordine degli ID predefiniti senza modifiche al catalogo, copie distinte e compatibilità storica',()=>{
  const d=M.fresh(), prior=options(d,'food'), reversed=prior.slice().reverse();
  const a=C.reorder(d,reversed,'food');
  reversed.length=0;
  assert.deepEqual(options(a,'food'),prior.slice().reverse());
  assert.deepEqual(options(reload(a),'food'),prior.slice().reverse());
  assert.deepEqual(options(reload(d),'food'),prior);
  assert.deepEqual(ids(C.list.find(o=>o.id==='food').options),prior);
  assert.equal(a.categories.catalog,undefined);
  assert.equal(C.get(a,'bcc',tx).subId,'Ristorante');
  const b=C.reorder(a,prior,'food');
  assert.deepEqual(options(b,'food'),prior);
  assert.deepEqual(options(a,'food'),prior.slice().reverse());
});

test('Rifiuta permutazioni parziali, miste, duplicate, estranee o dirette al livello sbagliato',()=>{
  const d=C.archive(branch(),'food',true), before=copy(d);
  const visible=main(d,false);
  for (const args of [[[]],[null],[visible.slice(1)],[main(d)],[['transfer',...visible.slice(1)]],
    [['missing',...visible.slice(1)]],[[visible[1],...visible.slice(1)]],
    [['s2','s1'],'c1'],[['s2','s3','s4'],'c1'],[['s4','s5'],'c1','s2'],
    [['s4','s4'],'c1','s1'],[['s1'],'transfer'],[['s1'],'c9'],[visible,'','s1']])
    assert.throws(()=>C.reorder(d,...args));
  assert.deepEqual(copy(d),before);
});

test('Il ripristino rifiuta ordini obsoleti, malformati e figli separati dalla madre',()=>{
  const d=branch(), all=main(d), c1=options(d,'c1');
  for (const order of [null,[],{},false,{transfer:[]},{missing:['s1']},{all:null},
    {all:all.slice(1)},{all:[...all,'transfer']},{all:[all[1],...all.slice(1)]},
    {c1:['s9',...c1.slice(1)]},{c1:[c1[1],c1[0],...c1.slice(2)]},{c1:c1.slice(1)}])
    assert.throws(()=>reload({...d,categories:{...d.categories,order}}));
});
