import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {banks, connect, update, readNow, snapshot, trimWindow, confirmTransfer} from './sync.mjs';

const day=86400000, now=Date.parse('2026-03-30T09:00:00Z');
const iso=t=>new Date(t).toISOString();
const uid='00000000-0000-4000-8000-000000000001', other=uid.slice(0,-1)+'2';
const session={aspsp:{name:banks.tasca,country:'IT'},psu_type:'personal',status:'AUTHORIZED',
  access:{valid_until:iso(now+3*day)},accounts:[
    {uid:other,identification_hash:'other-hash',cash_account_type:'CARD',product:'Prepagata *******0009'},
    {uid,identification_hash:'chosen-hash',cash_account_type:'CARD',account_id:{other:{identification:'******0001'}}}
  ]};
const flow={status:'waiting',uid,hash:'chosen-hash',validUntil:iso(now+3*day),nextAt:iso(now)};
const card={currency:'EUR',amount:'235.44'};
const tx={status:'BOOK',transaction_amount:{currency:'EUR',amount:'1.01'},credit_debit_indicator:'DBIT',
  remittance_information:['Caffè'],entry_reference:'ref-privato',transaction_date:'2026-03-29'};
const balances={balances:[{balance_type:'FWAV',balance_amount:card},{balance_type:'ITAV',balance_amount:{currency:'EUR',amount:'0'}}]};

test('TASCA scelta prima delle letture. Solo la carta corretta esce dal servizio e senza chiavi',async()=>{
  const state={suffix:'0001'};
  const api=async(path,body)=>{
    if(path==='/sessions'){assert.equal(body.code,'mock');return session;}
    assert.ok(path.startsWith('/accounts/'+uid+'/'));
    if(path.endsWith('/balances'))return balances;
    assert.ok(path.includes('date_from=2026-03-01&date_to=2026-03-30&transaction_status=BOOK'));
    if(!path.includes('&continuation_key='))return {transactions:[],continuation_key:'t+1'};
    assert.ok(path.endsWith('&continuation_key=t%2B1'));
    return {transactions:[tx,tx,{...tx,status:'PDNG'}]};
  };
  await connect(api,state,'tasca',{code:'mock'},now);
  assert.equal(await update(api,state,'tasca',now),true);
  const data=snapshot(state);
  const account=data.accounts[1];
  assert.equal(account.balance.cents,23544);
  assert.equal(account.transactions.length,2);
  assert.equal(account.transactions[0].cents,-101);
  assert.equal(account.transactions[1].dateKind,'operazione');
  assert.equal(JSON.stringify(data).includes(uid),false);
  // Un UUID casuale può contenere quattro cifre uguali al suffisso sintetico.
  assert.doesNotMatch(JSON.stringify(data,(k,v)=>k==='localId'?undefined:v),/hash|ref-privato|uid|suffix|0009/);
  assert.equal(await update(api,state,'tasca',now+day-1),false);
  await update(api,state,'tasca',now+day);
  assert.equal(state.tasca.transactions.length,2);
});

test('Richiesta del titolare isolata dalla pausa automatica, senza cambiare orari o TR',async()=>{
  const due=now+3600000;
  const state={bcc:{...flow,blockedUntil:due,nextAt:iso(due)},tasca:{...flow},tr:{...flow}};
  const original=structuredClone(state);
  const calls=[];
  const api=async (path,body,agent)=>{
    calls.push([body,agent]);
    return path.endsWith('/balances')?balances:{transactions:[tx]};
  };
  await assert.rejects(readNow(api,state,'tr','browser',now));
  await assert.rejects(readNow(api,state,'bcc','',now));
  assert.equal(await readNow(api,state,'bcc','browser',now),'ok');
  assert.equal(state.bcc.transactions.length,1);
  assert.equal(state.bcc.nextAt,iso(due));
  assert.equal(state.bcc.blockedUntil,due);
  assert.deepEqual(state.tr,original.tr);
  assert.equal(await readNow(async()=>{throw Object.assign(Error(),{status:429})},state,'tasca','browser',now),'limited');
  assert.deepEqual(state.tasca,original.tasca);
  assert.equal(await update(api,state,'bcc',due-1),false);
  assert.equal(await update(api,state,'bcc',due),true);
  assert.deepEqual(calls.map(x=>x[1]),['browser','browser',undefined,undefined]);
  assert.ok(calls.every(x=>x[0]===undefined));
});

