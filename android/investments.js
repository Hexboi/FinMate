// Il conto TR resta quello della banca. Le contropartite titoli sono solo proiezioni locali.
const Investments=(()=>{
  'use strict';
  const {key,valid,free,same,opposite}=Transfers.rows;
  const check=ok=>{if(!ok)throw Error('Dati titoli non validi.');};
  const dayValid=date=>valid({date,cents:1,currency:'EUR'});
  const month=date=>date.slice(0,7);
  const title=t=>String(t.title || '').trim().toLowerCase().replace(/\s+/g,' ');
  const eligible=t=>!!t && !t.plan && !t.duplicateMerged && !t.manualId && valid(t) && !!key('tr',t) && free(t) && !t.transfer && !t.peer;
  const blank=()=>({marks:[],items:[],rules:[]});
  function validate(data){
    const value=data.investments;
    if(value===undefined){check(data.opening.invest===undefined);return;}
    check(value && Number.isSafeInteger(data.opening.invest) && data.opening.invest>=0 && Object.keys(value).length===3 &&
      Array.isArray(value.marks) && Array.isArray(value.items) && Array.isArray(value.rules));
    let last='';
    for(const m of value.marks){
      const snapshot=m && Object.prototype.hasOwnProperty.call(m,'included');
      check(m && Object.keys(m).length===(snapshot?3:2) && dayValid(m.date) && m.date>last &&
        Number.isSafeInteger(m.cents) && m.cents>=0);
      if(snapshot){
        const ids=m.included;
        check(Array.isArray(ids) && new Set(ids).size===ids.length &&
          ids.every(id=>typeof id==='string' && (/^tr:[a-zA-Z0-9_-]{1,80}$/.test(id) ||
            /^invest:[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id.slice(7))))));
      }
      last=m.date;
    }
    validatePicks(value);
  }
  function validatePicks(value){
    check(value && Array.isArray(value.items) && Array.isArray(value.rules));
    const ids=new Set();
    for(const t of value.items){
      check(t && Object.keys(t).length===4 && key('tr',t) && !ids.has(t.localId) &&
        dayValid(t.date) && Number.isSafeInteger(t.cents) && t.cents && typeof t.include==='boolean');
      ids.add(t.localId);
    }
    const seen=new Set();
    for(const r of value.rules){
      check(r && Object.keys(r).length===(r.days===undefined?3:4) && dayValid(r.date) && typeof r.title==='string' &&
        r.title===title(r) && r.title.length>0 && r.title.length<=200 && Number.isSafeInteger(r.cents) && r.cents<0);
      const days=ruleDays(r);
      check(Array.isArray(days) && days.length>0);
      let last=0;
      for(const day of days){
        check(Number.isInteger(day) && day>last && day<=31);
        last=day;
        const k=JSON.stringify([r.title,r.cents,day]);
        check(!seen.has(k));
        seen.add(k);
      }
    }
  }
  // Le regole dei piani precedenti sono già compatibili. Il documento originale resta intatto.
  function prepare(data){
    if(!data?.trPlan || data.investments)return data;
    const {trPlan,...rest}=data;
    check(data.opening.invest===undefined);
    return {...rest,opening:{...data.opening,invest:0},investments:{...trPlan,marks:[]}};
  }
  function save(data,investments,capital=data.opening.invest ?? 0){
    check(!Manual.archived(data,'invest'));
    const base=prepare(data);
    const next={...base,opening:{...base.opening,invest:capital},investments};
    validate(next);
    return next;
  }
  function opening(data,cents){
    const next=save(data,prepare(data).investments || blank(),cents);
    Manual.accounts(next);
    return next;
  }
  // Il localId appartiene al conto TR. Le contropartite manuali hanno un ID distinto.
  const movementId=t=>key(t.investment?'tr':'invest',t);
  // Solo per una valutazione in corso di giornata memorizziamo quali righe erano già
  // comprese. Le vecchie valutazioni e quelle storiche restano di fine giornata.
  function mark(data,date,cents,accounts){
    const v=prepare(data).investments || blank(), marks=v.marks.filter(m=>m.date!==date);
    if(cents!==null){
      const m={date,cents};
      if(accounts!==undefined){
        const rows=accounts.find(a=>a.id==='invest')?.transactions || [];
        m.included=rows.filter(t=>!t.valuation && t.date===date).map(movementId).sort();
      }
      marks.push(m);
    }else check(marks.length<v.marks.length);
    marks.sort((a,b)=>a.date.localeCompare(b.date));
    return save(data,{...v,marks});
  }
  function item(t,include){
    return {localId:t.localId,date:t.date,cents:t.cents,include};
  }
  const trRows=accounts=>accounts.find(a=>a.id==='tr')?.transactions || [];
  // Le regole precedenti usano la data della prima rata anche per il giorno del mese.
  const dayOf=t=>Number(t.date.slice(8));
  const ruleDays=r=>r.days===undefined?[dayOf(r)]:r.days;
  function checkOverlap(rules,rule){
    const used=[];
    for(const r of rules)if(r.cents===rule.cents && r.title===rule.title)used.push(...ruleDays(r));
    for(const day of ruleDays(rule)){
      if(used.some(n=>Math.abs(n-day)<=3))throw Error('Giorni troppo vicini per lo stesso importo e descrizione. Distanziali di almeno 4 giorni.');
      used.push(day);
    }
  }
  function set(data,accounts,tx,include,repeat=false){
    const v=prepare(data).investments || blank(), found=trRows(accounts).filter(t=>t.localId===tx.localId), t=found[0];
    if(!v || found.length!==1 || !same(t,tx) || title(t)!==title(tx) ||
       !(include?eligible(t):t.investment || t.plan || t.planCandidate || (!data.investments && eligible(t))))throw Error('Il movimento è cambiato. Riaprilo e riprova.');
    if(include && accounts.find(a=>a.id==='invest')?.transactions.some(p=>p.manualId && free(p) && opposite(t,p)))
      throw Error('C’è già un movimento compatibile nei titoli. Verificalo e usa Collega giroconto.');
    const items=v.items.filter(i=>i.localId!==t.localId).concat(item(t,include));
    const rules=v.rules.slice();
    if(repeat){
      check(include && t.cents<0 && title(t));
      const rule={title:title(t),cents:t.cents,date:t.date};
      checkOverlap(rules,rule);
      rules.push(rule);
    }
    return save(data,{...v,items,rules});
  }
  // Solo i movimenti già riconosciuti passano allo storico quando cambia una regola.
  function editRule(data,accounts,previous,next){
    const v=prepare(data).investments || blank();
    check(previous || next);
    const rules=v.rules.slice(), items=v.items.slice();
    const index=previous?rules.indexOf(previous):rules.length;
    if(index<0)throw Error('La regola è cambiata. Riaprila e riprova.');
    if(previous){
      rules.splice(index,1);
      for(const t of trRows(accounts))if(t.investRule===previous)items.push(item(t,true));
    }
    if(next){
      const {date,cents,days}=next;
      check(typeof next.title==='string' && Array.isArray(days));
      const rule={date,cents,title:title(next),days:days.slice().sort((a,b)=>a-b)};
      checkOverlap(rules,rule);
      rules.splice(index,0,rule);
    }
    return save(data,{...v,items,rules});
  }
  const stop=(data,accounts,rule)=>editRule(data,accounts,rule,null);
  function matches(v,cash){
    const picks=new Map(v.items.map(i=>[i.localId,i])), counts=new Map();
    for(const t of cash)counts.set(t.localId,(counts.get(t.localId)||0)+1);
    // Una sola riga per rata e una sola rata per riga, anche tra finestre sovrapposte.
    const rules=new Map(), seen=new Set();
    for(const rule of v.rules){
      const days=ruleDays(rule), candidates=new Map();
      for(const t of cash){
        if(t.cents!==rule.cents || !valid(t) || month(t.date)<=month(rule.date) || title(t)!==rule.title)continue;
        for(const day of days){
          if(Math.abs(dayOf(t)-day)>3)continue;
          const slot=month(t.date)+'/'+day;
          candidates.set(slot,candidates.has(slot)?null:t);
          if(seen.has(t))rules.set(t,null);
          seen.add(t);
        }
      }
      for(const t of candidates.values())if(t && !rules.has(t))rules.set(t,rule);
    }
    return {picks,counts,rules};
  }
  function apply(data,accounts){
    const v=prepare(data).investments;
    if(!v)return accounts;
    // Ricalcola sempre dalle righe originali. Le contropartite sono viste, mai registrazioni da sommare due volte.
    const portfolio=accounts.find(a=>a.id==='invest') || Manual.accounts(prepare(data)).find(a=>a.id==='invest');
    const history=portfolio.transactions.filter(t=>!t.investment && !t.valuation);
    const cash=trRows(accounts).map(t=>{
      if(!t.investment && !t.plan && !t.planCandidate)return t;
      const row={...t};
      if(t.investment || t.plan)for(const k of ['investment','plan','transfer','peer','linked','investRule'])delete row[k];
      delete row.planCandidate;
      return row;
    });
    const {picks,counts,rules}=matches(v,cash);
    const manual=history.filter(p=>p.manualId && free(p));
    const transactions=cash.map(t=>{
      if(!eligible(t) || counts.get(t.localId)!==1)return t;
      const pick=picks.get(t.localId), rule=rules.get(t);
      if(manual.some(p=>opposite(t,p)))return t;
      if(pick){
        if(!pick.include || pick.date!==t.date || pick.cents!==t.cents)return t;
      }else{
        if(data.categories?.items?.['b:tr:'+t.localId] || Categories.hasRule(data,t))return t;
        if(!rule)return t.cents<0 && !portfolio.archived?{...t,planCandidate:true}:t;
      }
      const linked={...t,transfer:'matched',investment:true,linked:true,peer:'invest'};
      if(!pick)linked.investRule=rule;
      history.push({...linked,cents:-t.cents,peer:'tr'});
      return linked;
    });
    history.sort((a,b)=>a.date.localeCompare(b.date));
    const changes=[];
    let i=0,total=data.opening.invest ?? 0;
    function add(cents){total=Number.isSafeInteger(total) && Number.isSafeInteger(total+cents)?total+cents:null;}
    for(const m of v.marks){
      while(i<history.length && history[i].date<m.date)add(history[i++].cents);
      const included=m.included && new Set(m.included), later=[];
      while(i<history.length && history[i].date===m.date){
        const row=history[i++];
        if(!included || included.has(movementId(row)))add(row.cents);
        else later.push(row);
      }
      const cents=total!==null && Number.isSafeInteger(m.cents-total)?m.cents-total:null;
      changes.push({date:m.date,cents,currency:'EUR',valuation:true,...(included?{included:m.included}:{}),
        title:changes.length || data.opening.invest?'Rettifica valore titoli':'Valutazione iniziale titoli'});
      total=m.cents;
      for(const row of later)add(row.cents);
    }
    for(;i<history.length;i++)add(history[i].cents);
    const asOf=v.marks[v.marks.length-1]?.date;
    const list=accounts.includes(portfolio)?accounts:accounts.concat(portfolio);
    return list.map(a=>a.id==='tr'?{...a,transactions}:a.id==='invest'?
      {...a,asOf,balance:{...a.balance,cents:total},transactions:history.concat(changes)}:a);
  }
  // Solo per la lista generale. Conserva come riferimento il movimento bancario,
  // anche per i disinvestimenti. Mai accoppiare operazioni solo per importo e data.
  function ledgerPairs(data,accounts) {
    const result=new Map(), cash=accounts.find(a=>a.id==='tr'), portfolio=accounts.find(a=>a.id==='invest');
    if(!cash || !portfolio)return result;
    const rows=Transfers.rows.index([cash,portfolio]);
    const confirmed=(t,peer)=>t?.linked && t.transfer==='matched' && t.peer===peer && valid(t) &&
      !t.split && !t.splitPeer && !t.staleSplit && !t.staleLink && !t.valuation;
    function pair(t,other) {
      if(confirmed(t,'invest') && confirmed(other,'tr') && opposite(t,other))result.set(t,other);
    }
    // La proiezione titoli ha il localId della banca, senza un movimento manuale.
    const mirrors=new Map();
    for(const t of portfolio.transactions || [])if(t.investment){
      const id=key('tr',t);
      if(id)mirrors.set(id,mirrors.has(id)?null:t);
    }
    for(const [id,other] of mirrors){
      const t=rows.get(id)?.t;
      if(t?.investment && other && t.date===other.date)pair(t,other);
    }
    // «Collega giroconto» usa invece due ID diversi. La data di registrazione
    // può differire. Entrambi i riferimenti devono ancora corrispondere.
    for(const refs of data?.links || []){
      const bank=refs.find(r=>r.accountId==='tr'), wallet=refs.find(r=>r.accountId==='invest');
      if(!bank || !wallet)continue;
      const t=rows.get(key('tr',bank))?.t, other=rows.get(key('invest',wallet))?.t;
      if(t && other && !t.investment && !other.investment && same(t,bank) && same(other,wallet))pair(t,other);
    }
    return result;
  }

  return {validate,validatePicks,prepare,opening,mark,eligible,set,ruleDays,editRule,stop,apply,ledgerPairs};
})();
