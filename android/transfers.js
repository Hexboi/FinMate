// Collegamenti espliciti, separati dai giroconti riconosciuti tra conti bancari e da quelli nativi di Manual.
const Transfers = (() => {
  'use strict';
  const wallet=Manual.isWallet;
  const active=(data,id)=>!wallet(id) || Manual.ids(data).includes(id);
  const check=ok=>{ if (!ok) throw Error('Collegamento non valido o movimento già abbinato.'); };
  function key(id,t) {
    if (wallet(id)) return Number.isSafeInteger(t.manualId) && t.manualId>0 ? id+':'+t.manualId : null;
    return Manual.isBank(id) && typeof t.localId==='string' &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(t.localId) ? id+':'+t.localId : null;
  }
  const tag=r=>key(r.accountId,r);
  const ref=(accountId,t)=>({accountId,...(wallet(accountId)?{manualId:t.manualId}:{localId:t.localId}),
    date:t.date,cents:t.cents,currency:t.currency});
  const same=(a,b)=>a.date===b.date && a.cents===b.cents && a.currency===b.currency;
  function valid(t) {
    if (!Number.isSafeInteger(t.cents) || !t.cents || t.currency!=='EUR' ||
        typeof t.date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(t.date)) return false;
    const time=Date.parse(t.date);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0,10)===t.date;
  }
  const opposite=(a,b)=>a.cents===-b.cents && Math.abs(Date.parse(a.date)-Date.parse(b.date))<=7*86400000;
  const grouped=t=>!!t.duplicateMerged && !/^[a-f0-9]{64}$/.test(t.duplicateKey);
  const free=t=>!grouped(t) && !t.investment && !t.valuation && t.transfer!=='matched' && !t.linked && !t.staleLink && !t.split && !t.splitPeer && !t.staleSplit;

  function checkRef(r,used,manual) {
    check(r && tag(r) && valid(r) && !used.has(tag(r)));
    const fields=Object.keys(ref(r.accountId,r));
    check(Object.keys(r).length===fields.length && fields.every(k=>Object.prototype.hasOwnProperty.call(r,k)));
    used.add(tag(r));
    if (wallet(r.accountId)) {
      const e=manual.get(r.manualId);
      check(e && e.wallet===r.accountId && e.date===r.date && e.cents===Math.abs(r.cents) &&
        e.kind===(r.cents>0?'in':'out'));
    }
  }

  // Una riga può appartenere a un solo collegamento o frazionamento.
  function reserved(data,except) {
    const used=new Set((data.links || []).flat().map(tag));
    for (const split of data.splits || []) if (split!==except) {
      used.add(tag(split.source));
      for (const p of split.parts) if (p.peer) used.add(tag(p.peer));
    }
    return used;
  }

  function validate(links,entries) {
    if (links===undefined) return;
    check(Array.isArray(links));
    const used=new Set(), manual=new Map((entries || []).map(e=>[e.id,e]));
    for (const pair of links) {
      check(Array.isArray(pair) && pair.length===2);
      for (const r of pair) {
        checkRef(r,used,manual);
      }
      check(pair[0].accountId!==pair[1].accountId && opposite(pair[0],pair[1]));
    }
  }

  // Un ID duplicato è ambiguo anche se uno solo dei due importi coincide.
  function index(accounts) {
    const rows=new Map();
    for (const a of accounts) for (const t of a.transactions || []) {
      const k=key(a.id,t);
      if (k) rows.set(k,rows.has(k)?null:{a,t});
    }
    return rows;
  }
  function find(data,accountId,tx) {
    const k=key(accountId,tx);
    return k && data.links?.find(pair=>pair.some(r=>tag(r)===k));
  }
  const has=(data,id,t)=>!!find(data,id,t);
  const canUnlink=(data,id,t)=>!!find(data,id,t)?.every(r=>active(data,r.accountId));
  function apply(data,accounts) {
    if (!data.links?.length) return accounts;
    const rows=index(accounts), marks=new Map();
    for (const pair of data.links) {
      const matched=pair.every(r=>{
        const t=rows.get(tag(r))?.t;
        return t && free(t) && same(r,t);
      });
      pair.forEach((r,i)=>marks.set(tag(r),matched
        ?{transfer:'matched',peer:pair[1-i].accountId,linked:true}:{staleLink:true}));
    }
    return accounts.map(a=>({...a,transactions:(a.transactions || []).map(t=>{
      const change=marks.get(key(a.id,t));
      return change && free(t)?{...t,...change}:t;
    })}));
  }

  function candidates(data,accounts,accountId,tx) {
    if (!valid(tx) || !free(tx) || !active(data,accountId)) return [];
    const rows=index(accounts), origin=rows.get(key(accountId,tx));
    if (!origin || origin.a.archived || !free(origin.t) || !same(origin.t,tx)) return [];
    const used=reserved(data);
    if (used.has(key(accountId,tx))) return [];
    const result=[];
    for (const [k,p] of rows) {
      if (p && p.a.id!==accountId && free(p.t) && p.t.cents===-tx.cents &&
          valid(p.t) && opposite(tx,p.t) && !used.has(k) && !p.a.archived && active(data,p.a.id)) result.push(p);
    }
    return result.sort((x,y)=>Math.abs(Date.parse(x.t.date)-Date.parse(tx.date))-
      Math.abs(Date.parse(y.t.date)-Date.parse(tx.date)));
  }
  function link(data,accounts,accountId,tx,peerId,peerTx) {
    check(free(peerTx) && candidates(data,accounts,accountId,tx).some(({a,t})=>
      a.id===peerId && key(a.id,t)===key(peerId,peerTx) && same(t,peerTx)));
    const links=[...(data.links || []),[ref(accountId,tx),ref(peerId,peerTx)]];
    validate(links,data.entries);
    return {...data,links};
  }
  function unlink(data,accountId,tx) {
    check(canUnlink(data,accountId,tx));
    const k=key(accountId,tx);
    return {...data,links:data.links.filter(pair=>!pair.some(r=>tag(r)===k))};
  }

  function canCreate(data,accounts,accountId,tx,walletId) {
    if (!wallet(walletId) || wallet(accountId) || !valid(tx) || !free(tx) || reserved(data).has(key(accountId,tx))) return false;
    const origin=index(accounts).get(key(accountId,tx));
    const dest=accounts.find(a=>a.id===walletId);
    if (!origin || !free(origin.t) || !same(origin.t,tx) || !dest || dest.archived || !active(data,walletId)) return false;
    // Ricontrolla anche il registro manuale, nel caso la vista sia rimasta indietro.
    const duplicate=t=>key(walletId,t) && t.currency==='EUR' && t.cents===-tx.cents && (!valid(t) || opposite(tx,t));
    return !(dest.transactions || []).some(duplicate) &&
      !Manual.accounts(data).find(a=>a.id===walletId).transactions.some(duplicate);
  }
  function counterpart(data,accounts,accountId,tx,walletId) {
    check(canCreate(data,accounts,accountId,tx,walletId));
    const title=tx.cents>0?'Trasferimento verso ':(walletId==='cash'?'Prelievo da ':'Ricarica da ');
    const next=Manual.save(data,{wallet:walletId,kind:tx.cents>0?'out':'in',date:tx.date,
      cents:Math.abs(tx.cents),title:title+Manual.names(data)[accountId]});
    const dest=Manual.accounts(next).find(a=>a.id===walletId);
    const added=dest.transactions.find(t=>t.manualId===next.entries[0].id);
    return link(next,accounts.map(a=>a.id===walletId?dest:a),accountId,tx,walletId,added);
  }
  return {apply,has,candidates,link,unlink,canUnlink,canCreate,counterpart,validate,
    rows:{key,tag,ref,same,valid,free,grouped,index,opposite,wallet,checkRef,reserved,active}};
})();
