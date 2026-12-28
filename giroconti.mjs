// I giorni lavorativi sono numerati da lunedì a venerdì. Sabato e domenica
// condividono l'indice del venerdì. Le festività infrasettimanali non sono note.
function workday({date, bookingDate, cents, currency}) {
  date = bookingDate || date;
  if (!Number.isSafeInteger(cents) || !cents || !/^[A-Z]{3}$/.test(currency) ||
      typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date)) return null;
  const time = Date.parse(date);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== date) return null;
  const days = time / 86400000 + 3; // Il primo gennaio 1970 era un giovedì.
  const weeks = Math.floor(days / 7);
  return weeks * 5 + Math.min(days - 7 * weeks, 4);
}

const cleanIban = value => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();
// I riferimenti IT e DE possono essere spezzati tra più campi della causale.
export const ibanInText = /\b(?:IBAN)?(?:I[\s-]*T(?:[\s-]*\d){2}(?:[\s-]*[A-Z0-9]){23}|D[\s-]*E(?:[\s-]*\d){20}|[A-Z]{2}\d{2}(?:[\s-]*[A-Z0-9]){11,30})\b/gi;
const copy = ({transfer, peer, ...row}) => row;
const key = (currency, cents, day) => [currency, cents, day].join(':');

export function matchTransfers(bcc, tr, iban) {
  const result = {bcc:bcc.map(copy), tr:tr.map(copy)};
  const own = cleanIban(iban);
  const known = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(own);

  // Ogni riga BCC consulta al massimo cinque gruppi, anche con molti importi uguali.
  const groups = new Map();
  for (const row of result.tr) {
    const day = workday(row);
    if (day === null) continue;
    const k = key(row.currency, row.cents, day);
    if (!groups.has(k)) groups.set(k, {rows:[], hits:0});
    groups.get(k).rows.push(row);
  }

  for (const row of result.bcc) {
    const day = workday(row);
    if (day === null) continue;
    const party = cleanIban(row.partyIban);
    if (own && party && own !== party) continue;
    const fields = [row.title, row.description];
    const codes = new Set(fields.flatMap(v=>String(v ?? '').match(ibanInText) || [])
      .map(value=>cleanIban(value.replace(/^IBAN/i,''))));
    const strong = known && (party === own || (codes.size === 1 && codes.has(own)));
    const reference = strong || codes.has(own) || fields.some(v=>/\btrade[\s.-]*republic\b/i.test(v));
    const bankTransfer = !party && !codes.size && fields.some(v=>/\b(?:bonifico|giroconto)\b/i.test(v));
    if (!reference && !bankTransfer) continue;

    let candidates = 0, last;
    for (let d = day - 2; d <= day + 2; d++) {
      const group = groups.get(key(row.currency, -row.cents, d));
      if (!group) continue;
      if (reference) group.hits++;
      candidates += group.rows.length;
      last = group;
    }
    if (!candidates) continue;
    const peer = candidates===1 && last.rows[0];
    const sameDate = peer && (row.bookingDate || row.date)===(peer.bookingDate || peer.date);
    if (!reference) {
      if (!sameDate) continue;
      last.hits++;
    }
    row.transfer = 'possible';
    row.peer = 'tr';
    if (peer && (strong || (row.trConfirmed===true && sameDate))) last.unique = row;
  }

  // Una corrispondenza deve essere univoca anche guardando dal lato TR.
  for (const {rows, hits, unique} of groups.values()) {
    if (!hits) continue;
    const transfer = hits === 1 && unique ? 'matched' : 'possible';
    if (transfer === 'matched') unique.transfer = transfer;
    for (const row of rows) Object.assign(row, {transfer, peer:'bcc'});
  }
  return result;
}
