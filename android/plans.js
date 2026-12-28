// Scadenze di calendario. Completare un promemoria non genera movimenti.
const Plans = (() => {
  'use strict';
  const fields=['id','title','account','kind','cents','start','end','frequency','done'];
  const positive=n=>Number.isSafeInteger(n) && n>0;
  const check=ok=>{ if (!ok) throw Error('Dati della scadenza non validi.'); };
  const month=s=>typeof s==='string' && !s.startsWith('0000') && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  const day=86400000;
  function last(ym) {
    const y=Number(ym.slice(0,4)), m=Number(ym.slice(5));
    if (m===2) return y%4===0 && (y%100!==0 || y%400===0) ? 29 : 28;
    return [4,6,9,11].includes(m) ? 30 : 31;
  }
  function date(s) {
    return typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) && month(s.slice(0,7)) &&
      Number(s.slice(8))>=1 && Number(s.slice(8))<=last(s.slice(0,7));
  }

  // Calcolo diretto dal giorno iniziale, senza iterare sui mesi precedenti.
  function dates(p,ym) {
    if (ym<p.start.slice(0,7) || (p.end && ym>p.end.slice(0,7))) return [];
    if (p.frequency==='once') return ym===p.start.slice(0,7) ? [p.start] : [];
    if (p.frequency==='yearly' && ym.slice(5)!==p.start.slice(5,7)) return [];
    const limit=last(ym), weekly=p.frequency==='weekly';
    const first=weekly ? 1+((Date.parse(p.start)-Date.parse(ym+'-01'))/day%7+7)%7
      : Math.min(Number(p.start.slice(8)),limit);
    const result=[];
    for (let d=first;d<=limit;d+=7) {
      const value=ym+'-'+String(d).padStart(2,'0');
      if (value>=p.start && (!p.end || value<=p.end)) result.push(value);
      if (!weekly) break;
    }
    return result;
  }
  const occurs=(p,value)=>date(value) && dates(p,value.slice(0,7)).includes(value);
  const accounts=(data,all=false)=>[...Manual.bankIds(),...Manual.ids(data,all)];
  function validate(plans,data) {
    if (plans===undefined) return;
    check(Array.isArray(plans));
    const ids=new Set(), allowed=new Set(accounts(data,true));
    for (const p of plans) {
      check(p && typeof p==='object' && !Array.isArray(p) && Object.keys(p).length===fields.length &&
        fields.every(k=>Object.prototype.hasOwnProperty.call(p,k)));
      check(positive(p.id) && !ids.has(p.id) && positive(p.cents));
      ids.add(p.id);
      check(typeof p.title==='string' && p.title.trim() && p.title.length<=70);
      check(Manual.isBank(p.account) || allowed.has(p.account));
      check(['subscription','expense','income'].includes(p.kind));
      check(['once','weekly','monthly','yearly'].includes(p.frequency));
      check(date(p.start) && (p.end==='' || (date(p.end) && p.end>=p.start)));
      check(Array.isArray(p.done) && new Set(p.done).size===p.done.length);
      for (const value of p.done) check(occurs(p,value));
    }
  }

  function find(plans,id) {
    const i=plans.findIndex(p=>p.id===id);
    check(i>=0);
    return i;
  }
  function set(data,plan) {
    const plans=[...(data.plans || [])];
    check(plan && typeof plan.title==='string');
    let id=plan.id, i=plans.length;
    if (id==null) {
      const ids=new Set(plans.map(p=>p.id));
      id=1;
      while (ids.has(id)) id++;
    } else i=find(plans,id);
    const {account,kind,cents,start,end='',frequency}=plan;
    check(!Manual.archived(data,account));
    const next={id,title:plan.title.trim(),account,kind,cents,start,end,frequency,done:[]};
    validate([next],data);
    if (plans[i]) next.done=plans[i].done.filter(value=>occurs(next,value));
    else if (plan.done!==undefined) {
      check(Array.isArray(plan.done));
      next.done=plan.done.slice();
      validate([next],data);
    }
    plans[i]=next;
    return {...data,plans};
  }
  function remove(data,id) {
    const plans=[...(data.plans || [])];
    plans.splice(find(plans,id),1);
    return {...data,plans};
  }
  function toggle(data,id,value) {
    const plans=[...(data.plans || [])], i=find(plans,id), p=plans[i];
    check(occurs(p,value));
    const done=p.done.includes(value) ? p.done.filter(d=>d!==value) : [...p.done,value].sort();
    plans[i]={...p,done};
    return {...data,plans};
  }
  function rows(data,ym) {
    check(month(ym));
    const result=[];
    for (const p of data.plans || []) {
      for (const date of dates(p,ym)) result.push({...p,date,completed:p.done.includes(date)});
    }
    return result.sort((a,b)=>a.date.localeCompare(b.date) || a.title.localeCompare(b.title,'it') || a.id-b.id);
  }
  return {validate,set,remove,toggle,rows,accounts};
})();
