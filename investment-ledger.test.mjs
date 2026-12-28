import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=file=>readFileSync(new URL('./android/'+file,import.meta.url),'utf8');
const page=read('index.html');
const core=page.split('<script id="ledgerCore">')[1].split('</script>')[0]
  .replace(/\/\* ([\w-]+\.js) \*\//g,(_,name)=>read(name));
const ledger=page.slice(page.indexOf('const normalized ='),page.indexOf('function pair(label,value)'));
const money=page.slice(page.indexOf('function money('),page.indexOf('function fitAmounts('));
const tx=(localId,cents=-5000,date='2026-03-16',title='Piano mensile')=>
  ({localId,cents,date,title,currency:'EUR'});
const bank=rows=>({id:'tr',status:'ok',transactions:rows,balance:{cents:10000,currency:'EUR'}});

// WebView in memoria. Esegui lo stesso calcolo dei saldi e la stessa lista dell'APK.
function setup(cash){
  const nodes=new Map();
  function el(tag,cls='',textContent=''){
    const children=[];
    return {tag,cls,children,textContent,hidden:false,value:'',classList:{add(){}},
      setAttribute(){},append(...items){children.push(...items)},
      replaceChildren(...items){children.splice(0,children.length,...items)}};
  }
  const $=id=>{if(!nodes.has(id))nodes.set(id,el(id));return nodes.get(id)};
  const button=(cls,onclick,...items)=>{
    const b=el('button',cls); b.onclick=onclick; b.append(...items); return b;
  };
  const ctx={el,$,button,document:{createDocumentFragment:()=>el('fragment')},
    badge:el,categoryIcon:()=>el('icon'),day:x=>x,state:a=>a.status,problematic:()=>false,L:x=>x,
    number:new Intl.NumberFormat('it-IT',{minimumFractionDigits:2}),walletPort:{},
    duplicateGroups:()=>[],splitLabel:()=>'',duplicateLabel:()=>'',showTransaction:(a,t)=>[a.id,t]};
  const api=runInNewContext(core+'\n'+money+'\n'+ledger+
    '\n;({Manual,Categories,Investments,Transfers,Stats,Budgets,projectedAccounts,ledger})',ctx);
  const view=d=>api.projectedAccounts(d,[bank(cash)]);
  const confirm=(d,i=0,repeat=false)=>{
    const accounts=view(d);
    return api.Investments.set(d,accounts,accounts[0].transactions[i],true,repeat);
  };
  function render(d,filter='',query='',accounts=view(d),privateMode=false){
    Object.assign(ctx,{filter,accounts,walletData:d,privateMode,labels:api.Manual.names(d)});
    $('query').value=query;
    api.ledger();
    const walk=node=>[node,...(node.children||[]).flatMap(walk)];
    const text=n=>typeof n==='string'?n:n.textContent+n.children.map(text).join('');
    const rows=walk($('movements')).filter(n=>n.cls==='tx').map(n=>({
      caption:text(n.children[1]),amount:text(n.children[2]),open:n.onclick}));
    return {rows,count:$('period').textContent};
  }
  return {...api,confirm,view,render};
}

test('Versamento già categorizzato: una riga neutra nel totale, due segni per conto, categoria recuperabile',()=>{
  const cash=[tx('pac')], {Manual:M,Categories:C,Investments:I,Stats,Budgets,confirm,render,view}=setup(cash);
  const base=C.assign(Budgets.set(M.fresh(),'2026-03','all',10000),'tr',cash[0],'food','Ristorante');
  const data=confirm(base), saved=JSON.stringify(data), accounts=view(data);
  const all=render(data);
  assert.equal(all.count,'1 movimento');
  assert.equal(all.rows.length,1);
  assert.match(all.rows[0].caption,/Giroconto titoli.*Trade Republic → Investimenti TR/);
  assert.equal(all.rows[0].amount,'50,00\u00a0€');
  assert.equal(all.rows[0].open()[0],'tr');
  assert.equal(render(data,'tr').rows[0].amount,'−50,00\u00a0€');
  assert.equal(render(data,'invest').rows[0].amount,'+50,00\u00a0€');
  assert.equal(render(data,'','piano mensile').count,'1 movimento');
  assert.equal(render(data,'','investimenti').count,'1 movimento');
  assert.equal(render(data,'','',accounts,true).rows[0].amount,'••••••');
  const m=Stats.month(accounts,data,'2026-03');
  assert.deepEqual([m.total,m.income,m.expenses],[15000,0,0]);
  assert.equal(Budgets.rows(data,accounts,'2026-03')[0].spent,0);
  assert.equal(JSON.stringify(data),saved);
  const restored=I.set(data,accounts,accounts[0].transactions[0],false);
  assert.equal(render(restored).count,'1 movimento');
  assert.match(render(restored).rows[0].caption,/Ristorante/);
  assert.equal(C.get(restored,'tr',cash[0]).source,'manual');
});

test('Due rate identiche e una vendita restano tre operazioni anche a portafoglio rinominato',()=>{
  const cash=[tx('a'),tx('b'),tx('c',1000,'2026-03-18','Vendita')];
  const {Manual:M,confirm,render}=setup(cash);
  let d=M.fresh();
  for(let i=0;i<3;i++)d=confirm(d,i);
  d=M.rename(d,'invest','Titoli personali');
  const {rows,count}=render(d);
  assert.equal(count,'3 movimenti');
  assert.deepEqual(rows.map(r=>r.open()[1].localId),['c','a','b']);
  assert.match(rows[0].caption,/Titoli personali → Trade Republic/);
  assert.equal(rows[0].amount,'10,00\u00a0€');
  assert.equal(render(d,'invest').rows[0].amount,'−10,00\u00a0€');
  assert.equal(render(d,'tr').rows[0].amount,'+10,00\u00a0€');
  assert.equal(render(d,'','Piano').count,'2 movimenti');
});

test('Regola mensile, valutazione e spesa autonoma non si confondono con una seconda copia',()=>{
  const cash=[tx('inizio'),tx('rata',-5000,'2026-04-16'),tx('spesa',-5000,'2026-04-16','Negozio')];
  const {Manual:M,Investments:I,confirm,render}=setup(cash);
  const d=I.mark(confirm(M.fresh(),0,true),'2026-04-16',10200);
  assert.equal(render(d).count,'4 movimenti');
  assert.equal(render(d,'','Giroconto').count,'2 movimenti');
  assert.equal(render(d,'','Negozio').rows[0].amount,'−50,00\u00a0€');
  assert.equal(render(d,'','Valutazione').rows[0].amount,'+2,00\u00a0€');
});

test('Una contropartita assente, ambigua o non coerente non nasconde righe',()=>{
  const {Manual:M,confirm,view,render}=setup([tx('solo')]);
  const d=confirm(M.fresh()), accounts=view(d);
  const portfolio=accounts.find(a=>a.id==='invest'), other=portfolio.transactions[0];
  const count=rows=>render(d,'','',accounts.map(a=>a===portfolio?{...a,transactions:rows}:a)).rows.length;
  assert.equal(count([]),1);
  assert.equal(count([other,{...other}]),3);
  for(const patch of [{date:'2026-03-15'},{cents:4999},{currency:'USD'},{peer:'cash'},
    {transfer:'possible'},{splitPeer:true},{localId:'altro'},{investment:false}])
    assert.equal(count([{...other,...patch}]),2);
  assert.equal(count([other]),1);
});

test('Anche un collegamento esplicito TR–titoli usa i riferimenti salvati e cerca entrambe le descrizioni',()=>{
  const cash=[tx('conto')], {Manual:M,Investments:I,Transfers:T,view,render}=setup(cash);
  let d=I.mark(M.fresh(),'2026-03-01',10000);
  d=M.save(d,{wallet:'invest',kind:'in',title:'Titoli speciali',date:'2026-03-17',cents:5000});
  const accounts=view(d), counter=accounts.find(a=>a.id==='invest').transactions.find(t=>t.manualId);
  const linked=T.link(d,accounts,'tr',cash[0],'invest',counter);
  assert.equal(render(linked).count,'2 movimenti');
  assert.equal(render(linked,'','Titoli speciali').rows[0].amount,'50,00\u00a0€');
  assert.equal(render(linked,'','Piano mensile').count,'1 movimento');
  assert.equal(render(linked,'invest').count,'2 movimenti');
  assert.equal(render(T.unlink(linked,'tr',cash[0])).count,'3 movimenti');
});
