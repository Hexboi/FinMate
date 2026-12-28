// Compatibilità con i piani salvati prima del portafoglio manuale.
const TradePlan=(()=>{
  'use strict';
  function validate(data){
    const v=data.trPlan;
    if(v===undefined)return;
    Investments.validatePicks(v);
    if(Object.keys(v).length!==2 || v.items.some(i=>i.cents>=0))throw Error('Piano TR non valido.');
  }
  const eligible=t=>Investments.eligible(t) && t.cents<0;
  function settings(data,accounts){
    return data.investments || data.trPlan || {items:[],rules:[]};
  }
  // Le regole di investimento si attivano esclusivamente su scelta del titolare.
  function choose(data,accounts,t,include,repeat=false){
    if(!(eligible(t) || (!include && t?.investment)))throw Error('Addebito non disponibile.');
    return Investments.set(data,accounts,t,include,repeat);
  }
  function apply(data,accounts){
    if(data.investments || data.trPlan)return Investments.apply(data,accounts);
    const cash=accounts.find(a=>a.id==='tr')?.transactions;
    if(!cash?.length)return accounts;
    const ids=Transfers.rows.index(accounts);
    const transactions=cash.map(t=>eligible(t) && ids.get(Transfers.rows.key('tr',t)) &&
      !data.categories?.items?.['b:tr:'+t.localId] && !Categories.hasRule(data,t)?{...t,planCandidate:true}:t);
    return accounts.map(a=>a.id==='tr'?{...a,transactions}:a);
  }
  return {validate,settings,choose,stop:Investments.stop,apply,eligible};
})();
