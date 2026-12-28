import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const context = createContext({});
runInContext(readFileSync(new URL('./android/manual.js', import.meta.url),'utf8'),context);
const M = runInContext('Manual',context);
const json = value => JSON.parse(JSON.stringify(value));
const amounts = data => Array.from(M.accounts(data),a=>a.balance.cents);
const transfer = {wallet:'satispay',kind:'transfer',cents:1250,date:'2026-03-20',title:'  Prelievo  '};
const opening = () => M.setOpening(M.setOpening({},'satispay',5500),'cash',300);

test('Ordine persistente per gruppo, compatibile con archivi precedenti e nuovi portafogli',()=>{
  const base=M.create(M.create(opening(),'Uno'),'Due',990);
  const a=M.reorder(base,['w2','cash','w1','satispay']);
  assert.deepEqual(json(M.ids(base)),['satispay','cash','w1','w2']);
  assert.deepEqual(amounts(json(a)),[990,300,0,5500]);
  assert.equal(M.defaultWallet(a),'satispay');
  const b=M.archive(M.archive(a,'cash'),'satispay');
  const c=M.reorder(M.reorder(b,['w1','w2']),['satispay','cash']);
  assert.deepEqual(json(M.ids(c,true)),['w1','satispay','w2','cash']);
  const d=M.create(M.deleteWallet(c,'w1'),'Tre');
  assert.deepEqual(json(M.ids(d)),['w2','w3']);
  assert.deepEqual(amounts(json(M.archive(d,'cash',false))),[5500,990,300,0]);
  for(const order of [[],['cash','w2'],['w1','w1'],['w2'],['w1','bcc']])
    assert.throws(()=>M.reorder(b,order));
  for(const order of [null,'cash',['w1','w1'],['w99'],['bcc']])
    assert.throws(()=>M.accounts({...a,wallets:{...a.wallets,order}}));
});

test('Importi italiani in centesimi esatti, anche da tastiera decimale',()=>{
  for (const [text,expected] of [
    ['0',0],['-0,00',0],['1,01',101],[' 12,5 € ',1250],['€ 1.234,56',123456],
    ['+3.000',300000],['−0,07',-7],['2.05',205],['90071992547409,91',Number.MAX_SAFE_INTEGER]
  ]) assert.equal(M.parseCents(text),expected,text);
  for(const s of ['',null,12,'1,','1.2,3','1,009','0.001','1e3','1 2','1.23.456','€1€','90071992547409,92'])
    assert.equal(M.parseCents(s),null,String(s));
});

test('Saldi iniziali separati, entrate e uscite, senza movimenti fittizi',()=>{
  assert.deepEqual(amounts({}),[0,0]);
  const start = opening();
  assert.equal(start.entries.length,0);
  assert.deepEqual(amounts(start),[5500,300]);
  const plus = M.save(start,{...transfer,wallet:'cash',kind:'in',title:''});
  const minus = M.save(plus,{...transfer,kind:'out'});
  assert.deepEqual(amounts(minus),[4250,1550]);
  assert.deepEqual(amounts(plus),[5500,1550]);
  assert.deepEqual(amounts(M.setOpening(minus,'cash',-500)),[4250,750]);
  const [s,c] = M.accounts(minus);
  assert.deepEqual([s.id,c.id,s.status,c.status,s.manual,c.manual],['satispay','cash','manual','manual',true,true]);
  assert.deepEqual(json(s.balance),{cents:4250,type:'MANUAL',currency:'EUR'});
  assert.equal(c.transactions[0].title,'Entrata');
  assert.equal(s.transactions[0].title,'Prelievo');
  assert.equal(s.transactions[0].transfer,undefined);
});

test('Un solo giroconto, due gambe con lo stesso ID dopo ripristino JSON',()=>{
  const data = json(M.save(opening(),transfer));
  assert.equal(data.entries.length,1);
  assert.deepEqual(amounts(data),[4250,1550]);
  const [from,to] = M.accounts(data);
  const common = {manualId:data.entries[0].id,currency:'EUR',date:transfer.date,dateKind:'operazione',
    title:'Prelievo',transfer:'matched'};
  assert.deepEqual(json(from.transactions),[{...common,cents:-1250,peer:'cash'}]);
  assert.deepEqual(json(to.transactions),[{...common,cents:1250,peer:'satispay'}]);
  from.transactions[0].title='Modifica esterna';
  assert.equal(data.entries[0].title,'Prelievo');
});