test('Lettura manuale alla scadenza o in ritardo: nessuna seconda lettura immediata',async()=>{
  for (const due of [now,now-day]) {
    const state={bcc:{...flow,nextAt:iso(due)}};
    let calls=0;
    const api=async p=>{calls++;return p.endsWith('/balances')?balances:{transactions:[tx]}};
    assert.equal(await readNow(async()=>{throw Error()},state,'bcc','mock',now),'error');
    assert.equal(state.bcc.nextAt,iso(due));
    assert.equal(await readNow(api,state,'bcc','mock',now),'ok');
    assert.equal(state.bcc.nextAt,iso(now+day));
    assert.equal(await update(api,state,'bcc',now+day-1),false);
    assert.equal(calls,2);
    assert.equal(await update(api,state,'bcc',now+day),true);
    assert.equal(calls,4);
  }
});

test('Il rinnovo deve corrispondere al rapporto scelto e la ripresa rispetta la pausa',async()=>{
  const state={suffix:'0001',tasca:{...flow,blockedUntil:now+60000}};
  const next={...session.accounts[1],uid:other};
  await connect(async path=>path.startsWith('/sessions/')?{...session,accounts_data:[next]}:next,state,'tasca',{sessionId:uid},now);
  assert.equal(state.tasca.uid,other);
  assert.equal(state.tasca.nextAt,iso(now+60000));
  await assert.rejects(connect(async()=>({...session,accounts:[{...next,identification_hash:'x'}]}),state,'tasca',{code:'x'},now));
  await assert.rejects(connect(async()=>({...session,accounts:[next,next]}),state,'tasca',{code:'x'},now));
  await assert.rejects(connect(async()=>session,state,'bcc',{code:'x'},now));
  await assert.rejects(connect(async()=>session,state,'tasca',{code:'x'},now+4*day));
});

test('Un rinnovo conserva una pausa 429 ma una revoca da sola non crea un blocco',async()=>{
  for (const limited of [true,false]) {
    const state={suffix:'0001',tasca:{...flow}};
    await update(async()=>{throw Object.assign(Error(),limited?{status:429}:{code:'REVOKED_SESSION'});},state,'tasca',now);
    await connect(async()=>session,state,'tasca',{code:'mock'},now+1000);
    let count=0;
    const api=async path=>{count++;return path.endsWith('/balances')?balances:{transactions:[tx]}};
    if (limited) {
      assert.equal(await update(api,state,'tasca',now+6*3600000-1),false);
      assert.equal(count,0);
    }
    const due=limited?now+6*3600000:now+1000;
    assert.equal(await update(api,state,'tasca',due),true);
    assert.equal(count,2);
    assert.equal(state.tasca.transactions.length,1);
    assert.equal(state.tasca.nextAt,iso(due+day));
  }
});

test('Il saldo disponibile zero è valido. Data contabile, valuta e data mancante restano distinte',async()=>{
  const state={bcc:{...flow}};
  const credit={...tx,credit_debit_indicator:'CRDT',transaction_date:null};
  await update(async p=>p.endsWith('/balances')?balances:{transactions:[
    {...credit,booking_date:'2026-03-02'},{...credit,value_date:'2026-03-01'},credit]},state,'bcc',now);
  assert.equal(state.bcc.balance.cents,0);
  assert.deepEqual(state.bcc.transactions.map(t=>t.dateKind),['contabile','valuta',null]);
  assert.equal(state.bcc.transactions[0].cents,101);
});

