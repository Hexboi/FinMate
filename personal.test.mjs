import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('./android/personal.js',import.meta.url),'utf8')+'\n;Mobile';
const accounts=['bcc','tasca','tr'].map(id=>({id,status:'ok',verified:true}));
const fresh={mode:'phone',configured:false,first:true,accounts:[],redirect:'https://test.invalid/auth_redirect'};
const ready={mode:'phone',configured:true,auto:true,accounts,linkState:'verified'};
const one={id:'bank0123456789abcdef',name:'Spese casa',bank:'Cassa Locale',kind:'CACC',status:'ok'};

// Controlli sintetici, bridge Android in memoria, nessuna richiesta di rete.
function ui(initial=fresh,clock={}){
  let panel, opens=0, closed=0;
  const window={},sent=[], backdrop={hidden:true};
  const el=(tag,className,textContent='')=>({
    tag,className,textContent,children:[],dataset:{},isConnected:true,attributes:{},hidden:false,disabled:false,
    append(...items){this.children.push(...items)},
    replaceChildren(...items){this.children=items},
    classList:{add(){}},setAttribute(k,v){this.attributes[k]=v},removeAttribute(k){delete this.attributes[k]},
    querySelectorAll(tag){return all(this).filter(n=>n.tag===tag)},focus(){}
  });
  const all=node=>[node,...(node.children||[]).flatMap(all)];
  const $=id=>id==='backdrop'?backdrop:panel && all(panel).find(n=>n.id===id);
  const button=(cls,onclick,text)=>Object.assign(el('button',cls,text),{onclick});
  const walletPort={postMessage:s=>{assert.ok(s.startsWith('mobile:'));sent.push(JSON.parse(s.slice(7)))}};
  const context={window,$,el,button,walletPort,badge:()=>el('span'),queueMicrotask,L:x=>x,
    labels:{bcc:'BCC',tasca:'TASCA',tr:'Trade Republic'},state:a=>a.status,renewal:()=>'',
    statusText:{unlinked:'Da collegare',ok:'Sincronizzato'},stamp:x=>x,when:Date.parse,
    walletData:undefined,bankLoaded:false,pendingWallet:null,
    showSync:()=>{opens++;backdrop.hidden=false;panel=Mobile.panel();},
    closeSheet:()=>{closed++;backdrop.hidden=true;panel=undefined;},...clock};
  const Mobile=runInNewContext(source,context);
  window.mobileState(initial);
  if(!clock.defer)panel=Mobile.panel();
  const get=id=>$('mobile'+id);
  return {bank:window.bankReadButton,get,send:window.mobileState,read:window.mobileReading,sent,mode:Mobile.mode,demo:Mobile.demo,
    get panel(){return panel;},context,ready:Mobile.onReady,opened:()=>opens,closed:()=>closed,
    reading:Mobile.reading,close:context.closeSheet,reopen:context.showSync,window};
}

test('Primo avvio solo dopo entrambi gli archivi, una volta, con uscita manuale',()=>{
  const u=ui(fresh,{defer:true});
  assert.equal(u.opened(),0);
  u.context.walletData={};u.ready();
  assert.equal(u.opened(),0);
  u.context.bankLoaded=true;u.ready();u.ready();
  assert.equal(u.opened(),1);
  assert.ok(u.get('Start') && u.get('Demo'));
  assert.doesNotMatch(JSON.stringify(u.panel),/TASCA|Trade Republic|Fonte · PC|BCC/);
  u.get('Skip').onclick();
  assert.deepEqual(u.sent,[{action:'skip'}]);
  assert.equal(u.closed(),1);
  u.send(fresh);u.ready();
  assert.equal(u.opened(),1);
  const returning=ui({...fresh,first:false},{defer:true});
  returning.context.walletData={};returning.context.bankLoaded=true;returning.ready();
  assert.equal(returning.opened(),0);
});

