import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=file=>readFileSync(new URL('../android/'+file,import.meta.url),'utf8');
const page=source('index.html');
const core=page.split('<script id="ledgerCore">')[1].split('</script>')[0]
  .replace(/\/\* ([\w-]+\.js) \*\//g,(_,name)=>source(name));
const block=(start,end)=>page.slice(page.indexOf(start),page.indexOf(end,page.indexOf(start)));
const code=[core,source('plans.js'),source('preferences.js'),source('wallets.js'),
  block('function readWallet(', 'function previewBackup('),block('function transferInfo(', 'const categoryFor =')].join('\n');
const model=(options={})=>runInNewContext(code+
  '\n;({Manual,Categories,Transfers,Preferences,CardDuplicates,Splits,Stats,Plans,projectedAccounts,readWallet,transferInfo,updateWallets})',
  {L:x=>x,...options});
const copy=v=>JSON.parse(JSON.stringify(v));
const id1='bank01abcdef12345678', id2='bank0123456789abcdef';
const tx=(localId,cents)=>({localId,cents,currency:'EUR',date:'2025-03-12',dateKind:'contabile',title:'Acquisto'});
const bank=(id,kind='account',transactions=[])=>({id,kind,transactions,bank:'Banca Esempio',name:'Personale',
  balance:{cents:10000,currency:'EUR'},status:'ok'});

test('Prima installazione, nessun conto di esempio e un solo portafoglio manuale',()=>{
  const {Manual:M,Preferences:P,readWallet,projectedAccounts}=model();
  const data=readWallet(JSON.stringify(M.fresh()));
  assert.deepEqual(copy(P.get(data).order),[]);
  assert.equal(P.get(data).wallet,'cash');
  assert.deepEqual(copy(projectedAccounts(data,[]).map(a=>[a.id,a.balance.cents])),[['cash',0]]);
  assert.equal(M.create(data,'Satispay').wallets.names.w1,'Satispay');
  const legacy=readWallet(JSON.stringify(M.empty()));
  assert.deepEqual(copy(M.ids(legacy)),['satispay','cash']);
});

test('Due rapporti della stessa banca, icone, nomi, filtri e categorie dopo un backup',()=>{
  const {Manual:M,Preferences:P,readWallet,Categories:C,Stats:S}=model();
  const first=bank(id1,'account',[tx('a',-640)]), card=bank(id2,'card',[tx('a',-330)]);
  const list=M.setBanks([first,card]);
  assert.deepEqual(copy(M.bankIds()),[id1,id2]);
  assert.equal(M.names()[id1],'Personale');
  assert.equal(M.names()[id2],'Personale (2)');
  assert.equal(M.style(null,id1).icon,'bank');
  assert.equal(M.style(null,id2).icon,'card');
  let data=M.rename(M.fresh(),id1,'Principale');
  data=M.setStyle(data,id2,{icon:'visa',color:'blue'});
  data=C.assign(data,id2,card.transactions[0],'other','',false);
  data.preferences={...P.get(data),order:[id2,id1]};
  data.analysis=[{name:'Carta',period:'month',filters:{accounts:[id2]}}];
  assert.equal(S.report(list,data,'2025-03','month',data.analysis[0].filters).expenses,330);
  const backup=JSON.stringify(data);
  assert.ok(!backup.includes('Banca Esempio'));
  M.setBanks([]);
  const restored=readWallet(backup);
  assert.deepEqual(copy(P.get(restored).order),[]);
  M.setBanks([first,card,bank('tr')]);
  assert.deepEqual(copy(P.get(restored).order),[id2,id1,'tr']);
  assert.equal(M.names(restored)[id1],'Principale');
  assert.equal(M.style(restored,id2).icon,'visa');
  assert.equal(C.get(restored,id2,card.transactions[0]).source,'manual');
  assert.notEqual(C.get(restored,id1,first.transactions[0]).source,'manual');
  assert.deepEqual(copy(restored),copy(data));
});

test('Giroconti bancari nativi e collegamenti manuali tra due banche dinamiche',()=>{
  const labels={};
  const {Manual:M,Transfers:T,transferInfo,readWallet,projectedAccounts,Stats:S}=model({labels});
  const first=bank(id1,'account',[tx('a',-120)]), second=bank(id2,'card',[tx('b',120)]);
  const banks=M.setBanks([first,second]), data=M.fresh();
  Object.assign(labels,M.names());
  const linked=T.link(data,banks,id1,first.transactions[0],id2,second.transactions[0]);
  const view=projectedAccounts(readWallet(JSON.stringify(linked)),banks);
  assert.equal(view[0].transactions[0].peer,id2);
  assert.equal(S.month(view,linked,'2025-03').expenses,0);
  assert.equal(transferInfo(first,{...first.transactions[0],transfer:'matched',peer:id2}).caption,
    'Personale → Personale (2)');
  assert.equal(transferInfo(first,{...first.transactions[0],transfer:'matched',peer:'__proto__'}).kind,'possible');
  const manual=T.counterpart(data,projectedAccounts(data,banks),id1,first.transactions[0],'cash');
  assert.equal(readWallet(JSON.stringify(manual)).entries[0].title,'Prelievo da Personale');
});

test('Le scelte sui doppioni rimangono nel singolo conto e sopravvivono al ripristino',()=>{
  const {Manual:M,CardDuplicates:D,readWallet}=model();
  const banks=M.setBanks([id1,id2].map(id=>bank(id,'card',[tx('x',-25),tx('y',-25)])));
  const data=M.fresh(), groups=D.groups(data,banks);
  assert.equal(groups.length,2);
  const picked=D.decide(data,banks,groups[0].key,groups[0].keep.localId);
  const restored=readWallet(JSON.stringify(picked));
  assert.deepEqual(copy(D.apply(restored,banks).map(a=>a.transactions.length)),[1,2]);
});

test('Nessuna sovrapposizione con chiavi di portafogli, ID malformati e profili duplicati',()=>{
  const {Manual:M,readWallet,Preferences:P}=model(), data=M.fresh();
  for(const id of ['bank','bank01ABCDEF12345678',id1+'c','cash','w1','__proto__','bank:a',null,[id1]]){
    assert.equal(M.isBank(id),false);
    assert.throws(()=>readWallet({...data,preferences:{...P.get(data),order:[id]}}));
  }
  assert.equal(M.setBanks([bank(id1),bank(id1),bank('cash'),bank('__proto__')]).length,1);
  assert.throws(()=>readWallet({...data,preferences:{...P.get(data),order:[id1,id1]}}));
});

test('La demo non genera contropartite, quote, doppioni né modifiche alle categorie',()=>{
  const {Manual:M,Categories:C,Transfers:T,CardDuplicates:D,Splits:S,projectedAccounts}=model();
  const data=M.save(M.fresh(),{wallet:'cash',kind:'in',title:'Contanti',cents:100,date:'2025-03-12'});
  const real=bank(id1,'account',[tx('a',-100),tx('b',-100),tx('c',-30)]);
  const original=JSON.stringify(real), banks=M.setBanks([real],true);
  const accounts=projectedAccounts(data,banks), [sample,cash]=accounts;
  assert.equal(sample.demo,true);
  assert.equal(cash.demo,undefined);
  assert.equal(JSON.stringify(real),original);
  assert.equal(D.groups(data,accounts).length,0);
  assert.equal(T.candidates(data,accounts,'cash',cash.transactions[0]).length,0);
  assert.equal(T.canCreate(data,accounts,id1,sample.transactions[0],'cash'),false);
  assert.equal(S.candidates(data,accounts,'cash',cash.transactions[0],30).length,0);
  assert.equal(S.canSet(data,accounts,id1,sample.transactions[0]),false);
  assert.throws(()=>C.assign(data,id1,sample.transactions[0],'other','',false));
  assert.equal(C.assign(data,'cash',cash.transactions[0],'other','',false).categories.items['m:1'].id,'other');
  const normal=projectedAccounts(data,M.setBanks([real]));
  assert.equal(T.candidates(data,normal,'cash',cash.transactions[0]).length,2);
  assert.equal(D.groups(data,[real]).length,1);
});

test('Il primo disegno e la demo non inviano scritture, decisioni automatiche o notifiche sul bridge',()=>{
  const sent=[], details=[], elements={};
  let demo=false, ready=0;
  const node=()=>({dataset:{},hidden:true,replaceChildren(){},setAttribute(){},querySelector(){return null;}});
  for(const id of ['bankIssue','walletIssue','backdrop','sheetBody','manageWallets','catalog','settings','budgets',
    'budgetAlert','mobileBanner','caption','total','syncText','sync','eye','ledgerEye'])elements[id]=node();
  const context={window:{},$:id=>elements[id],L:s=>s,Mobile:{demo:()=>demo,mode:()=>'phone',onReady(){ready++}},
    money(){},icon:node,fitAmounts(){},when:Date.parse,state:a=>a.status,renewal:()=>'',problematic:()=>false,
    sameDay:()=>false,appLocale:'it',
    directBanking:()=>true,usingPc:()=>false,ledger(){},updateWifi(){},closeSheet(){},todayISO:()=>'2026-12-17',
    filter:'',privateMode:false,labels:{},accounts:[],txName:t=>t.title,direction:()=>'',day:x=>x,dateLabels:{},
    detail:node,pair:node,el:(tag,cls,text)=>({tag,cls,text}),openSheet:(...items)=>details.push(items),
    post:s=>sent.push(s)};
  const run=[core,block('let bankAccounts=[]','function toast('),block('function summary()','const normalized ='),
    block('function updateBudgetAlert()',"$('budgets').onclick="),
    block('window.renderMoney=snapshot=>','/* catalog.js */'),
    block('function showTransaction(','function editCategory('),
    "walletData={...Manual.fresh(),budgets:{'2026-12':{all:100}}};walletPort={postMessage:post};",
    "({render:window.renderMoney,open:()=>showTransaction(accounts[0],accounts[0].transactions[0],null)})"].join('\n');
  const {render,open}=runInNewContext(run,context);
  render({accounts:[]});
  assert.equal(elements.syncText.textContent,'Collega banca');
  assert.equal(elements.mobileBanner.hidden,true);
  // Un budget reale può essere valutato. In demo la stessa funzione non deve mai inviare nulla.
  assert.ok(sent.every(m=>m.startsWith('budget:')));
  sent.length=0;
  demo=true;
  const rows=['02','16'].map(d=>({...tx(d,-1250),date:'2026-12-'+d,title:'Addebito'}));
  render({accounts:[bank('tr','account',rows),{...bank('tasca','card',[{...tx('z',-200),duplicateKey:'a'.repeat(64)}]),updatedAt:'2026-12-03'}]});
  assert.equal(elements.mobileBanner.hidden,false);
  assert.match(elements.mobileBanner.textContent,/sola lettura/);
  assert.equal(ready,2);
  open();
  assert.match(details[0].at(-1).text,/Modifiche e collegamenti/);
  assert.deepEqual(sent,[]);
  demo=false;
  render({accounts:[]});
  assert.equal(elements.mobileBanner.hidden,true);
});

test('Portafogli mostra solo le banche ricevute e consente di aggiungerne una anche con elenco vuoto',()=>{
  let linked=0,demo=false;
  const el=(tag,cls='',text)=>({tag,cls,text,dataset:{},children:[],
    append(...items){this.children.push(...items);},prepend(...items){this.children.unshift(...items);},
    replaceChildren(...items){this.children=items;},setAttribute(){},
    querySelector(selector){
      const predicate=selector[0]==='#'?a=>a.id===selector.slice(1):a=>a.cls?.split(' ').includes(selector.slice(1));
      for(const child of this.children){
        if(predicate(child))return child;
        const found=child.querySelector?.(selector);
        if(found)return found;
      }
    }});
  const panel=el('section'), accounts=[], walletData={opening:{cash:0},entries:[],nextId:1};
  const get=id=>id==='walletPanel'?panel:id==='walletIssue'?{hidden:true}:panel.querySelector('#'+id);
  const button=(cls,onclick,...items)=>{const b=el('button',cls);b.onclick=onclick;b.append(...items);return b;};
  const {Manual:M,projectedAccounts,updateWallets}=model({walletData,walletPort:{},pendingWallet:null,
    accounts,privateMode:false,el,button,svgNode:el,badge:el,icon:name=>el(name),$:get,window:{},money(){},
    document:{querySelector:()=>({})},Mobile:{demo:()=>demo},state:a=>a.status,showSync(){linked++;}});
  function render(list){
    accounts.splice(0,accounts.length,...projectedAccounts(walletData,M.setBanks(list,demo)));
    updateWallets();
  }
  render([]);
  assert.equal(get('accounts').children.length,0);
  assert.equal(get('wallets').children.length,1);
  assert.equal(get('wallets').children[0].dataset.id,'cash');
  get('walletConnect').onclick();
  assert.equal(linked,1);
  render([bank(id1),bank(id2,'card')]);
  assert.deepEqual(get('accounts').children.map(x=>x.dataset.id),[id1,id2]);
  assert.ok(get('accounts').querySelector('.walletEdit'));
  assert.equal(get('walletInvest'),undefined);
  demo=true;
  render([bank(id1),bank(id2,'card')]);
  assert.equal(get('accounts').querySelector('.walletEdit'),undefined);
  assert.ok(get('wallets').querySelector('.walletEdit'));
});