test('Nessuna pubblicazione parziale dopo 429, pagina mancante, valuta inattesa, revoca o scadenza',async()=>{
  for (const kind of ['limited','page','currency','revoked']) {
    const state={bcc:{...flow,balance:{cents:522},transactions:[{title:'precedente'}]}};
    const api=async path=>{
      if(kind==='revoked')throw Object.assign(Error(),{code:'REVOKED_SESSION'});
      if(path.endsWith('/balances'))return balances;
      if(kind==='limited')throw Object.assign(Error(),{status:429});
      if(kind==='currency')return {transactions:[{...tx,transaction_amount:{currency:'GBP',amount:'2.40'}}]};
      if(path.includes('continuation_key'))throw Error();
      return {transactions:[tx],continuation_key:'next'};
    };
    await update(api,state,'bcc',now);
    assert.equal(state.bcc.balance.cents,522);
    assert.equal(state.bcc.transactions[0].title,'precedente');
    assert.equal(state.bcc.status,kind==='limited'?'limited':kind==='revoked'?'expired':'error');
    assert.equal(await update(api,state,'bcc',now+6*3600000-1),false);
    await update(api,state,'bcc',now+3*day);
    assert.equal(state.bcc.status,'expired');
  }
});


test('La finestra della copia precedente resta ancorata alla lettura e si corregge una volta sola',()=>{
  const item={updatedAt:iso(now),nextAt:iso(now+day),transactions:[
    {date:'2026-02-28'},{date:'2026-03-01'},{date:'2026-03-30'},{date:'2026-03-31'},{date:null}]};
  assert.equal(trimWindow(item),true);
  assert.deepEqual(item.transactions.map(t=>t.date),['2026-03-01','2026-03-30',null]);
  assert.equal(trimWindow(item),false);
  assert.equal(item.nextAt,iso(now+day));
});

test('TR restituisce più di 30 giorni su due pagine. Limiti UTC inclusivi e data contabile prioritaria', async()=>{
  const at=Date.parse('2026-03-30T22:30:00Z');
  const state={tr:{...flow,nextAt:iso(at)}};
  const api=async p=>{
    if(p.endsWith('/balances'))return {balances:[balanceTR]};
    assert.ok(p.includes('date_from=2026-03-01&date_to=2026-03-30'));
    return p.includes('continuation_key') ?
      {transactions:[trCredit,trCredit,{...trCredit,booking_date:'2026-03-31'}]} :
      {transactions:[{...trCredit,booking_date:'2026-02-28'},
        {...trCredit,booking_date:'2026-03-01',transaction_date:'2026-02-28'}],continuation_key:'next'};
  };
  await update(api,state,'tr',at);
  assert.equal(state.tr.status,'ok');
  assert.equal(state.tr.transactions.length,3);
  assert.equal(state.tr.nextAt,iso(at+day));
  const rows=snapshot(state).accounts[2].transactions;
  assert.equal(rows.length,3);
  assert.ok(rows.every(t=>!('bookingDate' in t)));
});

const ibanTR='IT00X0000000000000000000000';
const accountTR={uid:other,identification_hash:'tr-hash',cash_account_type:'CACC',
  product:'CHECKING_ACCOUNT',currency:'EUR',account_id:{iban:ibanTR}};
const sessionTR={...session,aspsp:{name:'Trade Republic',country:'IT'},accounts:[accountTR]};
const balanceTR={balance_type:'OTHR',name:'Balance of type "AVAILABLE"',balance_amount:card};
const trCredit={status:'BOOK',transaction_amount:tx.transaction_amount,credit_debit_indicator:'CRDT',booking_date:'2026-03-30'};