test('Guida, copia pubblica, indirizzo sicuro, portale personale e ID validato',()=>{
  const u=ui();
  u.get('Start').onclick();
  assert.equal(u.get('Redirect').textContent,fresh.redirect);
  for(const [id,action] of [['Portal','portal'],['Certificate','certificate'],['CopyRedirect','redirect']]){
    const b=u.get(id);
    b.onclick();b.onclick();
    assert.deepEqual(u.sent.at(-1),{action});
    u.send(fresh);
  }
  assert.equal(u.sent.length,3);
  u.send({...fresh,redirect:fresh.redirect+'?code=NON_VISIBILE'});
  assert.equal(u.get('CopyRedirect').disabled,true);
  assert.doesNotMatch(JSON.stringify(u.panel),/NON_VISIBILE/);
  u.get('Continue').onclick();
  u.get('AppId').value='invalido';
  u.get('Save').onclick();
  assert.ok(u.get('Error').textContent);
  assert.equal(u.sent.length,3);
  const appId='fedcba98-0000-4000-8000-0123456789ab';
  u.get('AppId').value=' '+appId.toUpperCase()+' ';
  u.get('Save').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'configure',appId});
  u.send({...ready,accounts:[]});
  assert.equal(u.get('AppId'),undefined);
  assert.ok(u.get('LoadBanks'));
  assert.doesNotMatch(JSON.stringify(u.panel),/fedcba98|PC/);
});

test('Documenti locali senza dati bancari o indirizzi forniti dalla vista',()=>{
  const u=ui();
  u.get('Start').onclick();
  for(const [id,action] of [['Privacy','privacy'],['Terms','terms']]){
    u.get(id).onclick();
    assert.deepEqual(u.sent.at(-1),{action});
    u.send(fresh);
  }
});

test('Catalogo italiano, ricerca senza accenti e nessun caricamento automatico',()=>{
  const state={...ready,accounts:[]}, u=ui(state);
  assert.deepEqual(u.sent,[]);
  u.get('LoadBanks').onclick();
  assert.deepEqual(u.sent,[{action:'banks'}]);
  u.send({...state,banks:['Credito del Nord','Banca Città']});
  const q=u.get('Search');
  q.value='nessuna';q.oninput();
  assert.equal(u.get('Bank-0'),undefined);
  q.value='citta ban';q.oninput();
  assert.equal(u.get('Bank-0').textContent,'Banca Città');
  u.get('Bank-0').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'auth',bank:'Banca Città'});
  u.send({...state,pending:true});
  assert.ok(u.get('Links'));
  u.get('Return').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'return'});
  u.send({...state,pending:true});
  u.get('Cancel').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'cancel'});
});

test('Ritorno in app, selezione multipla esplicita, anche per rinnovi, solo indici al bridge',()=>{
  const candidates=[{index:5,name:'Carta',bank:'Banca A',kind:'CARD',existing:true,uid:'NON_VISIBILE'},
                    {index:8,name:'Conto',bank:'Banca A',kind:'CACC'}];
  const state={...ready,accounts:[],candidates}, u=ui(state,{defer:true});
  u.context.walletData={};u.context.bankLoaded=true;u.ready();
  assert.equal(u.opened(),1);
  assert.doesNotMatch(JSON.stringify(u.panel),/NON_VISIBILE/);
  assert.equal(u.get('Select').disabled,true);
  u.get('Select').onclick();
  assert.deepEqual(u.sent,[]);
  for(const i of [8,5]){
    const item=u.get('Choice-'+i);
    item.checked=true;item.onchange();
  }
  u.send(state);
  assert.equal(u.get('Choice-5').checked,true);
  u.get('Select').onclick();
  assert.deepEqual(u.sent,[{action:'select',indices:[5,8]}]);
  u.send({...ready,accounts:[one]});
  assert.equal(u.get('Accounts').children.length,1);
  assert.equal(u.get('Name-'+one.id).textContent,one.name);
  assert.equal(u.get('Choice-5'),undefined);
  u.get('Add').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'banks'});
  u.send({...state,candidates:[]});
  assert.equal(u.get('Select'),undefined);
  assert.ok(u.get('Cancel'));
});

test('Demo locale senza portali o ritorni reali, uscita su conferma',()=>{
  const u=ui();
  u.get('Demo').onclick();
  assert.deepEqual(u.sent,[{action:'demo'}]);
  const demo={...ready,accounts:[],demo:true,banks:['Demo A']};
  u.send(demo);
  assert.equal(u.demo(),true);
  assert.equal(u.get('Portal'),undefined);
  assert.equal(u.get('Links'),undefined);
  u.send({...demo,accounts:[one]});
  assert.equal(u.get('Consents'),undefined);
  u.get('Exit').onclick();
  assert.equal(u.sent.length,1);
  u.get('ConfirmExit').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'exitDemo'});
  u.send({...fresh,first:false});
  assert.equal(u.demo(),false);
  assert.ok(u.get('Start'));
});

