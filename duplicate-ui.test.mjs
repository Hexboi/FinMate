import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source='const L=text=>text;\n'+['manual','categories','transfers','splits','investments','duplicates','duplicate-ui']
  .map(name=>readFileSync(new URL('./android/'+name+'.js',import.meta.url),'utf8')).join('\n');
const key='a'.repeat(64);
function setup(auto=false){
  const pair=['b','a'].map(localId=>({localId,title:'Palestra',date:'2026-03-15',dateKind:'operazione',
    cents:-4000,currency:'EUR',duplicateKey:key,duplicateAuto:auto}));
  const card={id:'tasca',transactions:pair},issue={hidden:true};
  const el=(tag,className,textContent)=>({tag,className,textContent,children:[],
    append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
    setAttribute(k,v){this[k]=v}});
  const all=n=>[n,...(n?.children || []).flatMap(all)];
  const saved=[];
  const ui={el,bankAccounts:[card],walletPort:{},pendingWallet:null,privateMode:false,filter:'',
    pair:(text)=>Object.assign(el('div','pair',text),{lastElementChild:el('strong')}),
    labels:{tasca:'Carta',cash:'Contanti',bcc:'BCC',satispay:'Satispay',invest:'Titoli'},dateLabels:{operazione:'Data operazione'},day:d=>d,txName:t=>t.title,
    categoryName:c=>c.name,badge:()=>el('span'),money:(node,t)=>node.textContent=String(t.cents),
    button:(cls,onclick,label)=>Object.assign(el('button',cls,label),{onclick}),
    openSheet(title,panel){ui.panel=panel},closeSheet(){ui.panel=null},toast(msg){ui.message=msg},
    $:id=>id.endsWith('Issue')?issue:all(ui.panel).find(n=>n?.id===id),
    persist(data){saved.push(data);ui.pendingWallet={}}};
  runInNewContext(source+`
    function beforeDuplicates(data,banks){return Investments.apply(data,banks.concat(Manual.accounts(data)))}
    walletData=Manual.empty();this.core=CardDuplicates;this.splits=Splits;this.manual=Manual;
    this.accounts=beforeDuplicates(walletData,bankAccounts);this.investments=Investments;
  `,ui);
  const projected=()=>ui.core.apply(ui.walletData,ui.bankAccounts)[0].transactions;
  const click=id=>ui.$(id).onclick();
  const action=()=>ui.duplicateActions(card,projected()[0])[0];
  return {ui,issue,card,saved,projected,click,action};
}

test('Dal dettaglio, accorpa una sola volta e conserva la riga con categoria manuale',()=>{
  const {ui,card,projected,action,saved,click}=setup();
  ui.walletData.categories={items:{'b:tasca:b':{id:'food',sub:''}},rules:{}};
  assert.equal(ui.duplicateLabel(projected()[0]),'Possibile doppione');
  assert.equal(ui.duplicateActions({id:'bcc'},card.transactions[0]).length,0);
  assert.equal(ui.duplicateLabel({}),'');
  action().onclick();
  assert.equal(saved.length,0);
  click('duplicateMerge');
  click('duplicateMerge');
  assert.equal(saved.length,1);
  assert.equal(saved[0].cardDuplicates[key],'merge');
  assert.equal(saved[0].categories,ui.walletData.categories);
  ui.walletData=saved[0];
  assert.equal(projected().length,1);
  assert.equal(projected()[0].localId,'b');
  assert.equal(ui.duplicateLabel(projected()[0]),'Accorpato');
  assert.equal(card.transactions.length,2);
});

test('Elenco, separazione di una coppia automatica e nuovo accorpamento dopo il salvataggio',()=>{
  const {ui,projected,saved,click}=setup(true);
  const open=()=>{ui.showCardDuplicates({type:'click'});ui.$('duplicateList').children[0].onclick()};
  assert.equal(projected().length,1);
  open();
  assert.equal(ui.$('duplicateMerge'),undefined);
  click('duplicateCancel');
  assert.equal(ui.$('duplicateList').children.length,1);
  assert.equal(saved.length,0);
  open();
  click('duplicateSeparate');
  assert.equal(saved[0].cardDuplicates[key],'separate');
  ui.walletData=JSON.parse(JSON.stringify(saved[0]));
  ui.pendingWallet=null;
  assert.equal(projected().length,2);
  assert.ok(projected().every(t=>ui.duplicateLabel(t)==='Separato'));
  open();
  click('duplicateMerge');
  assert.equal(saved[1].cardDuplicates[key],'merge');
});

