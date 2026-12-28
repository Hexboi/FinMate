// Il PC conserva finestra AIS e storico. Il telefono riceve solo i campi pubblici dei movimenti.
import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { matchTransfers, ibanInText } from './giroconti.mjs';

export const banks = { bcc:'BCC ravennate forlivese e imolese', tasca:'CartaBCC', tr:'Trade Republic' };
export const routes = {bcc:'/bcc',tasca:'/carte',tr:'/tr'};
export const consentDays = {bcc:179,tasca:179,tr:89};
const iso = ms => new Date(ms).toISOString();
const hour = 3600000;
const day = 24 * hour;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const digest = value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

function check(ok) { if (!ok) throw Error('Risposta AIS non valida'); }

function isTasca(account, suffix) {
  if (account?.cash_account_type !== 'CARD' || !/^\d{4}$/.test(suffix)) return false;
  const ids = [account.account_id?.other?.identification,
    ...(account.all_account_ids ?? []).map(a => a.identification), account.product, account.details, account.name];
  return ids.some(value => String(value).replace(/[\s-]/g,'').match(/[*xX•]{2,}(\d{4})(?!\d)/)?.[1] === suffix);
}

export async function connect(api, state, id, {code, sessionId}, now = Date.now()) {
  check(Object.hasOwn(banks,id) && (code || uuid.test(sessionId)));
  const s = code ? await api('/sessions',{code}) : await api('/sessions/'+sessionId);
  const end = Date.parse(s.access?.valid_until);
  check(s.aspsp?.name === banks[id] && s.aspsp.country === 'IT' && s.psu_type === 'personal' &&
    (code ? !s.status || s.status === 'AUTHORIZED' : s.status === 'AUTHORIZED') && end > now);
  const entries = code ? s.accounts : s.accounts_data;
  check(Array.isArray(entries) && entries.length > 0 && entries.length <= (id === 'tasca' ? 2 : 1));
  const previous = state[id];
  let selected;
  for (const entry of entries) {
    check(uuid.test(entry.uid) && entry.identification_hash);
    if (previous?.hash && entry.identification_hash !== previous.hash) continue;
    const details = code ? entry : await api('/accounts/'+entry.uid+'/details');
    check(!details.uid || details.uid === entry.uid);
    if (id === 'tasca' ? isTasca(details,state.suffix) : details.cash_account_type === 'CACC') {
      check(!selected);
      selected = entry;
      if (id === 'tr') {
        check((!details.currency || details.currency === 'EUR') &&
          (!details.product || details.product === 'CHECKING_ACCOUNT'));
        const value = details.account_id?.iban || details.all_account_ids?.find(a=>a.scheme_name==='IBAN')?.identification;
        const iban = String(value || '').replace(/[\s-]/g,'').toUpperCase();
        selected = {...entry, iban:/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban) ? iban : null};
      }
    }
  }
  check(selected);
  // L’IBAN utile all’abbinamento non lascia l’archivio privato del PC.
  state[id] = {...previous, ...(id==='tr'?{iban:selected.iban ?? (previous?.hash===selected.identification_hash ? previous.iban : null)}:{}),
    uid:selected.uid, hash:selected.identification_hash, validUntil:iso(end),
    status:'waiting', nextAt:iso(Math.max(now, previous?.blockedUntil || 0))};
}

function money(value) {
  // I rapporti configurati sono in EUR. Evita conversioni e arrotondamenti taciti.
  const parts = /^(-?)(\d+)(?:\.(\d{1,2})0*)?$/.exec(String(value?.amount));
  check(value?.currency === 'EUR' && parts);
  const cents = Number(parts[2] + (parts[3] || '').padEnd(2,'0')) * (parts[1] ? -1 : 1);
  check(Number.isSafeInteger(cents));
  return {cents,currency:'EUR'};
}

function date(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && iso(Date.parse(value)).startsWith(value) ? value : null;
}

