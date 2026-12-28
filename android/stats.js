// Script classico per WebView e test. Contabilità in centesimi, senza persistenza.
const Stats = (() => {
  'use strict';
  const index=ym=>Number(ym.slice(0,4))*12+Number(ym.slice(5,7))-1;
  const label=i=>String(Math.floor(i/12)).padStart(4,'0')+'-'+String(i%12+1).padStart(2,'0');
  const validMoney=v=>Number.isSafeInteger(v?.cents) && (v.currency===undefined || v.currency==='EUR');
  function add(a,b) {
    const sum=a+b;
    if (!Number.isSafeInteger(sum)) throw Error('Totale in centesimi fuori intervallo.');
    return sum;
  }
  function dated(value) {
    if (typeof value!=='string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
    const ms=Date.parse(value);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===value ? index(value) : null;
  }

  const fold=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const includesDay=(f,d)=>d>=f.from && d<=f.to && (!f.days || f.days.includes(d)) && !f.excludeDays?.includes(d);
  function calendar(ym,f){
    const end=new Date(ym+'-01T12:00:00Z');
    end.setUTCMonth(end.getUTCMonth()+1,0);
    return Array.from({length:end.getUTCDate()},(_,i)=>i+1).filter(d=>includesDay(f,d));
  }
  // Le quote hanno la data della riga, ma importo e categoria propri.
  function matches(f,tx,title,category) {
    const n=Math.abs(tx.cents), day=Number(tx.date.slice(8));
    if (!includesDay(f,day) || n<f.min || n>f.max) return false;
    if (f.direction==='in' && tx.cents<=0 || f.direction==='out' && tx.cents>=0) return false;
    if (f.category && (category.id!==f.category || f.sub && category.subId!==f.sub && category.under!==f.sub)) return false;
    if (!f.query) return true;
    const desc=String(title || '').replace(/(?:\d[ -]?){12,19}/g,'••••');
    // Includi anche la descrizione mostrata nel registro al posto della causale bancaria.
    let route='';
    if (tx.plan) route='Versamento in titoli Piano di investimento '+(tx.investRule?'Regola mensile':'Piano di accumulo');
    else if (tx.transfer==='matched') route=tx.investment?
      'Giroconto titoli Investimenti TR Trade Republic '+((tx.peer==='invest')===(tx.cents<0)?'Versamento in titoli':'Disinvestimento'):'Giroconto';
    else if (tx.transfer==='possible') route='Possibile giroconto';
    if(route && typeof L==='function'){
      const label=tx.investment?'Giroconto titoli':tx.transfer==='possible'?'Possibile giroconto':'Giroconto';
      route+=' '+L(label);
      if(tx.investment)route+=' '+L('Investimenti TR')+' '+L((tx.peer==='invest')===(tx.cents<0)?'Versamento in titoli':'Disinvestimento');
    }
    return fold([desc,tx.displayTitle,category.name,category.sub,route].join(' ')).includes(f.query);
  }

  // La serie non filtrata non richiede la classificazione delle descrizioni.
  function calculate(accounts,data,ym,detail,f,period) {
    if (typeof ym!=='string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym.startsWith('0000'))
      throw Error('Mese non valido.');
    const now=new Date(), current=now.getFullYear()*12+now.getMonth();
    const annual=period==='year', end=index(annual?ym.slice(0,4)+'-12':ym), first=annual?end-11:detail?end:end-5;
    const months=Array.from({length:end-first+1},(_,i)=>({
      ym:label(first+i),income:0,expenses:0,savings:0,available:false,delta:0
    }));
    const selected=i=>!f?.months || f.months.includes(i%12+1);
    const categories=new Map(), incoming=new Map();
    const days=period==='month'?Array.from({length:5},(_,i)=>({from:i*7+1,to:(i+1)*7,income:0,expenses:0})):null;
    function groupBy(map,c,value){
      if(!map.has(c.id))map.set(c.id,{id:c.id,name:c.name,icon:c.icon,color:c.color,cents:0});
      const group=map.get(c.id);
      group.cents=add(group.cents,value);
    }
    const sorted=map=>[...map.values()].sort((a,b)=>b.cents-a.cents || a.name.localeCompare(b.name,'it'));
    let total=0,partial=!accounts.length,possible=0,undated=0,unknown=false,later=0;
    function observe(i) {
      if (i!==null && i>=first && i<=end && i<=current && selected(i)) months[i-first].available=true;
    }

    for (const account of accounts) {
      const {id,balance,status,updatedAt,transactions=[]}=account;
      if (f?.account && f.account!==id || f?.accounts && !f.accounts.includes(id)) continue;
      const update=dated(typeof updatedAt==='string'?updatedAt.slice(0,10):null);
      observe(update);
      if (validMoney(balance)) {
        if (!f) total=add(total,balance.cents);
        const asOf=dated(balance.date);
        observe(asOf);
        // Il portafoglio manuale vuoto creato automaticamente non documenta alcun mese.
        if (asOf===null && update===null && (status!=='manual' || balance.cents || transactions.length))
          observe(current);
      } else partial=true;
      if (status && status!=='ok' && status!=='manual') partial=true;

      // Le quote ricompongono la riga originale. I trasferimenti incidono solo sul patrimonio.
      for (const original of transactions) for (const tx of original.split || [original]) {
        if (!validMoney(tx)) { partial=true; continue; }
        const i=dated(tx.date), value=tx.cents;
        if (i===null) {
          undated++;
          if (value) unknown=true;
          continue;
        }
        if (i<first || i>current) continue;
        // Se si consulta il passato, annulla anche le variazioni successive ai sei mesi.
        if (i>end) { if (!detail && !f) later=add(later,value); continue; }
        if (!selected(i)) continue;
        const row=months[i-first];
        row.available=true;
        // Un giroconto a cavallo di due mesi cambia il patrimonio a fine mese.
        if (!detail && !f) row.delta=add(row.delta,value);
        const transfer=tx.transfer==='matched';
        if (tx.valuation || (transfer ? !f?.transfers : f?.transfers==='only')) continue;
        const category=tx.category || (f?.category || f?.query ? Categories.get(data,id,tx) : null);
        if (f && !matches(f,tx,original.title,category)) continue;
        if (tx.transfer==='possible') possible++;
        if (!value) continue;
        const key=value>0?'income':'expenses';
        row[key]=add(row[key],Math.abs(value));
        if(days){
          const week=days[Math.floor((Number(tx.date.slice(8))-1)/7)];
          week[key]=add(week[key],Math.abs(value));
        }
        if (detail && (value<0 || period))
          groupBy(value>0?incoming:categories,category || Categories.get(data,id,tx),Math.abs(value));
      }
    }
    const selectedDays=days?calendar(ym,f):null;
    for (const row of months) {
      row.savings=add(row.income,-row.expenses);
      if (row.available && f && !row.income && !row.expenses && (f.from>1 || f.days || f.excludeDays)) {
        const eligible=selectedDays || calendar(row.ym,f);
        if (!eligible.length || index(row.ym)===current && eligible[0]>now.getDate())row.available=false;
      }
    }
    if(period){
      const income=months.reduce((v,m)=>add(v,m.income),0), expenses=months.reduce((v,m)=>add(v,m.expenses),0);
      let points=months.filter((_,i)=>selected(first+i));
      if(days){
        points=[];
        for (const w of days) {
          const included=selectedDays.filter(d=>d>=w.from && d<=w.to);
          if (!included.length) continue;
          points.push({...w,from:included[0],to:included[included.length-1],days:included,
            savings:add(w.income,-w.expenses),available:months[0].available &&
            (end<current || included[0]<=now.getDate() || w.income>0 || w.expenses>0)});
        }
      }
      return {income,expenses,savings:add(income,-expenses),available:months.some(m=>m.available),
        points,partial,possible,undated,categories:sorted(categories),incoming:sorted(incoming)};
    }
    if (detail) {
      const {income,expenses,savings,available}=months[0];
      return {income,expenses,savings,total:f?null:total,partial,possible,undated,available,
        categories:sorted(categories)};
    }
    let wealth=f || partial || unknown ? null : add(total,-later);
    for (let i=months.length-1;i>=0;i--) {
      const row=months[i];
      row.wealth=row.available?wealth:null;
      if (wealth!==null && i) wealth=add(wealth,-row.delta);
      delete row.delta;
    }
    return months;
  }
  // Solo Analisi applica i filtri. Un sottoinsieme dei flussi non determina il patrimonio.
  function analysis(accounts,data,ym,filters={}) {
    const {account,accounts:ids,category,sub,direction,transfers,min,max,from,to,months,days,excludeDays}=filters;
    const query=fold(filters.query || '');
    const active=!!(account || ids || category || sub || direction || transfers || query || months || days || excludeDays ||
      min!=null || max!=null || from!=null || to!=null);
    const f=active ? {account,accounts:ids,category,sub,direction,transfers,query,months,days,excludeDays,
      min:min??0,max:max??Infinity,from:from??1,to:to??31} : null;
    return {filtered:active,month:calculate(accounts,data,ym,true,f),series:calculate(accounts,data,ym,false,f)};
  }
  function report(accounts,data,ym,period,filters={}){
    if(!['month','year'].includes(period))throw Error('Periodo non valido');
    const f={min:0,max:Infinity,from:1,to:31,...filters,query:fold(filters.query || '')};
    if (period==='month')delete f.months;
    return calculate(accounts,data,ym,true,f,period);
  }
  // Salva gli ID. Una rinomina del portafoglio o della categoria non cambia il filtro.
  function validate(saved){
    if(saved===undefined)return;
    const valid=condition=>{if(!condition)throw Error('Filtro non valido');};
    const obj=v=>v && typeof v==='object' && !Array.isArray(v);
    const str=(v,max)=>typeof v==='string' && v.trim().length && v.length<=max;
    valid(Array.isArray(saved) && saved.length<=64);
    const seen=new Set();
    for(const entry of saved){
      valid(obj(entry) && str(entry.name,48) && ['year','month'].includes(entry.period));
      const key=fold(entry.name);
      valid(!seen.has(key));
      seen.add(key);
      const f=entry.filters;
      valid(obj(f));
      for(const [k,v] of Object.entries(f)){
        if(k==='accounts')valid(Array.isArray(v) && v.length && v.length<=512 && new Set(v).size===v.length &&
          v.every(id=>str(id,32) && (Manual.isBank(id) || Manual.isWallet(id))));
        else if(k==='months' || k==='days' || k==='excludeDays'){
          const limit=k==='months'?12:31;
          valid(k!=='months' || entry.period==='year');
          valid(Array.isArray(v) && v.length && v.length<=limit && new Set(v).size===v.length &&
            v.every(n=>Number.isInteger(n) && n>=1 && n<=limit));
        }
        else if(k==='min' || k==='max')valid(Number.isSafeInteger(v) && v>=0);
        else if(k==='from' || k==='to')valid(Number.isInteger(v) && v>=1 && v<=31);
        else if(k==='direction')valid(['in','out'].includes(v));
        else if(k==='transfers')valid(['include','only'].includes(v));
        else valid(['query','category','sub'].includes(k) && str(v,100));
      }
      valid(!(f.days && f.excludeDays || f.excludeDays?.length===31 || (f.days || f.excludeDays) && (f.from || f.to)));
      valid(!(f.min>f.max || f.from>f.to || f.sub && !f.category || f.transfers==='only' && f.category));
    }
  }
  return {
    analysis,report,validate,
    month:(accounts,data,ym)=>calculate(accounts,data,ym,true),
    series:(accounts,data,ym)=>calculate(accounts,data,ym,false)
  };
})();