test('Suddivisione e categoria in conflitto permettono soltanto di tenere separati i movimenti',()=>{
  const {ui,action,click,projected,saved,card}=setup(true);
  ui.walletData=ui.splits.set(ui.walletData,ui.bankAccounts,'tasca',card.transactions[1],
    [{id:'food',cents:1000},{id:'other',cents:3000}]);
  ui.walletData.categories={items:{'b:tasca:b':{id:'food',sub:''}},rules:{}};
  assert.equal(projected().length,2);
  action().onclick();
  assert.equal(ui.$('duplicateMerge'),undefined);
  click('duplicateSeparate');
  assert.equal(saved[0].cardDuplicates[key],'separate');
  assert.equal(saved[0].splits,ui.walletData.splits);
});

test('Nessuna conferma dopo un aggiornamento della coppia, del portafoglio o un errore',()=>{
  for(const change of [
    ({card})=>card.transactions.pop(),
    ({card})=>card.transactions.forEach(t=>t.cents--),
    ({ui})=>ui.walletData={...ui.walletData},
    ({issue})=>issue.hidden=false
  ]){
    const fixture=setup(),{ui,action,click,saved}=fixture;
    action().onclick();
    change(fixture);
    click('duplicateMerge');
    assert.equal(saved.length,0);
    assert.ok(ui.$('entryError').textContent);
  }
});

test('Importi nascosti impediscono di aprire il confronto e di salvare una conferma precedente',()=>{
  const {ui,action,click,saved}=setup();
  ui.privateMode=true;
  assert.equal(action().disabled,true);
  ui.showCardDuplicates();
  assert.equal(ui.panel,undefined);
  assert.doesNotMatch(ui.message,/4000|Palestra/);
  ui.privateMode=false;
  action().onclick();
  ui.privateMode=true;
  click('duplicateMerge');
  assert.equal(saved.length,0);
});

test('Il filtro locale cambia portafoglio senza toccare Movimenti e mostra il saldo prima di confermare',()=>{
  const {ui,click,saved}=setup();
  const entry={wallet:'cash',title:'Bar',date:'2026-03-15',cents:300,kind:'out'};
  ui.walletData=ui.manual.save(ui.manual.save(ui.walletData,entry),entry);
  ui.accounts=ui.beforeDuplicates(ui.walletData,ui.bankAccounts);
  ui.filter='bcc';
  ui.showCardDuplicates();
  const picker=ui.$('duplicateWallet');
  assert.equal(picker.value,'');
  assert.equal(ui.$('duplicateList').children.length,2);
  picker.value='cash';
  picker.onchange();
  assert.equal(ui.$('duplicateList').children.length,1);
  ui.$('duplicateList').children[0].onclick();
  const amounts=ui.panel.children.filter(n=>n.className==='pair').map(n=>n.lastElementChild.textContent);
  assert.deepEqual(amounts,['-600','-300']);
  click('duplicateCancel');
  assert.equal(ui.$('duplicateWallet').value,'cash');
  ui.$('duplicateList').children[0].onclick();
  click('duplicateMerge');
  assert.equal(saved[0].cardDuplicates['m:cash:1:2'],'merge');
  assert.equal(ui.filter,'bcc');
});

test('Filtro disponibile anche senza coppie, inclusi i portafogli vuoti',()=>{
  const {ui}=setup();
  ui.bankAccounts[0].transactions=[];
  ui.filter='cash';
  ui.showCardDuplicates();
  const picker=ui.$('duplicateWallet'), list=ui.$('duplicateList');
  assert.equal(picker.value,'cash');
  assert.deepEqual(picker.children.map(o=>o.value),['','tasca','satispay','cash']);
  assert.ok(list.hidden);
  assert.equal(ui.panel.children.at(-1).hidden,false);
  picker.value='tasca';
  picker.onchange();
  assert.ok(list.hidden);
  assert.equal(ui.panel.children.at(-1).textContent,'Nessuna coppia di movimenti da verificare.');
});

test('Titoli, saldo fissato e rettifica in anteprima anche il giorno della valutazione',()=>{
  const {ui,click,saved}=setup();
  const entry={wallet:'invest',title:'Commissione',date:'2026-03-15',cents:300,kind:'out'};
  const base=ui.investments.mark(ui.walletData,entry.date,9500);
  ui.walletData=ui.manual.save(ui.manual.save(base,entry),entry);
  ui.filter='invest';
  function preview(){
    ui.accounts=ui.core.apply(ui.walletData,ui.beforeDuplicates(ui.walletData,ui.bankAccounts));
    ui.showCardDuplicates();
    ui.$('duplicateList').children[0].onclick();
    const [before,after,change]=ui.panel.children.filter(n=>n.className==='pair');
    assert.equal(before.lastElementChild.textContent,'9500');
    assert.equal(after.lastElementChild.textContent,'9500');
    return change.lastElementChild.children.map(n=>n.textContent || n);
  }
  assert.deepEqual(preview(),['10100',' → ','9800']);
  click('duplicateMerge');
  ui.pendingWallet=null;
  ui.walletData=saved[0];
  assert.deepEqual(preview(),['9800',' → ','10100']);
});