function transaction(t,id) {
  check(t.status === 'BOOK' && ['CRDT','DBIT'].includes(t.credit_debit_indicator));
  const m = money(t.transaction_amount);
  const debit = t.credit_debit_indicator === 'DBIT';
  const op = date(t.transaction_date), book = date(t.booking_date), val = date(t.value_date);
  const remittance = [t.remittance_information].flat().filter(x => typeof x === 'string').join(' ').trim();
  const who = (debit ? t.creditor : t.debtor)?.name;
  const title = String(who || remittance || t.bank_transaction_code?.description || (debit?'Addebito':'Accredito'))
    .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,1000);
  const info = id==='bcc' ? {
    partyIban:(debit?t.creditor_account:t.debtor_account)?.iban || null,
    description:remittance.slice(0,1000)
  } : {};
  // transaction_id cambia tra letture ed è utile solo per richiedere dettagli.
  // Il secondo posto nullo mantiene i digest già salvati senza quel campo.
  const refs=[t.entry_reference,null,t.end_to_end_id,
    (debit?t.creditor_account:t.debtor_account)?.iban,remittance];
  info.refHash=refs.some(Boolean)?digest(refs):null;
  if (t.transaction_id) {
    refs[1]=t.transaction_id;
    info.previousHash=digest(refs);
  }
  return {...m,...info,cents:Math.abs(m.cents)*(debit?-1:1), date:op || book || val, bookingDate:book,
    dateKind:op?'operazione':book?'contabile':val?'valuta':null,title};
}

function selectBalance(balances,id) {
  check(Array.isArray(balances));
  const rows=balances.filter(b=>b.balance_amount?.currency==='EUR');
  if (id==='tr') {
    // OTHR è generico. Solo l'etichetta della banca distingue disponibile e contabile.
    for (const kind of ['AVAILABLE','CURRENT']) {
      const match=rows.filter(b=>b.balance_type==='OTHR' &&
        [kind,'Balance of type "'+kind+'"'].includes(b.name?.trim()));
      check(match.length<=1);
      if (match.length) return {...match[0],balance_type:'TR_'+kind};
      const standard = kind==='AVAILABLE'?['ITAV','CLAV']:['ITBD','CLBD'];
      for (const key of standard) {
        const list=rows.filter(b=>b.balance_type===key);
        check(list.length<=1);
        if (list.length) return list[0];
      }
    }
    throw Error('Saldo Trade Republic non riconosciuto');
  }
  const kinds = id==='bcc' ? ['ITAV','CLAV','CLBD','ITBD'] : ['FWAV','ITAV','CLAV','CLBD'];
  return kinds.map(k=>rows.find(b=>b.balance_type===k)).find(Boolean);
}

// Enable Banking definisce entrambe le date come inclusive in UTC.
function period(now) {
  return {from:iso(now-29*day).slice(0,10),to:iso(now).slice(0,10)};
}

const records = item=>[...(item?.transactions || []),...(item?.history || [])];
const posted = row=>row.bookingDate || row.date;

// Ogni copia si verifica contro il periodo della SUA lettura, anche dopo mesi di inattività.
function windowRows(item) {
  const rows=item.transactions || [];
  if (!rows.length || !item.updatedAt) return rows;
  const {from,to} = period(Date.parse(item.updatedAt));
  return rows.filter(t=>{
    const d = posted(t);
    return !d || (d>=from && d<=to);
  });
}

// Migrazione al primo avvio. Il chiamante salva la copia cifrata solo se cambia.
export function trimWindow(item) {
  if (!item) return false;
  const rows=windowRows(item);
  let changed=rows.length!==(item.transactions?.length || 0);
  if (changed) item.transactions=rows;
  for (const row of records(item)) {
    if (row.localId) continue;
    row.localId=randomUUID();
    changed=true;
  }
  return changed;
}

// Il digest della coppia resta sul PC. Una riga sostituita perde la conferma.
// Nella versione 1.1 TR salvava la data contabile soltanto in date.
const leg = r=>JSON.stringify([r.bookingDate ?? (r.dateKind==='contabile'?r.date:null),
  r.date,r.dateKind,r.currency,r.cents,r.title,r.description,r.partyIban]);