test('Pausa locale separata dalla revoca, rinnovo e riattivazione aggiornamenti',()=>{
  const state={...ready,accounts:[one]},u=ui(state);
  u.get('Disconnect-'+one.id).onclick();
  assert.equal(u.sent.length,0);
  u.get('ConfirmDisconnect-'+one.id).onclick();
  assert.deepEqual(u.sent,[{action:'disconnect',id:one.id}]);
  const suspended={...state,accounts:[{...one,status:'unlinked'}]};
  u.send(suspended);
  assert.equal(u.get('Read-'+one.id),undefined);
  assert.equal(u.get('Disconnect-'+one.id),undefined);
  u.get('Consents').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'portalConsents'});
  u.send(suspended);
  u.get('Auth-'+one.id).onclick();
  assert.deepEqual(u.sent.at(-1),{action:'auth',id:one.id});
  u.send(state);u.get('Schedule').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'schedule',enabled:false});
  u.send({...state,auto:false});u.get('Schedule').onclick();
  assert.deepEqual(u.sent.at(-1),{action:'schedule',enabled:true});
});

test('Tre schede per telefono con date, azioni per conto e nessun riepilogo duplicato',()=>{
  const updatedAt='2026-03-15T12:00:00Z', nextAt='2026-03-16T08:00:00Z', validUntil='2026-05-01T10:00:00Z';
  const phone={...ready,mode:'phone',auto:true,accounts:accounts.map(a=>({...a,updatedAt,nextAt,validUntil,
    lastBackgroundAt:updatedAt,lastAutomaticAt:updatedAt}))};
  const {panel,get,send,sent}=ui(phone,{Date:{now:()=>Date.parse(updatedAt),parse:Date.parse}});
  for(const name of ['Setup','Mode','Progress','Activate','Refresh','Pc','Cadence','Confirm'])
    assert.equal(get(name),undefined);
  assert.equal(get('Status').textContent,'');
  assert.equal(get('Schedule').hidden,false);
  assert.doesNotMatch(JSON.stringify(panel),/Fonte ·|Android autonomo|in background|tentativo automatico/);
  const rows=get('Accounts').children;
  assert.equal(rows.length,3);
  rows.forEach((row,i)=>{
    const id=accounts[i].id;
    assert.equal(row.dataset.id,id);
    assert.equal(row.attributes['aria-labelledby'],'mobileName-'+id);
    assert.equal(get('Last-'+id).children[1].textContent,updatedAt);
    assert.equal(get('Next-'+id).children[1].textContent,nextAt);
    assert.equal(get('Expiry-'+id).children[1].textContent,validUntil);
    const actions=row.children.at(-1);
    assert.equal(actions.className,'mobileActions');
    assert.deepEqual(actions.children,[get('Read-'+id),get('Auth-'+id),get('Disconnect-'+id)]);
    assert.equal(get('Read-'+id).attributes['aria-label'],'Aggiorna '+get('Name-'+id).textContent);
  });
  assert.deepEqual(sent,[]);
  send({...phone,pending:'tasca',message:'Conferma nel browser',linkState:'none'});
  assert.equal(get('Status').textContent,'Conferma nel browser');
  assert.equal(get('Pending').hidden,false);
  assert.equal(get('Links').hidden,false);
  assert.equal(get('Read-tasca'),undefined);
  get('Return').onclick();
  assert.deepEqual(sent,[{action:'return'}]);
});

test('Ogni conto ha il proprio orario e il pulsante si riattiva senza richieste',()=>{
  let now=Date.parse('2026-03-15T12:00:00Z'), wake;
  const manualAt='2026-03-15T12:15:00Z';
  const clock={Date:class extends Date {static now(){return now}},
    setTimeout:fn=>{wake=fn;return 1},clearTimeout:()=>{wake=null}};
  const {get,sent,panel}=ui({...ready,mode:'phone',auto:true,
    accounts:accounts.map(a=>({...a,manualAt}))},clock);
  assert.ok(JSON.stringify(panel).includes(manualAt));
  assert.equal(get('Read-bcc').disabled,true);
  assert.equal(get('Refresh'),undefined);
  get('Read-bcc').onclick();
  now=Date.parse(manualAt);
  wake();
  assert.deepEqual(sent,[]);
  assert.equal(get('Read-bcc').disabled,false);
  assert.equal(get('Read-tasca').attributes['aria-label'],'Aggiorna TASCA');
  get('Read-tasca').onclick();
  get('Read-tasca').onclick();
  assert.deepEqual(sent,[{action:'refresh',id:'tasca'}]);
});