test('Modifica, inversione, conversione e cancellazione senza residui o riuso ID',()=>{
  const initial = json(M.save(opening(),transfer));
  const id = initial.entries[0].id;
  Object.freeze(initial.opening);
  Object.freeze(initial.entries[0]);
  Object.freeze(initial.entries);
  Object.freeze(initial);
  const reverse = M.save(initial,{...transfer,id,wallet:'cash',cents:200});
  assert.equal(reverse.entries.length,1);
  assert.deepEqual(amounts(reverse),[5700,100]);
  assert.deepEqual(amounts(initial),[4250,1550]);
  const expense = M.save(reverse,{...transfer,id,kind:'out'});
  assert.deepEqual(amounts(expense),[4250,300]);
  assert.equal(M.accounts(expense)[1].transactions.length,0);
  const removed = M.remove(reverse,id);
  assert.deepEqual(amounts(removed),[5500,300]);
  assert.ok(M.accounts(removed).every(a=>a.transactions.length===0));
  const fresh = M.save(removed,{...transfer,id:null});
  assert.notEqual(fresh.entries[0].id,id);
  assert.throws(()=>M.remove(fresh,id));
  assert.throws(()=>M.save(fresh,{...transfer,id}));
});

test('Scarta dati incoerenti, date inesistenti e saldi oltre gli interi sicuri',()=>{
  const data = M.save(opening(),transfer);
  for (const change of [{wallet:'bcc'},{kind:'other'},{cents:0},{cents:-1},{cents:1.2},
      {cents:Number.MAX_SAFE_INTEGER},{title:'a'.repeat(201)},{date:'2025-02-29'},{date:'2026-13-01'}])
    assert.throws(()=>M.save(data,{...transfer,...change}));
  assert.throws(()=>M.setOpening(data,'tr',1));
  assert.throws(()=>M.setOpening(data,'cash',1.1));
  assert.throws(()=>M.accounts({...data,entries:[...data.entries,...data.entries]}));
  assert.throws(()=>M.accounts({...data,nextId:1}));
  assert.throws(()=>M.accounts({opening:{}}));
  assert.deepEqual(amounts(data),[4250,1550]);
});

test('Portafogli aggiuntivi, nomi bancari locali e identificativi permanenti',()=>{
  for (const data of [null,undefined,{}, {preferences:{}}]) {
    assert.deepEqual(json(M.ids(data)),['satispay','cash']);
    assert.equal(M.names(data).tr,'Trade Republic');
  }
  let data=opening();
  const old=json(data);
  data=M.create(data,'  Fondo   viaggi  ',-200);
  data=M.rename(data,'bcc','Conto di casa');
  data=M.rename(data,'tasca','Carta quotidiana');
  data=M.rename(data,'tr','Liquidità');
  data=M.rename(data,'cash','Borsellino');
  data=json(M.rename(data,'w1','Vacanze'));
  assert.deepEqual(json(M.ids(data)),['satispay','cash','w1']);
  assert.deepEqual(amounts(data),[5500,300,-200]);
  assert.deepEqual(data.entries,old.entries);
  assert.deepEqual(json(M.wallets(data)[2]),{id:'w1',name:'Vacanze',archived:false});
  assert.deepEqual([M.names(data).bcc,M.names(data).tasca,M.names(data).tr],['Conto di casa','Carta quotidiana','Liquidità']);
  assert.equal(M.names(old).cash,'Contanti');
  assert.equal(M.names(M.rename(data,'bcc','BCC')).bcc,'BCC');
  assert.equal(M.canDelete(data,'w1'),false);
  let empty=M.setOpening(data,'w1',0);
  empty=M.deleteWallet(empty,'w1');
  assert.equal(M.names(empty).w1,undefined);
  assert.equal(M.create(empty,'Vacanze').opening.w2,0);
  for (const name of ['', ' ', 'a'.repeat(41),'cònto DI casa','BCC','Contanti','Vacanze'])
    assert.throws(()=>M.create(data,name));
  assert.throws(()=>M.rename(data,'w9','Assente'));
  assert.throws(()=>M.setOpening(data,'w3',1));
  assert.throws(()=>M.create(data,'Importo enorme',Number.MAX_SAFE_INTEGER));
});

