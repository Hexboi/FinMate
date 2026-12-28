import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {snapshot, update} from '../sync.mjs';
import {createDecipheriv, createHash, createHmac} from 'node:crypto';
import {prepareLedger, ledgerReport, stageLedger, MigrationError} from '../migration.mjs';
import {makeFixture} from './migration-fixture.mjs';

const {state, fresh, now} = await makeFixture();

test('Verifica locale con soli conteggi e controllo della conferma', () => {
  const original=structuredClone(state);
  assert.deepEqual(ledgerReport(state),{accounts:3,balances:3,rows:7,history:3,confirmed:1});
  assert.deepEqual(state,original);
  const marked=original.bcc.history.find(t=>t.trConfirmed);
  marked.trConfirmed='0'.repeat(64);
  assert.throws(()=>ledgerReport(original),/Archivio dei movimenti/);
});

test('Trasferisce solo il registro, senza condividere riferimenti con il PC', () => {
  const input = structuredClone(state);
  const marker = 'solo-prova-da-scartare';
  Object.assign(input,{credentials:marker, appId:marker, pairing:marker});
  Object.assign(input.bcc,{session:marker, token:marker, iban:marker});
  input.bcc.balance.privateKey = marker;
  input.bcc.history[0].url = marker;
  Object.assign(input.tasca.transactions[0],{description:marker, partyIban:marker, trConfirmed:marker});
  const original = structuredClone(input);
  const bundle = prepareLedger(input);
  assert.deepEqual(input,original);
  assert.equal(bundle.format,'finmate-ledger');
  assert.equal(bundle.version,1);
  assert.deepEqual(Object.keys(bundle.accounts),['bcc','tasca','tr']);
  assert.ok(!JSON.stringify(bundle).includes(marker));
  for (const [id,a] of Object.entries(bundle.accounts)) {
    const {hash,updatedAt,balance,transactions,history} = state[id];
    assert.deepEqual(a,{hash,updatedAt,balance,transactions,history,...(id==='tr'?{iban:state.tr.iban}:{})});
  }
  bundle.accounts.bcc.balance.cents = 0;
  bundle.accounts.bcc.history[0].title = 'Modificato';
  assert.deepEqual(input,original);
});

async function firstReading() {
  const migrated = JSON.parse(JSON.stringify(prepareLedger(state))).accounts;
  for (const [id,a] of Object.entries(migrated)) {
    Object.assign(a,{uid:'a'+state[id].uid.slice(1), validUntil:'2026-03-01T00:00:00Z'});
    const api = async path => path.endsWith('/balances')
      ? {balances:fresh[id].balances} : {transactions:fresh[id].transactions};
    assert.ok(await update(api,migrated,id,now));
    assert.equal(a.status,'ok');
    assert.equal(a.updatedAt,new Date(now).toISOString());
  }
  return migrated;
}

test('Il primo aggiornamento conserva storico, giroconto confermato e le due spese uguali', async () => {
  const before = snapshot(state).accounts;
  const migrated = await firstReading();
  assert.equal(migrated.bcc.history.length,2);
  assert.match(migrated.bcc.history[0].trConfirmed,/^[a-f0-9]{64}$/);
  const rows = before.flatMap(a=>a.transactions);
  assert.equal(new Set(rows.map(t=>t.localId)).size,7);
  assert.deepEqual(rows.filter(t=>t.transfer==='matched').map(t=>[t.cents,t.peer]),[[-5400,'tr'],[5400,'bcc']]);
  assert.equal(rows.filter(t=>t.title==='Chiosco Roma' && t.cents===-1000).length,2);
  const visible = accounts => accounts.map(({id,balance,transactions})=>({id,balance,transactions}));
  assert.deepEqual(visible(snapshot(migrated).accounts),visible(before));
});

