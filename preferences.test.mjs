import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source='const L=text=>text;\n'+['manual','preferences'].map(name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8')).join('\n')+'\n;Manual.setBanks(["bcc","tasca","tr"].map(id=>({id})));Preferences';
const {Manual:M,Preferences:P}=runInNewContext(source+'\n;({Manual,Preferences})');
const copy=value=>JSON.parse(JSON.stringify(value));
const initial={theme:'system',accent:'green',density:'normal',privateStart:false,wallet:'satispay',
  order:['bcc','tasca','tr'],sections:['accounts','wallets','shortcuts','ledger'],hidden:[]};

test('Avvio senza portafoglio e migrazione: valori predefiniti e copie indipendenti',()=>{
  P.validate(undefined);
  for (const data of [undefined,null,{}, {preferences:initial}]) {
    const prefs=P.get(data);
    assert.deepEqual(copy(prefs),initial);
    prefs.order.reverse();
    prefs.sections.pop();
    prefs.hidden.push('ledger');
    assert.deepEqual(copy(P.get(data)),initial);
  }
});

test('Backup: ordine dei conti, nessun duplicato, campi e valori ammessi',()=>{
  for(const theme of ['system','light','dark']) for(const accent of ['green','blue','plum','orange']) {
    const preferences={...initial,theme,accent,density:'compact',wallet:'cash',privateStart:true,
      order:['tr','bcc','tasca'],sections:[...initial.sections].reverse(),hidden:[...initial.sections]};
    P.validate(copy(preferences));
    assert.deepEqual(copy(P.get({preferences})),preferences);
  }
  for(const invalid of [null,{},[],false])assert.throws(()=>P.validate(invalid));
  for(const patch of [{theme:'auto'},{accent:'red'},{density:'small'},{privateStart:'true'},{wallet:'tr'},
    {order:['bcc','invalid']},{order:['bcc','bcc','tr']},{order:'bcc,tasca,tr'},
    {sections:['accounts','wallets','ledger','ledger']},{sections:[]},{hidden:null},
    {hidden:['accounts','accounts']},{hidden:['security']},{hidden:new Array(1)},{extra:1}])
    assert.throws(()=>P.validate({...initial,...patch}));
});

// DOM minimo in memoria con gli stessi helper usati dal pannello.
function ui(data) {
  const el=(tag,className,textContent)=>({
    tag,className,textContent,children:[],style:{},dataset:{},attributes:{},
    get firstElementChild(){return this.children[0]},
    append(...nodes){this.children.push(...nodes)},
    replaceChildren(...nodes){this.children=nodes},
    setAttribute(k,v){this.attributes[k]=v}
  });
  const button=(cls,onclick,text)=>Object.assign(el('button',cls,text),{onclick});
  const security=el('section'), saved=[], issue={hidden:true};
  let panel;
  const context={el,button,svgNode:el,icon:name=>el('svg',name),
    walletData:data,walletPort:{},pendingWallet:null,privateMode:true,
    window:{securitySettings:()=>security},$:id=>id==='walletIssue'?issue:null,
    openSheet(title,form){panel=form}, persist(next){saved.push(next)}};
  runInNewContext(source,context).show();
  function byId(id,node=panel) {
    if (node.id===id) return node;
    for (const child of node.children || []) {
      const match=byId(id,child);
      if (match) return match;
    }
  }
  return {context,panel,byId,security,saved,issue,submit:()=>panel.onsubmit({preventDefault(){}})};
}

test('Salvataggio esplicito, ordine delle banche e sicurezza separata, nessun controllo sulla home fissa',()=>{
  const data={opening:{cash:500,satispay:120},entries:[{id:1}],preferences:copy(initial)};
  const before=copy(data);
  const {panel,byId,security,saved,submit}=ui(data);
  assert.equal(panel.id,'settingsPanel');
  assert.equal(panel.children.at(-1),security);
  assert.equal(byId('prefSave').type,'submit');
  assert.equal(byId('prefUp-bcc').disabled,true);
  assert.equal(byId('prefDown-tr').disabled,true);
  assert.equal(byId('prefSections'),undefined);
  assert.equal(byId('prefPrivate').attributes.role,'switch');
  assert.equal(byId('prefAccent').dataset.color,'green');
  assert.equal(byId('prefOrder').attributes.role,'list');
  for(const id of ['prefAppearance','prefWallets','prefPrivacy'])
    assert.equal(byId(id).attributes['aria-labelledby'],id+'Title');
  assert.equal(byId('prefShow-ledger'),undefined);
  byId('prefTheme').value='dark';
  byId('prefAccent').value='plum';
  byId('prefAccent').onchange();
  assert.equal(byId('prefAccent').dataset.color,'plum');
  byId('prefDensity').value='compact';
  byId('prefWallet').value='cash';
  byId('prefPrivate').checked=true;
  byId('prefDown-bcc').onclick();
  assert.equal(byId('prefUp-tasca').disabled,true);
  assert.deepEqual(data,before);
  assert.equal(saved.length,0);
  submit();
  assert.equal(saved.length,1);
  assert.deepEqual(copy(saved[0].preferences),{...initial,theme:'dark',accent:'plum',density:'compact',wallet:'cash',
    privateStart:true,order:['tasca','bcc','tr']});
  assert.equal(saved[0].opening,data.opening);
  assert.equal(saved[0].entries,data.entries);
  assert.deepEqual(data,before);
});

test('Le sezioni nascoste nel vecchio backup non nascondono pagine né modificano il menu',()=>{
  const data={...M.empty(),preferences:{...initial,theme:'light',privateStart:true,
    order:['tr','bcc','tasca'],sections:[...initial.sections].reverse(),hidden:[...initial.sections]}};
  const before=copy(data);
  const settings={}, context={window:{},walletData:data,privateMode:false,document:{documentElement:{dataset:{}}},
    $:id=>{assert.equal(id,'settings');return settings;}};
  const home=readFileSync(new URL('./android/home.js',import.meta.url),'utf8');
  runInNewContext(source+';\n'+home+'\nconfigureHome(true)',context);
  assert.equal(typeof settings.onclick,'function');
  assert.equal(context.privateMode,true);
  assert.equal(context.document.documentElement.dataset.theme,'light');
  assert.deepEqual(copy(data),before);
  const {byId,security,panel,submit,saved}=ui(data);
  assert.equal(byId('prefUp-tr').disabled,true);
  for (const id of initial.sections) assert.equal(byId('prefShow-'+id),undefined);
  byId('prefReset').onclick();
  assert.equal(saved.length,0);
  assert.equal(panel.children.at(-1),security);
  assert.equal(byId('prefTheme').value,'system');
  assert.equal(byId('prefAccent').dataset.color,'green');
  assert.match(byId('prefHint').textContent,/Salva/);
  assert.equal(byId('prefUp-bcc').disabled,true);
  submit();
  assert.deepEqual(copy(saved[0].preferences),initial);
  assert.deepEqual(copy(data),before);
  assert.equal(saved[0].opening,data.opening);
});

test('Scrittura in corso, archivio non disponibile o cambiato: nessuna sovrascrittura',()=>{
  for (const change of [u=>u.context.walletData={},u=>u.context.walletPort=null,
    u=>u.issue.hidden=false,u=>u.context.pendingWallet={}]) {
    const view=ui({});
    change(view);
    view.submit();
    assert.equal(view.saved.length,0);
    if (!view.context.pendingWallet) assert.ok(view.byId('entryError').textContent);
  }
  const empty=ui(undefined);
  empty.submit();
  assert.equal(empty.saved.length,0);
  assert.equal(empty.panel.children.at(-1),empty.security);
});

test('Il modulo elenca i portafogli attivi per nome e aggiorna la scelta dopo archiviazione',()=>{
  let data=M.rename(M.create(M.empty(),'Riserva'),'bcc','Principale');
  const initialView=ui(data);
  assert.equal(initialView.byId('prefRow-bcc').children[0].textContent,'Principale');
  assert.equal(initialView.byId('prefWallet').children.length,3);
  assert.throws(()=>P.validate({...initial,wallet:'invest'},data));
  data=M.setOpening(M.rename(data,'w1','Vacanze'),'invest',0);
  const view=ui(data);
  const options=view.byId('prefWallet').children;
  assert.equal(options.find(o=>o.value==='w1').textContent,'Vacanze');
  assert.ok(options.some(o=>o.value==='invest'));
  view.byId('prefWallet').value='w1';
  view.submit();
  const saved=view.saved[0];
  assert.equal(P.get(saved).wallet,'w1');
  assert.equal(M.canDelete(saved,'w1'),false);
  const archived=M.archive(saved,'w1');
  assert.equal(P.get(archived).wallet,'satispay');
  assert.throws(()=>P.validate(saved.preferences,archived));
  assert.equal(ui(archived).byId('prefWallet').children.some(o=>o.value==='w1'),false);
  assert.throws(()=>P.validate(saved.preferences,M.deleteWallet(archived,'w1')));
  const cash=M.archive(data,'satispay');
  assert.equal(P.get(cash).wallet,'cash');
  const reset=ui({...cash,preferences:{...initial,wallet:'invest'}});
  reset.byId('prefReset').onclick();
  assert.equal(reset.byId('prefWallet').value,'cash');
  reset.submit();
  assert.equal(P.get(reset.saved[0]).wallet,'cash');
});

test('Il blocco cambia solo su risposta di Android, anche dopo annullamento e ripristino delle preferenze',()=>{
  const {byId,context,panel,saved}=ui(M.empty());
  const sent=[], settings={}, queued=[];
  context.walletPort={postMessage:s=>sent.push(s)};
  context.$=id=>id==='settings'?settings:byId(id);
  context.queueMicrotask=fn=>queued.push(fn);
  runInNewContext(readFileSync(new URL('./android/home.js',import.meta.url),'utf8'),context);
  const security=context.window.securitySettings();
  panel.append(security);
  security.isConnected=true;
  queued.shift()();
  const toggle=byId('lockToggle'), badge=byId('lockBadge');
  assert.deepEqual(sent,['lock:status']);
  assert.equal(toggle.type,'button');
  assert.equal(badge.dataset.state,'checking');
  context.window.lockState('off');
  toggle.onclick();
  toggle.onclick();
  assert.equal(toggle.disabled,true);
  assert.deepEqual(sent,['lock:status','lock:enable']);
  context.window.lockState('cancelled');
  assert.match(byId('lockLabel').textContent,/annullata/);
  assert.equal(toggle.disabled,false);
  assert.equal(badge.dataset.state,'off');
  toggle.onclick();
  context.window.lockState('on');
  byId('prefReset').onclick();
  assert.equal(badge.dataset.state,'on');
  assert.equal(toggle.textContent,'Disattiva blocco');
  assert.equal(saved.length,0);
  toggle.onclick();
  assert.equal(sent.at(-1),'lock:disable');
  context.window.lockState('unavailable');
  assert.equal(toggle.disabled,true);
  assert.equal(badge.dataset.state,'unavailable');
});
