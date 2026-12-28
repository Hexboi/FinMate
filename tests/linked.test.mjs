import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Stessi script della WebView. Nessun DOM, archivio, servizio o dispositivo.
const scripts=['manual','categories','transfers','stats'].map(name=>
  readFileSync(new URL('../android/'+name+'.js',import.meta.url),'utf8'));
const {Manual,Categories,Transfers,Stats}=runInNewContext(
  scripts.join('\n')+'\n;({Manual,Categories,Transfers,Stats})');
const reload=data=>JSON.parse(JSON.stringify(data));
const date='2026-02-05', month=date.slice(0,7);
const tx=(localId,cents,title)=>({localId,cents,currency:'EUR',date,dateKind:'contabile',title});
const bank=(id,cents,...transactions)=>({id,status:'ok',balance:{cents,currency:'EUR',date},transactions});
const account=(accounts,id)=>accounts.find(a=>a.id===id);
const row=(accounts,id,key)=>account(accounts,id).transactions.find(t=>t.localId===key);
const rows=accounts=>accounts.flatMap(a=>a.transactions);
const show=(data,banks)=>Transfers.apply(data,[...banks,...Manual.accounts(data)]);

function fixture(...extra) {
  const purchase=tx('pos',-1250,'Chiosco Roma');
  const banks=[
    bank('bcc',90000,tx('salary',110000,'Stipendio'),purchase,tx('debit',-5000,'Ricarica carta'),...extra),
    bank('tasca',10000,tx('credit',5000,'Ricarica ricevuta'),tx('shop',-750,'Conad')),
    bank('tr',35000)
  ];
  const opening=Manual.setOpening(Manual.setOpening(Manual.empty(),'cash',2000),'satispay',3000);
  const data=Categories.assign(opening,'bcc',purchase,'food','Caffetteria',true);
  const accounts=show(data,banks);
  const debit=row(accounts,'bcc','debit');
  const candidates=Transfers.candidates(data,accounts,'bcc',debit);
  assert.equal(candidates.length,1);
  const [{a,t}]=candidates;
  assert.equal(a.id,'tasca');
  assert.equal(t.localId,'credit');
  const linked=Transfers.link(data,accounts,'bcc',debit,a.id,t);
  return {banks,data,linked};
}

function dashboard(data,accounts,income,expenses,savings,total) {
  assert.equal(accounts.length,5);
  const detail=Stats.month(accounts,data,month);
  const last=Stats.series(accounts,data,month).at(-1);
  for (const result of [detail,last]) {
    assert.equal(result.income,income);
    assert.equal(result.expenses,expenses);
    assert.equal(result.savings,savings);
  }
  assert.equal(detail.total,total);
  assert.equal(last.wealth,total);
  assert.equal(detail.categories.reduce((sum,c)=>sum+c.cents,0),expenses);
  return detail;
}

test('BCC e TASCA, collegamento e ripristino JSON escludono entrambe le righe dai flussi',()=>{
  const {banks,data,linked}=fixture();
  dashboard(data,show(data,banks),115000,7000,108000,140000);
  for (const saved of [linked,reload(linked)]) {
    const accounts=show(saved,banks);
    const detail=dashboard(saved,accounts,110000,2000,108000,140000);
    assert.deepEqual(reload(detail.categories.map(c=>[c.id,c.cents])),[['food',1250],['groceries',750]]);
    assert.equal(rows(accounts).length,5);
    assert.equal(rows(accounts).filter(t=>t.linked).length,2);
    for (const [id,key,peer] of [['bcc','debit','tasca'],['tasca','credit','bcc']]) {
      const t=row(accounts,id,key);
      assert.equal(t.transfer,'matched');
      assert.equal(t.peer,peer);
      assert.equal(Categories.get(saved,id,t).id,'transfer');
    }
    const unlinked=Transfers.unlink(saved,'tasca',row(accounts,'tasca','credit'));
    dashboard(unlinked,show(unlinked,banks),115000,7000,108000,140000);
    assert.ok(rows(show(saved,banks)).filter(t=>t.linked).length===2);
  }
  assert.ok(rows(banks).every(t=>!t.linked && !t.transfer));
});

test('Controparte scomparsa, la riga rimasta torna nei flussi fino alla ricomparsa',()=>{
  const {banks,linked}=fixture();
  const missing=reload(banks);
  account(missing,'tasca').transactions=account(missing,'tasca').transactions.filter(t=>t.localId!=='credit');
  const accounts=show(linked,missing);
  const debit=row(accounts,'bcc','debit');
  assert.equal(debit.staleLink,true);
  assert.notEqual(debit.transfer,'matched');
  dashboard(linked,accounts,110000,7000,103000,140000);
  dashboard(linked,show(linked,banks),110000,2000,108000,140000);
});

test('Prelievo e ricarica creano una sola contropartita ciascuno, anche dopo il ripristino',()=>{
  const {banks,linked}=fixture(tx('atm',-4000,'Prelievo bancomat'),tx('topup',-2500,'Ricarica Satispay'));
  let data=linked;
  dashboard(data,show(data,banks),110000,8500,101500,140000);
  for (const [id,wallet,amount] of [['atm','cash',4000],['topup','satispay',2500]]) {
    const accounts=show(data,banks);
    const next=Transfers.counterpart(data,accounts,'bcc',row(accounts,'bcc',id),wallet);
    assert.equal(next.entries.length,data.entries.length+1);
    data=reload(next);
    const updated=show(data,banks);
    const debit=row(updated,'bcc',id);
    const walletRows=account(updated,wallet).transactions;
    assert.equal(walletRows.length,1);
    assert.equal(walletRows[0].cents,amount);
    assert.equal(walletRows[0].peer,'bcc');
    assert.equal(debit.peer,wallet);
    assert.ok([debit,walletRows[0]].every(t=>t.linked && t.transfer==='matched'));
    assert.throws(()=>Transfers.counterpart(data,updated,'bcc',debit,wallet));
  }
  const accounts=show(data,banks);
  assert.equal(account(accounts,'cash').balance.cents,6000);
  assert.equal(account(accounts,'satispay').balance.cents,5500);
  assert.equal(rows(accounts).length,9);
  assert.equal(rows(accounts).filter(t=>t.linked).length,6);
  dashboard(data,accounts,110000,2000,108000,146500);

  const unlinked=Transfers.unlink(data,'bcc',row(accounts,'bcc','atm'));
  const detached=show(unlinked,banks);
  assert.equal(unlinked.entries.length,2);
  dashboard(unlinked,detached,114000,6000,108000,146500);
  assert.throws(()=>Transfers.counterpart(unlinked,detached,'bcc',row(detached,'bcc','atm'),'cash'));
});