test('Riprova riguarda solo il conto scelto e non espone le risposte bancarie',()=>{
  const paused={id:'bcc',status:'limited',reason:'rate',retryAt:'2099-03-15T14:00:00Z'};
  const issue={id:'tasca',status:'error',reason:'network',message:'RISPOSTA_PRIVATA'};
  const phone={...ready,mode:'phone',auto:true,accounts:[paused,issue,accounts[2]]};
  const {panel,get,sent,send}=ui(phone);
  assert.match(JSON.stringify(panel),/Limite di richieste/);
  assert.match(JSON.stringify(panel),/Connessione interrotta/);
  assert.doesNotMatch(JSON.stringify(panel),/RISPOSTA_PRIVATA/);
  assert.equal(get('Read-bcc').disabled,true);
  assert.equal(get('Read-tr').disabled,false);
  get('Read-bcc').onclick();
  assert.deepEqual(sent,[]);
  assert.equal(get('Read-tasca').attributes['aria-label'],'Riprova TASCA');
  get('Read-tasca').onclick();
  send(phone);
  assert.equal(get('Auth-bcc').disabled,false);
  get('Auth-bcc').onclick();
  assert.deepEqual(sent,[{action:'refresh',id:'tasca'},{action:'auth',id:'bcc'}]);
});

test('Scadenza prima del prossimo tentativo, rinnovo e riattivazione facoltativa',()=>{
  const bcc={id:'bcc',status:'ok',validUntil:'2026-03-16T13:10:00Z',nextAt:'2026-03-17T07:00:00Z'};
  const phone={...ready,mode:'phone',auto:true,accounts:[bcc,...accounts.slice(1)]};
  const {get,sent,send}=ui(phone);
  assert.equal(get('Next-bcc').children[1].textContent,'Dopo il rinnovo');
  assert.equal(get('Expiry-bcc').children[1].textContent,bcc.validUntil);
  send({...phone,accounts:[{...bcc,status:'expired'},...accounts.slice(1)]});
  assert.equal(get('Next-bcc'),undefined);
  assert.equal(get('Read-bcc'),undefined);
  assert.equal(get('Auth-bcc').attributes['aria-label'],'Rinnova BCC');
  send({...phone,auto:false});
  assert.equal(get('Next-bcc'),undefined);
  assert.equal(get('Schedule').hidden,false);
  assert.deepEqual(sent,[]);
});

test('Prima verifica TASCA distinta da un limite e sole fasi note per gli errori successivi',()=>{
  const past={id:'tasca',status:'waiting',verified:false,reason:'unknown'};
  const phone={...ready,mode:'phone'};
  const {panel,send,sent}=ui({...phone,accounts:[accounts[0],past,accounts[2]]});
  assert.match(JSON.stringify(panel),/Consenso ricevuto\. Prima lettura da verificare/);
  assert.doesNotMatch(JSON.stringify(panel),/Limite di richieste/);
  send({...phone,accounts:[{...past,id:'bcc'},accounts[1],accounts[2]]});
  assert.doesNotMatch(JSON.stringify(panel),/Prima lettura/);
  assert.match(JSON.stringify(panel),/Motivo non disponibile/);
  for(const [phase,label] of [['application','Verifica dell’applicazione'],['balance','Lettura del saldo'],
    ['transactions','Lettura dei movimenti'],['validation','Controllo dei dati'],['NON_MOSTRARE','']]){
    send({...phone,accounts:[accounts[0],{...past,status:'error',phase,reason:'service'},accounts[2]]});
    assert.ok(JSON.stringify(panel).includes((label?label+' · ':'')+'Servizio non disponibile'));
    assert.doesNotMatch(JSON.stringify(panel),/NON_MOSTRARE/);
  }
  assert.deepEqual(sent,[]);
});

