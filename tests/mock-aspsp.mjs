// node tests/mock-aspsp.mjs [bcc|tasca|tr] — solo dati sintetici per Mock ASPSP.
const [filter, ...extra] = process.argv.slice(2)
const ids = ['bcc', 'tasca', 'tr']
if (extra.length || filter !== undefined && !ids.includes(filter)) {
  throw new Error('Uso: node tests/mock-aspsp.mjs [bcc|tasca|tr]')
}

const today = new Date().toISOString().slice(0, 10)
const eur = amount => ({ currency: 'EUR', amount: amount.toFixed(2) })
// ABI e CAB azzerati, CIN e cifre di controllo IBAN validi.
const iban = {
  bcc: 'IT54F0000000000MOCK00000001',
  tasca: 'IT63G0000000000MOCK00000002',
  tr: 'IT72H0000000000MOCK00000003'
}

function entry(ref, amount, title, peer) {
  const row = {
    entry_reference: ref, transaction_amount: eur(Math.abs(amount)),
    credit_debit_indicator: amount < 0 ? 'DBIT' : 'CRDT',
    status: 'BOOK', booking_date: today, remittance_information: [title]
  }
  if (peer) row[amount < 0 ? 'creditor_account' : 'debtor_account'] = { iban: iban[peer] }
  return row
}

function account(id, balance, transactions) {
  const hash = 'mock-' + id
  return {
    info: {
      name: 'Prova ' + id.toUpperCase(), currency: 'EUR', usage: 'PRIV',
      account_id: { iban: iban[id] }, cash_account_type: id === 'tasca' ? 'CARD' : 'CACC',
      identification_hash: hash, identification_hashes: [hash],
      resource_id: '00000000-0000-4000-8000-00000000000' + (ids.indexOf(id) + 1)
    },
    transactions,
    balances: [{ name: 'Disponibile', balance_type: 'ITAV', balance_amount: eur(balance), reference_date: today }]
  }
}

const accounts = [
  account('bcc', 1010, [
    entry('BCC-1', 1200, 'Entrata di prova'),
    ...Array.from({ length: 9 }, (_, i) => entry('BCC-' + (i + 2), -10, 'Spesa di prova ' + (i + 1))),
    entry('BCC-11', -100, 'Giroconto di prova', 'tr')
  ]),
  account('tasca', 90, [entry('TASCA-1', -10, 'Spesa carta di prova')]),
  account('tr', 100, [entry('TR-1', 100, 'Giroconto di prova', 'bcc')])
]
console.log(JSON.stringify({ accounts: filter ? [accounts[ids.indexOf(filter)]] : accounts }, null, 2))
