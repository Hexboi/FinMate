import {confirmTransfer, snapshot, update} from '../sync.mjs';
import {prepareLedger} from '../migration.mjs';

const amount = value => ({currency:'EUR', amount:value});
const tx = (booking_date, title, ref, value='10.00', credit=false) => ({
  booking_date, status:'BOOK', entry_reference:ref, transaction_amount:amount(value),
  credit_debit_indicator:credit ? 'CRDT' : 'DBIT', remittance_information:title ? [title] : []
});
const page = (balance_type, transactions) => ({
  balances:[{balance_type, name:balance_type === 'OTHR' ? 'AVAILABLE' : 'Disponibile',
    balance_amount:amount('55.00')}],
  transactions
});

export async function makeFixture() {
  const state = {};
  const ids = ['bcc','tasca','tr'];
  for (const [i,id] of ids.entries()) state[id] = {
    uid:'00000000-0000-4000-8000-00000000000'+(i+1), hash:'mock-'+id, validUntil:'2030-01-01T00:00:00Z'
  };
  state.tr.iban = 'IT72H0000000000MOCK00000003';
  const january = '2026-01-02', february = '2026-02-05';
  const old = {
    bcc:page('ITAV',[tx(january,'Bonifico','B','54.00'),tx(january,'Storico verificato','A')]),
    tasca:page('FWAV',[]),
    tr:page('OTHR',[tx(january,'','T','54.00',true)])
  };
  const fresh = {
    bcc:page('ITAV',[tx(february,'Stipendio','R0','1200.00',true),tx(february,'Prelievo di prova','R1')]),
    tasca:page('FWAV',[tx(february,'Chiosco Roma','S1'),tx(february,'Chiosco Roma','S2')]),
    tr:page('OTHR',[])
  };
  async function read(pages, day) {
    for (const id of ids) {
      const api = async path => path.endsWith('/balances')
        ? {balances:pages[id].balances} : {transactions:pages[id].transactions};
      await update(api,state,id,Date.parse(day+'T14:00:00Z'));
      if (state[id].status !== 'ok') throw Error('Lettura di prova non completata');
    }
  }
  await read(old,'2026-01-03');
  confirmTransfer(state,january,-5400);
  await read(fresh,'2026-02-06');
  return {state, fresh, now:Date.parse('2026-02-07T14:00:00Z')};
}

if (import.meta.main) {
  const {state, fresh, now} = await makeFixture();
  console.log(JSON.stringify({bundle:prepareLedger(state), snapshot20:snapshot(state), fresh, now}));
}