test('TASCA dopo il rinnovo, nuovo tentativo solo su tocco autorizzato nel pannello o nel portafoglio',()=>{
  const card={id:'tasca',status:'waiting',verified:false,reason:'data',phase:'validation',
    detail:'history',retryValidation:true,retryAt:'2099-12-28T18:32:35Z',
    manualAt:'2099-12-28T18:35:00Z',nextAt:'2099-12-29T07:00:00Z'};
  const phone=a=>({...ready,mode:'phone',auto:true,accounts:[accounts[0],a,accounts[2]]});
  const u=ui(phone(card));
  assert.match(u.reading('tasca').text,/Consenso rinnovato.*Prima lettura in attesa/);
  assert.equal(u.get('Wait-tasca'),undefined);
  assert.equal(u.get('Next-tasca').children[1].textContent,card.nextAt);
  const button=u.get('Read-tasca');
  assert.equal(button.textContent,'Riprova ora');
  assert.equal(button.disabled,false);
  assert.equal(button.attributes['aria-describedby'],'mobileInfo-tasca');
  assert.equal(u.bank('tasca').textContent,'Riprova ora');
  assert.equal(u.bank('tasca').disabled,false);
  assert.deepEqual(u.sent,[]);
  button.onclick();button.onclick();u.bank('tasca').onclick();
  assert.deepEqual(u.sent,[{action:'refresh',id:'tasca'}]);
  u.send(phone({...card,status:'error',retryValidation:false}));
  assert.equal(u.reading('tasca').text,'Letture non coerenti · Storico invariato');
  assert.equal(u.get('Read-tasca').disabled,true);
  assert.equal(u.bank('tasca').disabled,true);
  assert.ok(u.get('Wait-tasca'));
  button.onclick();
  assert.equal(u.sent.length,1);
  u.send(phone({...card,status:'error'}));
  u.close();
  u.bank('tasca').onclick();
  assert.deepEqual(u.sent,[{action:'refresh',id:'tasca'},{action:'refresh',id:'tasca'}]);
});

test('Scorciatoia TASCA solo con consenso, autorizzazione univoca e due soglie ancora future',()=>{
  const at='2026-03-16T08:00:00Z';
  let now=Date.parse(at);
  const clock={Date:class extends Date {static now(){return now}}};
  const card={id:'tasca',status:'waiting',verified:false,phase:'validation',reason:'data',
    retryValidation:true,validUntil:'2026-05-01T10:00:00Z',manualAt:'2026-03-16T12:00:00Z',
    retryAt:'2026-03-16T11:00:00Z'};
  const phone={...ready,mode:'phone',accounts:[accounts[0],card,accounts[2]]};
  const u=ui(phone,clock), key=u.window.retryValidationNow;
  const changed=patch=>({...phone,accounts:[accounts[0],{...card,...patch},accounts[2]]});
  for(const patch of [{pending:true},{busy:true},{accounts:[]},
    {accounts:[{...card,id:'bcc'}]},{accounts:[card,card]},{accounts:[accounts[1],card]},
    {accounts:[{...accounts[0],retryValidation:true},card]}]){
    u.send({...phone,...patch});
    assert.equal(key(),false);
  }
  for(const patch of [{retryValidation:false},{retryValidation:'true'},{status:'expired'},{status:'ok'},
    {phase:'application'},{reason:'rate'},{status:'limited'},{reason:'network'}]){
    u.send(changed(patch));
    assert.equal(key(),false);
  }
  for(const field of ['validUntil','manualAt','retryAt']){
    for(const value of [undefined,'non valida',at,'2026-03-16T07:59:59Z']){
      u.send(changed({[field]:value}));
      assert.equal(key(),false);
    }
  }
  assert.equal(ui(phone,{...clock,pendingWallet:{}}).window.retryValidationNow(),false);
  assert.equal(ui(phone,{...clock,walletPort:null}).window.retryValidationNow(),false);
  u.send(phone);
  assert.deepEqual(u.sent,[]);
  assert.equal(key(),true);
  assert.equal(key(),false);
  u.get('Read-tasca').onclick();
  assert.deepEqual(u.sent,[{action:'refresh',id:'tasca'}]);
  u.send(changed({status:'error'}));
  now=Date.parse(card.retryAt);
  assert.equal(key(),false);
  assert.equal(u.sent.length,1);
});