test('Il giroconto nativo conserva entrambi i lati archiviati, con saldo e cronologia invariati',()=>{
  const base=M.create(M.create(opening(),'Viaggi',1500),'Quote');
  let data=M.save(base,{...transfer,wallet:'w1',to:'w2'});
  const e=data.entries[0];
  const before=json(M.accounts(data));
  data=json(M.archive(data,'w2'));
  assert.deepEqual(amounts(data),[5500,300,250,1250]);
  assert.deepEqual(json(M.ids(data)),['satispay','cash','w1']);
  assert.deepEqual(json(M.ids(data,true)),['satispay','cash','w1','w2']);
  const view=M.accounts(data);
  assert.equal(view[3].archived,true);
  assert.deepEqual(json(view[3].transactions),before[3].transactions);
  assert.equal(view[2].transactions[0].peer,'w2');
  assert.equal(view[3].transactions[0].peer,'w1');
  assert.equal(view[3].transactions[0].manualId,e.id);
  assert.equal(M.editable(data,e),false);
  assert.equal(M.canDelete(data,'w2'),false);
  assert.throws(()=>M.deleteWallet(data,'w2'));
  assert.throws(()=>M.save(data,{...e,to:'cash'}));
  assert.throws(()=>M.save(data,{...transfer,to:'w2'}));
  assert.throws(()=>M.remove(data,e.id));
  assert.throws(()=>M.setOpening(data,'w2',500));
  const restored=M.archive(data,'w2',false);
  assert.deepEqual(json(M.accounts(restored)),before);
  assert.deepEqual(amounts(M.save(restored,{...e,wallet:'w2',to:'cash'})),[5500,1550,1500,-1250]);
  assert.deepEqual(amounts(M.remove(restored,e.id)),amounts(base));
  for (const to of ['w1','w5','bcc','invest','',null,undefined])
    assert.throws(()=>M.save(base,{...transfer,wallet:'w1',to}));
});

test('Eliminazione solo a saldo iniziale nullo e senza storico o riferimenti',()=>{
  const data=M.create(opening(),'Da eliminare');
  const r={accountId:'w1'};
  for (const fields of [
    {plans:[{account:'w1'}]}, {links:[[r,{accountId:'bcc'}]]}, {preferences:{wallet:'w1'}},
    {splits:[{source:r,parts:[]}]}, {splits:[{source:{accountId:'bcc'},parts:[{peer:r}]}]}
  ]) {
    assert.equal(M.canDelete({...data,...fields},'w1'),false);
    assert.throws(()=>M.deleteWallet({...data,...fields},'w1'));
  }
  const first=M.save(data,{...transfer,wallet:'w1',kind:'in'});
  const zero=M.save(first,{...transfer,wallet:'w1',kind:'out'});
  assert.equal(amounts(zero)[2],0);
  assert.throws(()=>M.deleteWallet(zero,'w1'));
  const current=M.archive({...data,preferences:{wallet:'w1'}},'w1');
  assert.equal(current.preferences.wallet,'satispay');
  assert.ok(M.canDelete(current,'w1'));
  assert.deepEqual(json(M.ids(M.deleteWallet(current,'w1'),true)),['satispay','cash']);
  for (const id of ['satispay','cash','invest','tr','w8']) assert.throws(()=>M.deleteWallet(data,id));
  assert.throws(()=>M.archive(M.archive(opening(),'cash'),'satispay'));
});

test('Conto titoli disponibile su richiesta. Valutazioni preservate senza mutare i movimenti',()=>{
  const initial=M.empty();
  assert.ok(!M.ids(initial,true).includes('invest'));
  let data=M.setOpening(initial,'invest',0);
  const marks=[{date:'2026-03-19',cents:10000}], rule={title:'piano test',date:'2026-03-10',cents:-2500};
  data.investments={marks,items:[],rules:[rule]};
  assert.throws(()=>M.archive(data,'invest'),/regole automatiche/);
  assert.throws(()=>M.accounts({...data,wallets:{nextId:1,names:{},archived:['invest']}}));
  data.investments={marks,items:[],rules:[]};
  data=M.save(data,{...transfer,to:'invest'});
  data=M.archive(M.rename(data,'invest','Titoli'), 'invest');
  assert.deepEqual(amounts(data),[-1250,0,1250]);
  assert.equal(M.names(data).invest,'Titoli');
  assert.equal(M.canDelete(data,'invest'),false);
  assert.deepEqual(json(data.investments),{marks,items:[],rules:[]});
  assert.throws(()=>M.archive(M.archive(M.setOpening(initial,'invest',0),'cash'),'satispay'));
});

test('Rifiuto di archivi con ID sconosciuti, metadati ambigui e giroconti non risolvibili',()=>{
  const data=json(M.create(opening(),'Prova')), m=data.wallets;
  for (const wallets of [null,{},[],{...m,nextId:1},{...m,extra:true},{...m,names:{}},
    {...m,names:{...m.names,w2:'Assente'}},{...m,names:{...m.names,tr:'Prova'}},
    {...m,archived:['w2']},{...m,archived:['w1','w1']},{...m,archived:['bcc']}])
    assert.throws(()=>M.accounts({...data,wallets}));
  for (const id of ['w0','w01','w1x','tr','external','constructor'])
    assert.throws(()=>M.accounts({...data,opening:{...data.opening,[id]:0}}));
  const moved=json(M.save(data,{...transfer,to:'w1'}));
  moved.entries[0].to='w2';
  assert.throws(()=>M.accounts(moved));
});