// La lettura completa sostituisce il suo intervallo. Solo le righe datate già verificate
// che ne restano fuori entrano nello storico. Le righe senza data vivono nell'ultima lettura.
function rollHistory(item,data) {
  const {from,to}=period(Date.parse(data.updatedAt));
  const ids=new Map();
  data.history=[];
  for (const row of [...windowRows(item),...(item.history || [])]) {
    const d=posted(row);
    if (d && (d<from || d>to)) {
      data.history.push(row.localId?row:{...row,localId:randomUUID()});
    } else if (row.localId) {
      const k=leg(row)+(row.refHash ?? '');
      if (!ids.has(k)) ids.set(k,[]);
      ids.get(k).push(row.localId);
    }
  }
  // Un ID per occorrenza. I vecchi estratti TASCA erano privi di refHash.
  for (const group of ids.values()) group.reverse();
  data.transactions=windowRows(data);
  // Se cambia il numero di copie indistinguibili, una categoria manuale non può
  // essere attribuita in sicurezza a una di esse. Conserviamo le regole per nome.
  const candidates=data.transactions.map(row=>{
    const k=leg(row);
    return ids.get(k+(row.refHash ?? '')) ||
      (row.previousHash && ids.get(k+row.previousHash)) || ids.get(k);
  });
  const counts=new Map();
  for(const list of candidates) if(list) counts.set(list,(counts.get(list)||0)+1);
  for(const [list,count] of counts) if(list.length!==count) list.length=0;
  data.transactions.forEach((row,i)=>{row.localId=candidates[i]?.pop() || randomUUID();});
}

const proof = (b,t)=>digest([leg(b),b.refHash,leg(t),t.refHash]);
const key = (r,sign=1)=>[r.bookingDate || r.date,r.currency,sign*r.cents].join(':');
function unique(rows,sign) {
  const index=new Map();
  for (const row of rows) {
    const k=key(row,sign);
    index.set(k,index.has(k)?null:row);
  }
  return index;
}

// Senza aggiornamento restituisce i soli flag verificati per matchTransfers.
function confirmedBcc(state,id,incoming) {
  const bcc=records(state.bcc), rows=id==='bcc'?incoming:bcc;
  if (!bcc.some(r=>r.trConfirmed)) return rows;
  const original=unique(bcc,1), peers=unique(records(state.tr),-1);
  const changes=id && unique(incoming,id==='bcc'?1:-1);
  return rows.map(row=>{
    const k=key(row), b=original.get(k), t=peers.get(k);
    if (!b?.trConfirmed && !row.trConfirmed) return row;
    const {trConfirmed,...clean}=row;
    if (!b?.trConfirmed || !t || b.currency!=='EUR' || !date(b.bookingDate || b.date)) return clean;
    if (b.trConfirmed===true) {
      // La vecchia copia TR conteneva solo importo, valuta, date e titolo generico.
      if (t.title!==(t.cents>0?'Accredito':'Addebito') ||
          Object.keys(t).some(k=>!['cents','currency','date','bookingDate','dateKind','title','localId'].includes(k))) return clean;
    } else if (b.trConfirmed!==proof(b,t)) return clean;
    if (!id) return {...clean,trConfirmed:true};
    const prev=id==='bcc'?b:t, next=changes.get(k);
    // La prima lettura aggiunge il digest dei riferimenti assenti nella vecchia copia.
    if (!next || leg(prev)!==leg(next) ||
        (prev.refHash!==undefined && prev.refHash!==next.refHash && prev.refHash!==next.previousHash)) return clean;
    return {...clean,trConfirmed:proof(row,id==='tr'?next:t)};
  });
}

function prepare(state,id,data) {
  rollHistory(state[id],data);
  if (id!=='tasca' && state.bcc?.transactions) {
    // I due lati possono trovarsi in finestre diverse o uno solo nello storico.
    const target=id==='bcc'?data:state.bcc;
    const rows=confirmedBcc(state,id,records(data));
    const n=target.transactions.length;
    target.transactions=rows.slice(0,n);
    target.history=rows.slice(n);
  }
  for (const row of data.transactions) delete row.previousHash;
}

export function confirmTransfer(state, day, cents) {
  check(date(day) && Number.isSafeInteger(cents) && cents!==0);
  const bcc=records(state.bcc), tr=records(state.tr);
  const hits=(records,amount)=>records.filter(r=>
    (r.bookingDate || r.date)===day && r.currency==='EUR' && r.cents===amount);
  const rows=hits(bcc,cents), peers=hits(tr,-cents);
  check(rows.length===1 && peers.length===1);
  const trial=bcc.map(r=>r===rows[0]?{...r,trConfirmed:true}:r);
  const result=matchTransfers(trial,tr,state.tr.iban);
  check(result.bcc[bcc.indexOf(rows[0])].transfer==='matched' &&
        result.tr[tr.indexOf(peers[0])].transfer==='matched');
  rows[0].trConfirmed=proof(rows[0],peers[0]);
}