test('Trade Republic IT seleziona il conto corrente, protegge gli altri accessi e limita la frequenza',async()=>{
  const state={bcc:{...flow},tasca:{...flow}};
  const before=structuredClone(state);
  await connect(async()=>sessionTR,state,'tr',{code:'mock'},now);
  assert.deepEqual(state.bcc,before.bcc);
  assert.deepEqual(state.tasca,before.tasca);
  assert.equal(state.tr.iban,ibanTR);
  const api=async p=>{
    assert.ok(p.startsWith('/accounts/'+other+'/'));
    if(p.endsWith('/balances'))return {balances:[{...balanceTR,name:'CURRENT'},balanceTR]};
    return {transactions:[trCredit]};
  };
  await update(api,state,'tr',now);
  assert.equal(state.tr.status,'ok');
  assert.equal(state.tr.balance.type,'TR_AVAILABLE');
  assert.equal(state.tr.balance.cents,23544);
  assert.equal(state.tr.transactions[0].dateKind,'contabile');
  assert.equal(await update(api,state,'tr',now+day-1),false);
  assert.equal((await snapshot({})).accounts[2].status,'unlinked');
});

test('Bonifico senza IBAN, conferma limitata alla coppia e conservata al successivo ciclo',async()=>{
  const state={bcc:{...flow},tr:{...flow,uid:other,iban:ibanTR}};
  const debit={...tx,transaction_date:'2026-03-28',booking_date:'2026-03-30',remittance_information:['Bonifico Internet']};
  const api=async p=>p.endsWith('/balances')?{balances:[...balances.balances,balanceTR]}
    :{transactions:[p.includes(other)?trCredit:debit]};
  for(const id of ['bcc','tr'])await update(api,state,id,now);
  const dayTR=trCredit.booking_date;
  const labels=()=>snapshot(state).accounts.flatMap(a=>a.transactions.map(t=>t.transfer));
  assert.deepEqual(labels(),['possible','possible']);
  assert.throws(()=>confirmTransfer(state,dayTR,101));
  state.tr.transactions.push({...state.tr.transactions[0]});
  assert.throws(()=>confirmTransfer(state,dayTR,-101));
  state.tr.transactions.pop();
  confirmTransfer(state,dayTR,-101);
  assert.deepEqual(labels(),['matched','matched']);
  for(const id of ['bcc','tr'])await update(api,state,id,now+day);
  assert.deepEqual(labels(),['matched','matched']);
  assert.equal(JSON.stringify(snapshot(state)).includes('trConfirmed'),false);
  debit.remittance_information=['Bonifico Internet diverso'];
  await update(api,state,'bcc',now+2*day);
  assert.deepEqual(labels(),['possible','possible']);
  state.tr.transactions[0].date='2026-03-31';
  state.tr.transactions[0].bookingDate='2026-03-31';
  assert.deepEqual(labels(),[undefined,undefined]);
});

test('Conferma vincolata a entrambe le righe dopo due cicli, anche se cambia solo il riferimento',async()=>{
  const b={...tx,booking_date:trCredit.booking_date,remittance_information:['Bonifico']};
  const t={...trCredit,entry_reference:'ref-tr-sintetico'};
  const api=async p=>p.endsWith('/balances')?{balances:[...balances.balances,balanceTR]}
    :{transactions:[p.includes(other)?t:b]};
  const active={...flow,validUntil:iso(now+4*day)};
  let state={bcc:{...active},tr:{...active,uid:other}};
  const labels=()=>snapshot(state).accounts.flatMap(a=>a.transactions.map(t=>t.transfer));
  for(const id of ['bcc','tr'])await update(api,state,id,now);
  confirmTransfer(state,t.booking_date,-101);
  const proof=state.bcc.transactions[0].trConfirmed;
  assert.match(proof,/^[0-9a-f]{64}$/);
  assert.doesNotMatch(JSON.stringify(state),/ref-privato|ref-tr-sintetico/);
  assert.doesNotMatch(JSON.stringify(snapshot(state)),/trConfirmed|refHash/);
  for(const n of [1,2]) {
    state=JSON.parse(JSON.stringify(state));
    for (const id of ['tr','bcc']) {
      assert.equal(await update(api,state,id,now+n*day),true);
      assert.deepEqual(labels(),['matched','matched']);
      assert.equal(state.bcc.transactions[0].trConfirmed,proof);
    }
  }
  const copy=structuredClone(state);
  for(const [id,change] of [['tr',{debtor:{name:'Rimborso'}}],['tr',{entry_reference:'nuovo'}],
                            ['bcc',{entry_reference:'altra'}]]) {
    state=structuredClone(copy);
    const replace=async p=>p.endsWith('/balances')?api(p):{transactions:[{...(id==='tr'?t:b),...change}]};
    assert.equal(await update(replace,state,id,now+3*day),true);
    assert.deepEqual(labels(),['possible','possible']);
    assert.equal(state.bcc.transactions[0].trConfirmed,undefined);
  }
});