test('Il documento manuale 2.0 riaggancia categorie, regole, preferenze e contanti dopo la prima lettura', async () => {
  const scripts = ['manual','categories','preferences','transfers','stats'].map(name=>
    readFileSync(new URL('../android/'+name+'.js',import.meta.url),'utf8'));
  const {Manual,Categories,Preferences,Transfers,Stats} = runInNewContext(
    scripts.join('\n')+'\n;({Manual,Categories,Preferences,Transfers,Stats})',{L:text=>text});
  const banks = snapshot(state).accounts;
  const rows = (accounts,id) => accounts.find(a=>a.id===id).transactions;
  const [first,second] = rows(banks,'tasca');
  const debit = rows(banks,'bcc').find(t=>t.title==='Prelievo di prova');
  const preferences = {...Preferences.get(), theme:'dark', privateStart:true, wallet:'cash'};
  let data = Manual.setOpening(Manual.empty(),'cash',2500);
  data = Categories.assign({...data,preferences},'tasca',first,'food','Caffetteria',true);
  data = Transfers.counterpart(data,[...banks,...Manual.accounts(data)],'bcc',debit,'cash');

  // Il backup dei portafogli e la migrazione bancaria restano separati.
  const saved = JSON.parse(JSON.stringify(data));
  Categories.validate(saved.categories,saved.entries);
  Transfers.validate(saved.links,saved.entries);
  assert.deepEqual(structuredClone(Preferences.get(saved)),structuredClone(preferences));
  const updated = snapshot(await firstReading()).accounts;
  const accounts = Transfers.apply(saved,[...updated,...Manual.accounts(saved)]);
  for (const [original,source] of [[first,'manual'],[second,'rule']]) {
    const row = rows(accounts,'tasca').find(t=>t.localId===original.localId);
    const category = Categories.get(saved,'tasca',row);
    assert.deepEqual([category.id,category.sub,category.source],['food','Caffetteria',source]);
  }
  const transfer = rows(accounts,'bcc').find(t=>t.localId===debit.localId);
  const cash = accounts.find(a=>a.id==='cash');
  assert.equal(cash.balance.cents,3500);
  assert.equal(cash.transactions.length,1);
  assert.equal(cash.transactions[0].manualId,saved.entries[0].id);
  for (const [leg,peer] of [[transfer,'cash'],[cash.transactions[0],'bcc']]) {
    assert.ok(leg.linked && !leg.staleLink && leg.transfer==='matched' && leg.peer===peer);
  }
  const month = Stats.month(accounts,saved,'2026-02');
  assert.deepEqual([month.income,month.expenses,month.savings],[120000,2000,118000]);
});

test('Accetta lo storico assente della 2.0 solo come elenco vuoto', () => {
  const input=structuredClone(state);
  delete input.tasca.history;
  assert.deepEqual(prepareLedger(input).accounts.tasca.history,[]);
  assert.equal(ledgerReport(input).rows,7);
  input.tasca.history=null;
  assert.throws(()=>prepareLedger(input),/storico/);
  delete input.tasca.transactions;
  assert.throws(()=>prepareLedger(input),/movimenti recenti/);
});

test('Preserva lo zero e i campi facoltativi dei vecchi estratti', () => {
  const input = structuredClone(state);
  input.bcc.balance.cents = 0;
  delete input.bcc.balance.date;
  delete input.tasca.transactions[0].refHash;
  delete input.tr.history[0].bookingDate;
  delete input.tr.history[0].refHash;
  input.bcc.history[0].trConfirmed = true;
  const {accounts} = prepareLedger(input);
  assert.deepEqual(accounts.bcc.balance,{currency:'EUR',cents:0,type:'ITAV'});
  assert.equal(accounts.bcc.history[0].trConfirmed,true);
  assert.ok(!Object.hasOwn(accounts.tasca.transactions[0],'refHash'));
  assert.ok(!Object.hasOwn(accounts.tr.history[0],'bookingDate'));
});

test('Rifiuta identità ambigue, date, importi e riferimenti incoerenti', () => {
  for (const change of [
    s=>delete s.tr, s=>delete s.bcc.hash, s=>s.tr.hash=s.tasca.hash,
    s=>delete s.tasca.transactions[0].localId, s=>s.tr.history[0].localId=s.bcc.transactions[0].localId,
    s=>s.bcc.updatedAt='2026-02-31T14:00:00.000Z', s=>s.tasca.balance.type='TR_AVAILABLE',
    s=>s.bcc.balance.cents=0.5, s=>s.tr.balance.currency='USD', s=>s.tr.iban='invalido',
    s=>s.bcc.history[0].trConfirmed='no', s=>s.tasca.transactions[0].refHash={},
    s=>s.bcc.transactions[0].date='2026-02-30', s=>s.bcc.transactions[0].dateKind='valuta',
    s=>s.bcc.history.push(s.bcc.transactions.pop()), s=>s.tr.transactions.push(s.tr.history.pop()),
    s=>s.bcc.history[0].title={}, s=>s.bcc.history[0].description={},
    s=>s.bcc.transactions[0].cents=Number.MAX_SAFE_INTEGER+1
  ]) {
    const input = structuredClone(state);
    change(input);
    assert.throws(()=>prepareLedger(input),/Archivio dei movimenti/);
  }
});