async function download(api, id, item, now) {
  const {uid}=item;
  check(uuid.test(uid));
  const base = '/accounts/'+uid;
  const {balances} = await api(base+'/balances');
  const b = selectBalance(balances,id);
  check(b);
  const balance = {...money(b.balance_amount), type:b.balance_type, date:date(b.reference_date)};
  const {from,to} = period(now);
  const path = base+'/transactions?date_from='+from+'&date_to='+to+'&transaction_status=BOOK';
  const rows = [], references = new Map();
  let more='';
  for (let page=0;page<20;page++) {
    const {transactions,continuation_key:key} = await api(path+more);
    check(Array.isArray(transactions));
    for (const t of transactions) {
      if (t.status==='PDNG') continue;
      // L'entry_reference è per conto, ma alcune banche riutilizzano lo stesso valore.
      // Conserva l'intero gruppo se cambia un campo o se l'ID si ripete nella stessa pagina.
      const ref=t.entry_reference;
      let prior;
      if (typeof ref==='string' && ref.trim() && !/^(?:notprovided|n\/?a|null|unknown|-+|0+)$/i.test(ref.trim())) {
        prior=references.get(ref);
        if (!prior) references.set(ref,{page,t});
        else {
          prior.ambiguous ||= prior.page===page || !isDeepStrictEqual(prior.t,t);
          prior.page=page;
        }
      }
      rows.push({row:transaction(t,id),prior});
    }
    if (key == null || key === '') {
      const complete=rows.filter(r=>!r.prior || r.prior.ambiguous).map(r=>r.row);
      return {balance,transactions:complete,updatedAt:iso(now)};
    }
    check(typeof key === 'string');
    more = '&continuation_key='+encodeURIComponent(key);
  }
  throw Error('Pagine incomplete');
}

// Solo per una richiesta diretta del titolare. Mantieni separati gli orari automatici.
export async function readNow(api,state,id,browserAgent,now = Date.now()) {
  const item=state[id];
  check(['bcc','tasca'].includes(id) && typeof browserAgent==='string' && browserAgent.length>0);
  if (!item?.uid || item.status==='expired' || !(Date.parse(item.validUntil)>now)) return 'expired';
  try {
    const data=await download(path=>api(path,undefined,browserAgent),id,item,now);
    prepare(state,id,data);
    Object.assign(item,data,{status:'ok'});
    if (Date.parse(item.nextAt)<=now) item.nextAt=iso(now+day);
    return 'ok';
  } catch(e) {
    return e.status===429?'limited':e.code==='PSU_HEADER_NOT_PROVIDED'?'headers':'error';
  }
}

export async function update(api,state,id,now = Date.now()) {
  const item=state[id];
  if (!item?.uid || item.status==='expired') return false;
  if (Date.parse(item.validUntil)<=now) {
    item.status='expired';
    item.nextAt=null;
    return true;
  }
  if (Date.parse(item.nextAt)>now) return false;
  try {
    const data=await download(api,id,item,now);
    prepare(state,id,data);
    Object.assign(item,data,{status:'ok',nextAt:iso(now+day),blockedUntil:0});
  } catch (e) {
    const revoked=['EXPIRED_SESSION','REVOKED_SESSION','INVALID_SESSION','CLOSED_SESSION'].includes(e.code);
    item.status=revoked?'expired':e.status===429?'limited':'error';
    item.blockedUntil=revoked?0:now+6*hour;
    item.nextAt=revoked?null:iso(item.blockedUntil);
  }
  return true;
}

// Confronta il testo originale sul PC. Oscura prima di tagliare il titolo per Android.
export function snapshot(state) {
  const pairs = matchTransfers(confirmedBcc(state),records(state.tr),state.tr?.iban);
  return {accounts:Object.keys(banks).map(id=>{
    const {balance=null,status='unlinked',updatedAt=null,validUntil=null,nextAt=null}=state[id]||{};
    const rows = (pairs[id] || records(state[id])).map(({localId,cents,currency,date,dateKind,title,transfer,peer})=>({
      localId,cents,currency,date,dateKind,transfer,peer,title:title.replace(ibanInText,'[IBAN]').slice(0,200)
    }));
    return {id,balance,transactions:rows,status,updatedAt,validUntil,nextAt};
  })};
}
