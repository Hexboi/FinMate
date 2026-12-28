import {isDeepStrictEqual} from 'node:util';
import {createCipheriv, createHash, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {snapshot} from './sync.mjs';

// Passano solo i dati del registro, senza riferimenti alle sessioni del PC.
const types = {
  bcc: ['ITAV','CLAV','CLBD','ITBD'],
  tasca: ['FWAV','ITAV','CLAV','CLBD'],
  tr: ['TR_AVAILABLE','TR_CURRENT','ITAV','CLAV','ITBD','CLBD']
};
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export class MigrationError extends Error {}

function check(ok,field) {
  if (!ok) throw new MigrationError('Archivio dei movimenti non valido per la migrazione ('+field+').');
}

function date(value) {
  if (value === null) return;
  check(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value,'data');
}

function amount(item) {
  check(item?.currency === 'EUR' && Number.isSafeInteger(item.cents),'importo o valuta');
  return {cents:item.cents, currency:'EUR'};
}

function movement(row, id, ids) {
  const {localId, date:day, dateKind, title} = row;
  check(typeof localId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(localId) && !ids.has(localId),'identificativo locale');
  ids.add(localId);
  date(day);
  check(day === null ? dateKind === null : ['operazione','contabile','valuta'].includes(dateKind),'tipo di data');
  check(typeof title === 'string' && title.length > 0 && title.length <= 1000,'titolo');
  const out = {localId, ...amount(row), date:day, dateKind, title};
  if (Object.hasOwn(row,'bookingDate')) {
    date(row.bookingDate);
    if (dateKind !== 'operazione') check(row.bookingDate === (dateKind === 'contabile' ? day : null),'data contabile');
    out.bookingDate = row.bookingDate;
  }
  // L'assenza del digest nelle vecchie righe è distinta da un digest nullo.
  if (Object.hasOwn(row,'refHash')) {
    check(row.refHash === null || digest(row.refHash),'riferimento movimento');
    out.refHash = row.refHash;
  }
  if (id === 'bcc') {
    if (Object.hasOwn(row,'description')) {
      check(typeof row.description === 'string' && row.description.length <= 1000,'descrizione');
      out.description = row.description;
    }
    if (Object.hasOwn(row,'partyIban')) {
      check(row.partyIban === null || (typeof row.partyIban === 'string' && row.partyIban.length <= 80),'riferimento controparte');
      out.partyIban = row.partyIban;
    }
    if (Object.hasOwn(row,'trConfirmed')) {
      check(row.trConfirmed === true || digest(row.trConfirmed),'conferma giroconto');
      out.trConfirmed = row.trConfirmed;
    }
  }
  return out;
}

export function prepareLedger(state) {
  const accounts = {}, ids = new Set(), hashes = new Set();
  for (const id of Object.keys(types)) {
    const item = state?.[id];
    check(item && Array.isArray(item.transactions),'movimenti recenti');
    // Le versioni precedenti omettevano lo storico finché era vuoto.
    const history=Object.hasOwn(item,'history')?item.history:[];
    check(Array.isArray(history),'storico');
    const {hash, updatedAt, balance} = item;
    check(typeof hash === 'string' && hash.length <= 4096 && hash.length > 0 &&
      !/[\s\x00-\x1f\x7f]/.test(hash) && !hashes.has(hash),'identità del conto');
    hashes.add(hash);
    const at = Date.parse(updatedAt);
    check(typeof updatedAt === 'string' && updatedAt.length === 24 && Number.isFinite(at) &&
      new Date(at).toISOString() === updatedAt,'ultimo aggiornamento');
    check(types[id].includes(balance?.type),'tipo di saldo');
    const saldo = {...amount(balance), type:balance.type};
    if (Object.hasOwn(balance,'date')) {
      date(balance.date);
      saldo.date = balance.date;
    }
    const from = new Date(at - 29 * 86400000).toISOString().slice(0,10), to = updatedAt.slice(0,10);
    const copy = (rows, historical) => rows.map(row => {
      const out = movement(row,id,ids);
      const posted = out.bookingDate || out.date;
      check(historical ? posted && posted < from : !posted || (posted >= from && posted <= to),'posizione nello storico');
      return out;
    });
    const account = {hash, updatedAt, balance:saldo,
      transactions:copy(item.transactions,false), history:copy(history,true)};
    if (id === 'tr' && Object.hasOwn(item,'iban')) {
      check(item.iban === null || (typeof item.iban === 'string' && /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(item.iban)),'riferimento del conto');
      account.iban = item.iban;
    }
    accounts[id] = account;
  }
  return {format:'finmate-ledger', version:1, accounts};
}

// Verifica locale senza scrivere l'archivio. Al chiamante arrivano soltanto conteggi.
function checkedLedger(state) {
  const bundle=prepareLedger(state);
  const bytes=JSON.stringify(bundle);
  check(Buffer.byteLength(bytes)<=16*1024*1024,'dimensione');
  const {accounts}=JSON.parse(bytes);
  const visible=data=>snapshot(data).accounts.map(({id,balance,updatedAt,transactions})=>
    ({id,balance,updatedAt,transactions}));
  const next=visible(accounts);
  check(isDeepStrictEqual(visible(state),next),'differenza rispetto alla copia 2.0');
  const confirmed=[...accounts.bcc.transactions,...accounts.bcc.history].filter(t=>t.trConfirmed);
  const paired=new Set(next.find(a=>a.id==='bcc').transactions
    .filter(t=>t.transfer==='matched' && t.peer==='tr').map(t=>t.localId));
  check(confirmed.every(t=>paired.has(t.localId)),'abbinamento del giroconto');
  const report={accounts:next.length, balances:next.filter(a=>a.balance).length,
    rows:next.reduce((n,a)=>n+a.transactions.length,0),
    history:next.reduce((n,a)=>n+accounts[a.id].history.length,0), confirmed:confirmed.length};
  return {report,bytes};
}

export function ledgerReport(state) {
  return checkedLedger(state).report;
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function requireStage(ok, message) {
  if (!ok) throw new MigrationError(message);
}

// Trasporto sincrono separato dai dati. I test possono simulare USB in memoria.
export function stageLedger(state, {device,verify,read,write}) {
  const {bytes,report} = checkedLedger(state);
  const {token,fingerprint} = state.wifi || {};
  requireStage(digest(token) && digest(fingerprint),'Serve l’abbinamento Wi-Fi esistente. La rete può essere spenta.');
  requireStage(digest(state.phone) && device() === state.phone,'Telefono USB diverso da quello abbinato.');
  requireStage(verify() === true,'Versione o firma dell’app non confermata.');
  const expected = sha(JSON.stringify(snapshot(state)));
  requireStage(read('status') === expected,'Copia Android diversa. Sincronizza dal PC prima di riprovare.');

  // L’abbinamento autentica il telefono prima dell’invio e la conferma successiva.
  const challenge = read('ledger-challenge');
  const match = /^([0-9a-f]{64})\.([0-9a-f]{64})$/.exec(challenge);
  const mac = text => createHmac('sha256',token).update(text).digest();
  const valid = (value,text) => digest(value) && timingSafeEqual(Buffer.from(value,'hex'),mac(text));
  const context = 'finmate-ledger-v1 '+match?.[1]+' '+expected+' '+fingerprint;
  requireStage(match && valid(match[2],'hello '+context),'Abbinamento o copia Android non confermati.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',mac('key '+context),iv);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]);
  // Solo ASCII sul canale stdin di adb, anche su Windows.
  write('ledger',Buffer.from(ciphertext.toString('base64'),'ascii'));
  const ack=read('ledger-receipt');
  if (['REQUEST','INPUT','PAIRING','ENVELOPE','DECODE','FORMAT','STAGE'].includes(ack))
    throw new MigrationError('Registro non acquisito dal telefono ('+ack+'). La sorgente attiva rimane invariata.');
  requireStage(valid(ack,'ready '+context+' '+sha(bytes)),
    'Preparazione non confermata dal telefono. La sorgente attiva rimane invariata.');
  requireStage(read('status') === expected,'La copia Android è cambiata durante la preparazione. Ripeti il controllo.');
  return report;
}