test('Migrazione dei soli flag precedenti univoci, senza riferimenti TR e con titolo predefinito',async()=>{
  for (const reverse of [false,true]) {
    const b={...tx,booking_date:trCredit.booking_date,remittance_information:['Bonifico']};
    const t={...trCredit,entry_reference:'primo-riferimento'};
    if(reverse) {
      b.credit_debit_indicator='CRDT';
      t.credit_debit_indicator='DBIT';
    }
    const api=async p=>p.endsWith('/balances')?{balances:[...balances.balances,balanceTR]}
      :{transactions:[p.includes(other)?t:b]};
    const state={bcc:{...flow},tr:{...flow,uid:other}};
    for(const id of ['bcc','tr']) {
      await update(api,state,id,now);
      delete state[id].transactions[0].refHash;
    }
    delete state.tr.transactions[0].bookingDate;
    state.bcc.transactions[0].trConfirmed=true;
    const labels=s=>snapshot(s).accounts.flatMap(a=>a.transactions.map(t=>t.transfer));
    assert.deepEqual(labels(state),['matched','matched']);
    for (const change of [{title:'Rimborso'}, {title:reverse?'Accredito':'Addebito'},
                          {refHash:'esistente'}, {currency:'USD'}, {bookingDate:'2026-03-29'}, {cents:105}, null]) {
      const bad=structuredClone(state);
      if(change)Object.assign(bad.tr.transactions[0],change);
      else bad.tr.transactions.push({...bad.tr.transactions[0]});
      assert.ok(!labels(bad).includes('matched'));
      await update(api,bad,'tr',now+day);
      assert.deepEqual(labels(bad),['possible','possible']);
    }
    for(const n of [1,2]) {
      for(const id of reverse?['tr','bcc']:['bcc','tr']) {
        await update(api,state,id,now+n*day);
        assert.deepEqual(labels(state),['matched','matched']);
      }
      assert.match(state.bcc.transactions[0].trConfirmed,/^[0-9a-f]{64}$/);
    }
  }
});

test('Conto TR errato o ambiguo e saldo non riconosciuto non producono valori falsi',async()=>{
  const state={tr:{...flow,hash:'tr-hash',balance:{cents:100}}};
  for (const changes of [{aspsp:{name:'Trade Republic',country:'DE'}},{psu_type:'business'},
     {accounts:[{...accountTR,product:'SECURITIES_ACCOUNT'}]},{accounts:[{...accountTR,cash_account_type:'CARD'}]},
     {accounts:[{...accountTR,identification_hash:'altro'}]},{accounts:[accountTR,accountTR]}]){
    await assert.rejects(connect(async()=>({...sessionTR,...changes}),state,'tr',{code:'mock'},now));
  }
  for(const rows of [[{...balanceTR,name:'OTHER'}],[balanceTR,balanceTR]]){
    state.tr.nextAt=iso(now);
    await update(async()=>({balances:rows}),state,'tr',now);
    assert.equal(state.tr.status,'error');
    assert.equal(state.tr.balance.cents,100);
  }
  state.tr.nextAt=iso(now);
  await update(async p=>p.endsWith('/balances')?{balances:[{...balanceTR,name:'CURRENT'}]}:{transactions:[]},state,'tr',now);
  assert.equal(state.tr.balance.type,'TR_CURRENT');
});