// Ricevente USB simulato. Nessuna chiamata a dispositivi, DPAPI, chiavi o servizi.
const sha = value => createHash('sha256').update(value).digest('hex');
function phoneFixture() {
  const input = structuredClone(state);
  input.phone = sha('seriale-fittizio');
  input.apk = sha('vecchia versione');
  input.wifi = {token:sha('abbinamento di prova'),fingerprint:sha('certificato di prova')};
  input.bcc.session = 'sessione-da-non-trasmettere';
  input.appId = 'identificativo-da-non-trasmettere';
  const snapshotDigest = sha(JSON.stringify(snapshot(input)));
  const {token,fingerprint} = input.wifi;
  const nonce = sha('solo una volta');
  const context = ['finmate-ledger-v1',nonce,snapshotDigest,fingerprint].join(' ');
  const mac = text => createHmac('sha256',token).update(text).digest('hex');
  const responses = {
    status:snapshotDigest,
    'ledger-challenge':nonce+'.'+mac('hello '+context),
    'ledger-receipt':''
  };
  const writes = [];
  const usb = {
    device:()=>sha('seriale-fittizio'),
    verify:()=>true,
    read:path=>responses[path],
    write(path,wire) {
      writes.push(path);
      assert.equal(path,'ledger');
      assert.ok(Buffer.isBuffer(wire));
      assert.match(wire.toString('latin1'),/^[a-zA-Z0-9+/]+={0,2}$/);
      wire=Buffer.from(wire.toString('ascii'),'base64');
      const key = Buffer.from(mac('key '+context),'hex');
      const aes = createDecipheriv('aes-256-gcm',key,wire.subarray(0,12));
      aes.setAAD(Buffer.from(context));
      aes.setAuthTag(wire.subarray(-16));
      const plain = Buffer.concat([aes.update(wire.subarray(12,-16)),aes.final()]);
      assert.deepEqual(JSON.parse(plain),prepareLedger(input));
      for (const secret of [input.bcc.uid,input.bcc.session,input.appId,token]) assert.ok(!plain.includes(secret));
      responses['ledger-receipt'] = mac('ready '+context+' '+sha(plain));
    }
  };
  return {input,usb,responses,writes};
}

test('Prepara il solo registro via USB autenticata e conserva la sorgente PC', () => {
  const {input,usb,writes} = phoneFixture();
  const original = structuredClone(input);
  assert.deepEqual(stageLedger(input,usb),ledgerReport(original));
  assert.deepEqual(input,original);
  assert.deepEqual(writes,['ledger']);
});

test('Prima di inviare verifica telefono, firma e APK, pairing, digest e autenticità della richiesta', () => {
  for (const change of [
    f=>delete f.input.wifi, f=>delete f.input.phone,
    f=>f.usb.device=()=>sha('altro'), f=>f.usb.verify=()=>false,
    f=>f.responses.status=sha('copia vecchia'),
    f=>f.input.wifi.token=sha('nuovo abbinamento'),
    f=>f.input.wifi.fingerprint=sha('altro certificato'),
    f=>f.responses['ledger-challenge']='',
    f=>f.responses['ledger-challenge']=sha('sostituito')+f.responses['ledger-challenge'].slice(64)
  ]) {
    const f = phoneFixture();
    change(f);
    assert.throws(()=>stageLedger(f.input,f.usb),MigrationError);
    assert.deepEqual(f.writes,[]);
  }
});

test('Rifiuta un payload alterato, una ricevuta estranea o una copia cambiata nel frattempo', () => {
  for (const failure of ['payload','receipt','snapshot']) {
    const {input,usb,responses,writes} = phoneFixture();
    const receive = usb.write;
    usb.write = (path,wire) => {
      if (failure==='payload') {
        wire[12] ^= 1;
        assert.throws(()=>receive(path,wire));
        return;
      }
      receive(path,wire);
      if (failure==='receipt') responses['ledger-receipt'] = sha('ricevuta diversa');
      else responses.status = sha('copia aggiornata');
    };
    assert.throws(()=>stageLedger(input,usb),MigrationError);
    assert.deepEqual(writes,['ledger']);
  }
});