test('TASCA, lo stato dopo il successo è uguale agli altri conti anche con dati conservati',()=>{
  const phone={...ready,mode:'phone',accounts:accounts.map(a=>({...a,cardReview:true,retainedDescriptions:true}))};
  const u=ui(phone), expected='Sincronizzato';
  assert.equal(u.reading('tasca').text,expected);
  assert.equal(u.get('Info-tasca').children[1].textContent,expected);
  assert.equal(u.reading('bcc').text,'Sincronizzato');
  assert.equal(u.reading('tr').text,'Sincronizzato');
  u.send({...phone,accounts:phone.accounts.map(a=>({...a,status:'error',phase:'validation',reason:'data'}))});
  assert.doesNotMatch(u.reading('tasca').text,/Sincronizzato/);
  assert.deepEqual(u.sent,[]);
});

test('Un limite della banca o un altro conto mantengono le proprie pause',()=>{
  const issue={status:'error',reason:'data',phase:'validation',retryValidation:true,
    manualAt:'2099-12-28T18:35:00Z',retryAt:'2099-12-28T18:32:35Z'};
  const phone={...ready,mode:'phone',accounts:accounts.map(a=>({...a,...issue}))};
  const u=ui(phone);
  for(const id of ['bcc','tr']){
    assert.equal(u.get('Read-'+id).disabled,true);
    u.bank(id).onclick();
  }
  for(const patch of [{retryValidation:undefined},{retryValidation:'true'},
    {status:'limited',reason:'rate',phase:'balance'},{reason:'network'},{phase:'application'}]){
    u.send({...phone,accounts:[accounts[0],{...issue,id:'tasca',...patch},accounts[2]]});
    assert.equal(u.bank('tasca').disabled,true);
    assert.equal(u.get('Read-tasca').disabled,true);
    u.bank('tasca').onclick();
  }
  u.send({...phone,pending:true});
  assert.equal(u.get('Read-tasca'),undefined);
  u.send({...phone,accounts:[]});
  assert.equal(u.get('Refresh'),undefined);
  assert.equal(u.bank('tasca'),null);
  assert.deepEqual(u.sent,[]);
});

test('Il limite scade al secondo corretto e la soglia manuale più tarda resta valida senza chiamate',()=>{
  let now=Date.parse('2026-03-16T08:00:00Z'), wake;
  const clock={Date:class extends Date {static now(){return now}},
    setTimeout:fn=>{wake=fn;return 1},clearTimeout:()=>{wake=null}};
  const item={id:'tasca',status:'limited',phase:'balance',reason:'rate',
    manualAt:'2026-03-16T08:01:00Z',retryAt:'2026-03-16T08:02:21.500Z'};
  const model=a=>({...ready,mode:'phone',accounts:[accounts[0],a,accounts[2]]});
  const {get,panel,send,sent}=ui(model(item),clock);
  assert.equal(get('Wait-tasca').children[0].textContent,'Riprova dal');
  assert.equal(get('Wait-tasca').children[1].textContent,'2026-03-16T08:03:00.000Z');
  assert.match(get('Read-tasca').attributes['aria-describedby'],/mobileWait-tasca/);
  assert.match(JSON.stringify(panel),/Lettura del saldo · Limite di richieste/);
  const later={...item,manualAt:'2026-03-16T08:04:00Z'};
  send(model(later));
  now=Date.parse(item.retryAt);
  wake();
  assert.doesNotMatch(JSON.stringify(panel),/Limite di richieste|non abbrevia la pausa/);
  assert.equal(get('Wait-tasca').children[1].textContent,later.manualAt);
  assert.equal(get('Read-tasca').disabled,true);
  now=Date.parse(later.manualAt);
  wake();
  assert.equal(get('Read-tasca').disabled,false);
  assert.equal(get('Refresh'),undefined);
  assert.equal(get('Wait-tasca'),undefined);
  assert.match(JSON.stringify(panel),/Puoi riprovare ora/);
  assert.deepEqual(sent,[]);
});

