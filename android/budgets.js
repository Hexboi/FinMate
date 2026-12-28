// Un limite in centesimi per ogni mese. Quello specifico prevale sul ricorrente.
const Budgets = (() => {
  'use strict';
  const targets=data=>new Map([['all',{id:'all',name:typeof L==='function'?L('Totale spese'):'Totale spese'}],...Categories.listFor(data,true)
    .filter(c=>c.id!=='income' && c.id!=='transfer').map(c=>[c.id,c])]);
  const check=ok=>{ if (!ok) throw Error('Limite mensile non valido.'); };
  const month=ym=>typeof ym==='string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym) && !ym.startsWith('0000');
  const period=key=>key==='recurring' || month(key);
  const amount=cents=>Number.isSafeInteger(cents) && cents>0;
  const object=value=>Object.prototype.toString.call(value)==='[object Object]';

  function validate(budgets,data) {
    if (budgets===undefined) return;
    const available=targets(data);
    check(object(budgets));
    for (const [ym,limits] of Object.entries(budgets)) {
      check(period(ym) && object(limits));
      for (const [id,cents] of Object.entries(limits)) check(available.has(id) && amount(cents));
    }
  }

  function set(data,ym,id,cents) {
    const c=targets(data).get(id);
    check(period(ym) && c && (!c.archived || data.budgets?.[ym]?.[id]!==undefined) &&
      (cents===null || amount(cents)));
    const budgets={...data.budgets}, limits={...budgets[ym]};
    if (cents===null) delete limits[id];
    else limits[id]=cents;
    if (Object.keys(limits).length) budgets[ym]=limits;
    else delete budgets[ym];
    return {...data,budgets};
  }

  // Un ricorrente copre anche i mesi con un'eccezione. Un limite singolo occupa solo il suo mese.
  function occupied(data,ym) {
    const budgets=data.budgets || {}, ids=new Set();
    const periods=ym==='recurring'?Object.values(budgets):[budgets.recurring,budgets[ym]];
    for (const limits of periods) if (limits) for (const id of Object.keys(limits)) ids.add(id);
    return ids;
  }

  function move(data,ym,from,to,cents) {
    check(amount(data.budgets?.[ym]?.[from]) && amount(cents));
    if (occupied(data,ym).has(to)) throw Error('Questa categoria ha già un budget per il periodo scelto.');
    return set(set(data,ym,from,null),ym,to,cents);
  }

  function level(spent,limit) {
    if (spent===null) return 'unknown';
    if (spent>limit) return 'over';
    if (spent===limit) return 'reached';
    // Primo centesimo che raggiunge l'80%, senza moltiplicazioni fuori intervallo.
    return spent>=limit-Math.floor(limit/5) ? 'near' : 'ok';
  }

  function rows(data,accounts,ym) {
    check(month(ym));
    const limits={...data.budgets?.recurring,...data.budgets?.[ym]};
    if (!Object.keys(limits).length) return [];
    const {available,expenses,categories}=Stats.month(accounts,data,ym);
    const totals=new Map(categories.map(c=>[c.id,c.cents]));
    totals.set('all',expenses);
    const result=[];
    for (const [id,{name}] of targets(data)) {
      if (!Object.prototype.hasOwnProperty.call(limits,id)) continue;
      const limit=limits[id], spent=available ? (totals.get(id) || 0) : null;
      result.push({id,name,limit,spent,remaining:available?limit-spent:null,level:level(spent,limit),available});
    }
    return result;
  }
  const over=rows=>rows.filter(r=>r.level==='over').map(r=>r.id);
  return {set,move,occupied,rows,over,validate,targets};
})();