test('Aspetto locale di conti e portafogli, dati preesistenti e ripristino dei valori originali',()=>{
  const base=M.save(opening(),transfer), before=json(base);
  const old=M.create(base,'Prova');
  assert.equal(old.wallets.styles,undefined);
  assert.deepEqual(json(M.style(old,'satispay')),{icon:'satispay',color:'red'});
  assert.deepEqual(json(M.style(old,'tr')),{icon:'tr',color:'black'});
  assert.deepEqual(json(M.style(old,'w1')),{icon:'wallet',color:'teal'});
  const selected={icon:'paypal',color:'blue'};
  let data=M.create(base,'Prova',0,selected);
  selected.icon='bank';
  for (const id of ['bcc','tasca','tr','satispay','cash'])
    data=M.setStyle(data,id,{icon:'travel',color:'violet'});
  data=json(M.rename(M.setOpening(data,'cash',300),'bcc','Nome locale'));
  assert.deepEqual(json(base),before);
  assert.deepEqual(json(M.accounts(data)),json(M.accounts(old)));
  assert.deepEqual(json(M.style(data,'w1')),{icon:'paypal',color:'blue'});
  const draft=M.style(data,'bcc');
  draft.color='red';
  assert.equal(M.style(data,'bcc').color,'violet');
  for(const id of ['bcc','tasca','tr','satispay','cash']) {
    assert.equal(M.style(data,id).icon,'travel');
    data=M.setStyle(data,id,M.style(null,id));
    assert.equal(M.style(data,id).icon,id);
  }
  const archived=json(M.archive(data,'w1'));
  assert.deepEqual(json(M.style(archived,'w1')),{icon:'paypal',color:'blue'});
  const removed=M.deleteWallet(archived,'w1');
  assert.equal(removed.wallets.styles,undefined);
  assert.equal(archived.wallets.styles.w1.icon,'paypal');
  assert.equal(M.style(M.create(removed,'Prova'),'w2').icon,'wallet');
});

test('Gli stili di backup accettano solo simboli, colori e portafogli del catalogo',()=>{
  const data=M.create(opening(),'Copia'), style={icon:'cash',color:'green'};
  const inject=styles=>M.accounts({...data,wallets:{...data.wallets,styles}});
  for(const value of [null,'cash',{},[],{...style,color:'url(x)'},{...style,icon:'<svg>'},
    {...style,color:'constructor'},{...style,icon:'__proto__'},{...style,icon:['cash']},{...style,extra:1}]){
    assert.throws(()=>M.setStyle(data,'w1',value));
    assert.throws(()=>inject({w1:value}));
  }
  for(const id of ['invest','w2','w01','constructor','__proto__','altro']) {
    assert.throws(()=>M.setStyle(data,id,style));
    assert.throws(()=>inject({[id]:style}));
  }
  for(const invalid of [null,[],'']) assert.throws(()=>inject(invalid));
  const titles=M.setStyle(M.setOpening(data,'invest',0),'invest',style);
  assert.deepEqual(json(M.style(json(titles),'invest')),style);
});

test('Badge vettoriali accessori senza testo, con icone di marca e nessuna risorsa esterna',()=>{
  const node=tag=>({tag,children:[],dataset:{},attrs:{},classList:{add(){}},
    style:{setProperty(k,v){this[k]=v;}},setAttribute(k,v){this.attrs[k]=v;},append(x){this.children.push(x);}});
  const ui=createContext({Manual:M,el:node,svgNode:node,walletData:M.setStyle(opening(),'bcc',{icon:'paypal',color:'blue'})});
  const badge=runInContext(readFileSync(new URL('./android/wallets.js',import.meta.url),'utf8')+'\nwalletBadge',ui);
  assert.equal(badge('possible'),null);
  assert.equal(badge('wallet'),null);
  assert.equal(badge('w7').dataset.icon,'wallet');
  assert.equal(badge('bcc').dataset.icon,'paypal');
  assert.equal(badge('satispay').dataset.color,'red');
  assert.ok(badge('bcc').children[0].children.length>=2);
  const drawings=new Set();
  for(const [icon,[,color]] of Object.entries(M.icons)) {
    const chip=badge('wallet',{icon,color}), svg=chip.children[0];
    assert.equal(chip.attrs['aria-hidden'],'true');
    assert.match(chip.style['--wallet-color'],/^#[0-9a-f]{6}$/i);
    assert.equal(svg.tag,'svg');
    assert.equal(svg.attrs.viewBox,'0 0 24 24');
    assert.ok(svg.children.length>0);
    for(const path of svg.children) {
      assert.equal(path.tag,'path');
      assert.match(path.attrs.d,/^[Mm][MmAaCcHhLlQqSsVvZz0-9., -]+$/);
      assert.equal(path.attrs.href,undefined);
    }
    drawings.add(svg.children.map(p=>p.attrs.d).join(''));
  }
  assert.equal(drawings.size,Object.keys(M.icons).length);
});