test('Portafogli, aggiornamento per singola banca, scadenze e doppio tocco',()=>{
  let now=Date.parse('2026-01-02T10:00:00Z'),wake,run;
  class Clock extends Date {static now(){return now;}}
  const state={...ready,mode:'phone',accounts:[accounts[0],{...accounts[1],status:'limited',
    retryAt:new Date(now+10000).toISOString(),manualAt:new Date(now+20000).toISOString()},accounts[2]]};
  const u=ui(state,{Date:Clock,setTimeout:(fn,delay)=>{wake=delay;run=fn;return 1},clearTimeout:()=>{}});
  assert.equal(u.bank('cash'),null);
  assert.equal(u.reading('cash'),null);
  u.close();
  const messages=[];
  u.window.onMobileMode=()=>messages.push(u.reading('tasca').text);
  const card=u.bank('tasca');
  assert.equal(card.disabled,true);
  assert.equal(card.textContent,'Riprova dal 2026-01-02T10:01:00.000Z');
  assert.equal(u.reading('tasca').code,'limited');
  assert.equal(u.reading('tasca').text,'Limite di richieste raggiunto');
  assert.equal(wake,10050);
  now+=12000;
  run();
  assert.equal(u.reading('tasca').code,'waiting');
  assert.equal(wake,8050);
  assert.equal(u.bank('tasca').disabled,true);
  card.onclick();
  assert.equal(u.sent.length,0);
  now+=9000;
  run();
  assert.deepEqual(messages,['Pausa della banca terminata','Puoi riprovare ora']);
  assert.deepEqual(u.sent,[]);
  const read=u.bank('tasca');
  assert.equal(read.disabled,false);
  read.onclick();read.onclick();u.bank('tr').onclick();
  assert.deepEqual(u.sent,[{action:'refresh',id:'tasca'}]);
  u.send(state);
  assert.equal(u.bank('bcc').disabled,false);
  u.reopen();
  u.get('Read-tr').onclick();
  assert.equal(u.bank('bcc').disabled,true);
  assert.equal(u.bank('tr').textContent,'Aggiornamento…');
  assert.equal(u.bank('bcc').textContent,'Aggiorna ora');
  assert.deepEqual(u.sent[1],{action:'refresh',id:'tr'});
});

test('La verifica dei dati riusa messaggi locali nel pannello e nei portafogli',()=>{
  const u=ui();
  assert.equal(u.reading('bcc'),null);
  const phone={...ready,mode:'phone'};
  for(const [detail,expected] of [
    ['balance','Saldo non verificato'],['transactions','Movimenti non verificati'],
    ['history','Letture non coerenti'],['identity','Conto non verificato'],
    ['ambiguous','Corrispondenza incerta'],['missing','Dati mancanti'],['format','Formato inatteso'],
    ['NON_MOSTRARE','Dati non verificati'],[undefined,'Dati non verificati']
  ]){
    const item={id:'bcc',status:'error',phase:'validation',reason:'data',detail,message:'NON_MOSTRARE'};
    u.send({...phone,accounts:[item,...accounts.slice(1)]});
    const label=u.reading('bcc').text;
    assert.equal(label,expected+' · Storico invariato');
    assert.equal(u.get('Info-bcc').children[1].textContent,label);
    assert.doesNotMatch(JSON.stringify(u.panel),/NON_MOSTRARE/);
  }
  u.send({...phone,accounts:[{id:'bcc',status:'expired',reason:'rate'},...accounts.slice(1)]});
  assert.equal(u.reading('bcc').code,'expired');
  assert.equal(u.bank('bcc').textContent,'Rinnova');
  assert.deepEqual(u.sent,[]);
});

test('Le descrizioni dei pagamenti identici restano assegnate alla copia originale',()=>{
  const u=ui();
  const phone={...ready,mode:'phone',accounts:accounts.map(a=>({...a,retainedDescriptions:true}))};
  u.send(phone);
  assert.equal(u.reading('tasca').text,'Sincronizzato');
  assert.equal(u.reading('bcc').text,'Sincronizzato');
  u.send({...phone,accounts});
  assert.equal(u.reading('tasca').text,'Sincronizzato');
  assert.deepEqual(u.sent,[]);
});


test('Una selezione arrivata a schermata chiusa riapre la guida, con carta e conto mascherati',()=>{
  const u=ui({...ready,pending:true},{appLocale:'en',defer:true});
  u.context.walletData={};u.context.bankLoaded=true;u.ready();
  assert.equal(u.opened(),1);
  u.close();
  u.send({...ready,candidates:[
    {index:0,bank:'A',kind:'account',name:'A · Conto ••1234'},
    {index:1,bank:'A',kind:'card',name:'A · Carta ••5678'}
  ]});
  assert.equal(u.opened(),2);
  assert.match(JSON.stringify(u.panel),/A · Account ••1234/);
  assert.match(JSON.stringify(u.panel),/A · Card ••5678/);
  u.close();
  u.send({...ready,candidates:[{index:0,bank:'A',name:'A · Conto ••1234',kind:'account'}]});
  assert.equal(u.opened(),2);
});