test('Bonifico BCC e accredito TR compaiono su due conti, dati tecnici e IBAN rimangono sul PC',async()=>{
  const state={bcc:{...flow},tr:{...flow,uid:other,iban:ibanTR}};
  const debit={...tx,transaction_date:'2026-03-27',creditor_account:{iban:ibanTR},remittance_information:['Bonifico '+ibanTR]};
  const api=async p=>p.endsWith('/balances')?{balances:[...balances.balances,balanceTR]}
    :{transactions:[p.includes(other)?trCredit:debit]};
  for(const id of ['bcc','tr'])await update(api,state,id,now);
  const out=snapshot(state);
  assert.deepEqual(out.accounts.map(a=>a.transactions.length),[1,0,1]);
  const [b,t]=[out.accounts[0].transactions[0],out.accounts[2].transactions[0]];
  assert.deepEqual([b.transfer,b.peer,t.transfer,t.peer],['matched','tr','matched','bcc']);
  assert.equal(b.cents+t.cents,0);
  assert.doesNotMatch(JSON.stringify(out),/IT00X|partyIban|description|tr-hash|uid/);
  assert.equal(state.bcc.transactions[0].transfer,undefined);
  debit.remittance_information=['a'.repeat(191)+' '+ibanTR.match(/.{1,4}/g).join('-')];
  await update(api,state,'bcc',now+day);
  assert.ok(snapshot(state).accounts[0].transactions[0].title.endsWith('[IBAN]'));
  state.tr.transactions=[];
  assert.equal(snapshot(state).accounts[0].transactions[0].transfer,undefined);
});

test('Riferimenti italiani spezzati o con prefisso IBAN non arrivano al telefono',()=>{
  const titles=['IT '+ibanTR.slice(2),'IBAN'+ibanTR,ibanTR.split('').join(' - ')];
  const rows=snapshot({bcc:{transactions:titles.map(title=>({title}))}}).accounts[0].transactions;
  assert.ok(rows.every(t=>t.title==='[IBAN]'));
});

test('IBAN solo nel nome BCC, con spazi e rinnovo TR sullo stesso conto',async()=>{
  const state={bcc:{...flow}};
  await connect(async()=>sessionTR,state,'tr',{code:'mock'},now);
  const renewal={...sessionTR,accounts:[{...accountTR,account_id:{}}]};
  await connect(async()=>renewal,state,'tr',{code:'mock'},now);
  assert.equal(state.tr.iban,ibanTR);
  const debit={...tx,creditor:{name:ibanTR.match(/.{1,4}/g).join('  ')+' affitto'}};
  const api=async p=>p.endsWith('/balances')?{balances:[...balances.balances,balanceTR]}
    :{transactions:[p.includes(other)?trCredit:debit]};
  for(const id of ['bcc','tr'])await update(api,state,id,now);
  const [row]=snapshot(state).accounts[0].transactions;
  assert.equal(row.transfer,'matched');
  assert.equal(row.title,'[IBAN] affitto');
});

const longFlow={...flow,validUntil:iso(now+180*day)};
const booked=(d,ref)=>({...tx,transaction_date:d,booking_date:d,entry_reference:ref});
const feed=rows=>async p=>p.endsWith('/balances')
  ?{balances:[...balances.balances,balanceTR]}:{transactions:rows};
const visible=(state,id)=>snapshot(state).accounts.find(a=>a.id===id).transactions;

test('Pagine sovrapposte: elimina solo copie identiche con entry_reference affidabile',async()=>{
  const a=booked('2026-03-01','A'), b={...a,entry_reference:'B'};
  const changed={...a,remittance_information:['Altra causale']};
  const noRef={...a,entry_reference:null,transaction_id:'uguale'};
  const cases=[
    [[[a,b],[b]],2],
    [[[a],[a],[a]],1],
    [[[a],[b]],2],
    [[[noRef],[noRef]],2],
    [[[a,a],[a]],3],
    [[[a],[a,a]],3],
    [[[a],[a],[changed]],3],
    [[[a],[{...a,transaction_id:'diverso'}]],2],
    ...['', ' ', 'NOTPROVIDED'].map(entry_reference=>[[[{...a,entry_reference}],[{...a,entry_reference}]],2])
  ];
  for (const [pages,count] of cases) {
    const state={tasca:{...longFlow}};
    const api=async p=>{
      if (p.endsWith('/balances'))return balances;
      const n=Number(p.split('continuation_key=')[1] || 0);
      return {transactions:pages[n],continuation_key:pages[n+1]?String(n+1):null};
    };
    await update(api,state,'tasca',now);
    const before=visible(state,'tasca');
    assert.equal(before.length,count);
    assert.equal(new Set(before.map(t=>t.localId)).size,count);
    await readNow(api,state,'tasca','mock',now+1);
    assert.deepEqual(visible(state,'tasca'),before);
    await update(api,state,'tasca',now+day);
    assert.equal(state.tasca.transactions.length,0);
    assert.deepEqual(visible(state,'tasca'),before);
  }
});

test('transaction_id variabile: migrazione del digest e stabilità del giroconto e degli ID locali',async()=>{
  const state={bcc:{...longFlow},tr:{...longFlow,uid:other}};
  const b={...booked('2026-03-30','B'),remittance_information:['Bonifico'],transaction_id:'volatile-1'};
  const t={...trCredit,entry_reference:'T',transaction_id:'volatile-2'};
  for (const [id,row] of [['bcc',b],['tr',t]]) {
    await update(feed([row]),state,id,now);
    const old=[row.entry_reference,row.transaction_id,null,null,id==='bcc'?'Bonifico':''];
    state[id].transactions[0].refHash=createHash('sha256').update(JSON.stringify(old)).digest('hex');
  }
  confirmTransfer(state,b.booking_date,-101);
  const before=snapshot(state).accounts.map(a=>a.transactions);
  for (const n of [1,2]) {
    if(n===2){b.transaction_id='nuovo';t.transaction_id='altro'}
    await update(feed([b]),state,'bcc',now+n*day);
    await update(feed([t]),state,'tr',now+n*day);
    assert.deepEqual(snapshot(state).accounts.map(a=>a.transactions),before);
    assert.doesNotMatch(JSON.stringify(state),/volatile-|previousHash|transaction_id/);
  }
});

test('Storico: solo righe osservate, spese identiche distinte, ID stabili e sostituzione integrale',async()=>{
  const state={tasca:{...longFlow}};
  const first=booked('2026-03-01','primo'), a=booked('2026-03-15','A'), b=booked('2026-03-15','B');
  const extra=booked('2026-02-27','fuori'), future=booked('2026-04-04','futuro');
  const noDate=booked(null,'senza data');
  await update(feed([extra,first,first,a,b,noDate,future]),state,'tasca',now);
  const ids=()=>visible(state,'tasca').map(t=>t.localId);
  const initial=ids();
  assert.equal(initial.length,5);
  assert.equal(new Set(initial).size,5);
  assert.ok(initial.every(id=>/^[a-f0-9-]{36}$/.test(id)));
  assert.deepEqual(state.tasca.history,[]);
  await readNow(feed([first,first,b,a,noDate]),state,'tasca','mock',now);
  assert.deepEqual(ids(),[initial[0],initial[1],initial[3],initial[2],initial[4]]);
  // La banca ripropone anche due extras. Spariscono A e la riga senza data.
  await update(feed([extra,first,first,b,future]),state,'tasca',now+day);
  assert.deepEqual(ids(),[initial[3],initial[0],initial[1]]);
  assert.equal(state.tasca.transactions.length,1);
  assert.equal(state.tasca.history.length,2);
  await readNow(feed([first,b]),state,'tasca','mock',now+day);
  assert.deepEqual(ids(),[initial[3],initial[0],initial[1]]);
  await update(feed([booked('2026-05-01','nuovo')]),state,'tasca',now+45*day);
  assert.deepEqual(ids().slice(1),[initial[3],initial[0],initial[1]]);
  assert.equal(state.tasca.history.length,3);
  assert.equal(trimWindow(state.tasca),false);
  assert.deepEqual(snapshot(JSON.parse(JSON.stringify(state))),snapshot(state));
});

test('Categorie: nessuna scelta manuale passa a una spesa indistinguibile quando cambia il numero di copie',async()=>{
  const state={tasca:{...longFlow}};
  const a=booked('2026-03-15','identico');
  await update(feed([a,a]),state,'tasca',now);
  const old=state.tasca.transactions.map(t=>t.localId);
  await readNow(feed([a]),state,'tasca','mock',now);
  const one=state.tasca.transactions[0].localId;
  assert.ok(!old.includes(one));
  await readNow(feed([a,a]),state,'tasca','mock',now);
  assert.ok(state.tasca.transactions.every(t=>t.localId!==one));
});

test('Migrazione: filtro ancorato alla lettura precedente, ID persistenti e pagine incomplete innocue',async()=>{
  const old=d=>({title:'Prima',currency:'EUR',cents:-101,date:d,dateKind:'operazione'});
  const state={bcc:{...longFlow,updatedAt:iso(now),transactions:[
    old('2026-02-28'),old('2026-03-01'),old('2026-03-15'),old('2026-03-31'),old(null)]}};
  assert.equal(trimWindow(state.bcc),true);
  const before=visible(state,'bcc');
  assert.deepEqual(before.map(r=>r.date),['2026-03-01','2026-03-15',null]);
  assert.equal(trimWindow(state.bcc),false);
  assert.deepEqual(visible(state,'bcc'),before);
  await update(feed([booked('2026-03-20','1')]),state,'bcc',now+day);
  assert.deepEqual(visible(state,'bcc').slice(1),[before[0]]);
  const saved=structuredClone(state.bcc);
  const broken=async p=>{
    if(p.endsWith('/balances'))return balances;
    if(p.includes('continuation_key'))throw Error('interruzione simulata');
    return {transactions:[tx],continuation_key:'altra-pagina'};
  };
  await update(broken,state,'bcc',now+60*day);
  assert.equal(state.bcc.status,'error');
  for(const field of ['balance','history','transactions','updatedAt'])assert.deepEqual(state.bcc[field],saved[field]);
  await update(feed([]),state,'bcc',now+61*day);
  assert.equal(state.bcc.transactions.length,0);
  assert.deepEqual(visible(state,'bcc').map(r=>r.date),['2026-03-20','2026-03-01']);
});

test('Giroconto confermato anche se le due finestre scadono in ordine diverso',async()=>{
  for (const order of [['bcc','tr'],['tr','bcc']]) {
    let state={bcc:{...longFlow},tr:{...longFlow,uid:other,iban:ibanTR}};
    const b={...booked('2026-03-01','riferimento-bcc'),remittance_information:['Bonifico']};
    const t={...trCredit,booking_date:b.booking_date,entry_reference:'riferimento-tr'};
    await update(feed([b]),state,'bcc',now);
    await update(feed([t]),state,'tr',now);
    confirmTransfer(state,b.booking_date,-101);
    const before=snapshot(state).accounts.map(a=>a.transactions);
    for (const id of order) {
      state=JSON.parse(JSON.stringify(state));
      await update(feed([]),state,id,now+day);
      assert.equal(state[id].transactions.length,0);
      assert.equal(state[id].history.length,1);
      assert.equal(trimWindow(state[id]),false);
      assert.deepEqual(snapshot(state).accounts.map(a=>a.transactions),before);
      assert.equal(visible(state,id)[0].transfer,'matched');
    }
    assert.doesNotMatch(JSON.stringify(snapshot(state)),/bookingDate|trConfirmed|refHash|history|partyIban|riferimento-|IT00X|description/);
    delete state.bcc.history[0].trConfirmed;
    assert.equal(visible(state,'tr')[0].transfer,'possible');
    confirmTransfer(state,b.booking_date,-101);
    await update(feed([]),state,'tr',now+40*day);
    assert.deepEqual(snapshot(state).accounts.map(a=>a.transactions),before);
  }
});
