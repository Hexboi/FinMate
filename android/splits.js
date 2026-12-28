// Una riga di estratto conto resta intera. Le quote sono una vista per statistiche e budget.
const Splits=(()=>{
  'use strict';
  const {key,tag,ref,same,valid,free,index,opposite,wallet,checkRef,reserved,active}=Transfers.rows;
  const check=ok=>{if(!ok)throw Error('Verifica importi, categorie e movimenti collegati.');};
  const fields=(v,...keys)=>v && typeof v==='object' && !Array.isArray(v) &&
    Object.keys(v).length===keys.length && keys.every(k=>Object.prototype.hasOwnProperty.call(v,k));
  const amount=(t,cents)=>Number.isSafeInteger(cents) && cents>0 && cents<Math.abs(t.cents);
  const signed=(t,cents)=>t.cents<0?-cents:cents;

  function validate(splits,entries,links,data){
    if(splits===undefined)return;
    check(Array.isArray(splits));
    const used=reserved({links}), manual=new Map((entries || []).map(e=>[e.id,e]));
    for(const split of splits){
      check(fields(split,'source','parts'));
      const {source,parts}=split;
      checkRef(source,used,manual);
      check(Array.isArray(parts) && parts.length>=2);
      let left=Math.abs(source.cents);
      for(const p of parts){
        check(p && amount(source,p.cents) && p.cents<=left);
        left-=p.cents;
        if(fields(p,'cents','peer')){
          checkRef(p.peer,used,manual);
          check(p.peer.accountId!==source.accountId && p.peer.cents===-signed(source,p.cents));
        }else check(fields(p,'cents','id','sub') && typeof p.sub==='string' && p.id!=='transfer' &&
          Categories.validChoice(data,p.id,p.sub));
      }
      check(left===0);
    }
  }

  function find(data,id,t){
    const k=key(id,t);
    return k && data.splits?.find(s=>tag(s.source)===k || s.parts.some(p=>p.peer && tag(p.peer)===k)) || null;
  }
  const has=(data,id,t)=>!!find(data,id,t);
  const editable=(data,s)=>active(data,s.source.accountId) &&
    s.parts.every(p=>!p.peer || active(data,p.peer.accountId));
  function remove(data,id,t){
    const old=find(data,id,t);
    check(old && editable(data,old));
    // Anche una controparte creata dalla schermata resta una normale registrazione.
    return {...data,splits:data.splits.filter(s=>s!==old)};
  }

  // Una controparte ambigua, cambiata o già abbinata dalla banca sospende l'intero frazionamento.
  function apply(data,accounts){
    if(!data.splits?.length)return accounts;
    const rows=index(accounts), marks=new Map();
    for(const {source,parts} of data.splits){
      const peers=parts.filter(p=>p.peer).map(p=>p.peer), refs=[source,...peers];
      if(!refs.every(r=>{
        const current=rows.get(tag(r))?.t;
        return current && free(current) && same(current,r);
      })){
        for(const r of refs)marks.set(tag(r),{staleSplit:true});
        continue;
      }
      const split=parts.map(p=>({date:source.date,currency:'EUR',cents:signed(source,p.cents),
        ...(p.peer?{transfer:'matched',peer:p.peer.accountId}:
          {category:{...Categories.resolve(data,p.id,p.sub),source:'manual'}})}));
      marks.set(tag(source),{split,transfer:undefined,peer:undefined});
      for(const r of peers)marks.set(tag(r),{transfer:'matched',peer:source.accountId,linked:true,splitPeer:true});
    }
    return accounts.map(a=>({...a,transactions:(a.transactions || []).map(t=>{
      const mark=marks.get(key(a.id,t));
      return mark?{...t,...mark}:t;
    })}));
  }

  // In modifica sono disponibili anche le quote di questo movimento, mai quelle altrui.
  function context(data,accounts,id,t){
    const k=key(id,t);
    if(!k || Transfers.rows.grouped(t) || t.investment || t.valuation || !active(data,id) || !valid(t) || Math.abs(t.cents)<2 || t.transfer==='matched' || t.linked || t.staleLink)return;
    const old=find(data,id,t);
    if(old && (tag(old.source)!==k || !same(old.source,t) || !editable(data,old)))return;
    const rows=index(accounts), origin=rows.get(k), current=origin?.t, used=reserved(data,old);
    if(!current || current.investment || current.valuation || origin.a.archived || !same(current,t) || current.title!==t.title || used.has(k) ||
        current.transfer==='matched' || current.linked || current.staleLink)return;
    const own=new Set((old?.parts || []).filter(p=>p.peer).map(p=>tag(p.peer)));
    function available(r){
      if(!r || r.a.id===id || r.a.archived || !active(data,r.a.id))return false;
      const k=key(r.a.id,r.t);
      return !used.has(k) && valid(r.t) && (free(r.t) || own.has(k) &&
        (r.t.splitPeer || r.t.staleSplit && !r.t.linked && !r.t.staleLink && r.t.transfer!=='matched'));
    }
    return {old,rows,available};
  }
  const canSet=(data,accounts,id,t)=>!!context(data,accounts,id,t);

  function candidates(data,accounts,id,t,cents,allDates=false){
    if(!amount(t,cents))return [];
    const c=context(data,accounts,id,t);
    if(!c)return [];
    const part={cents:signed(t,cents),date:t.date};
    const distance=r=>Math.abs(Date.parse(r.t.date)-Date.parse(t.date));
    return [...c.rows.values()].filter(r=>r && r.t.cents===-part.cents && c.available(r) &&
      (allDates || opposite(part,r.t))).sort((a,b)=>distance(a)-distance(b));
  }

  function missing(data,accounts,id,t,cents,dest,date){
    if(!amount(t,cents) || !wallet(dest) || dest===id)return false;
    const account=accounts.find(a=>a.id===dest), part={cents:signed(t,cents),currency:'EUR',date};
    if(!account || account.archived || !active(data,dest) || !valid(part))return false;
    // La data scelta può differire dalla data dell'addebito, ad esempio per un rimborso.
    const duplicate=r=>key(dest,r) && r.cents===-part.cents && (!valid(r) || opposite(part,r));
    return !(account.transactions || []).some(duplicate) &&
      !Manual.accounts(data).find(a=>a.id===dest).transactions.some(duplicate);
  }
  function canCreate(data,accounts,id,t,cents,dest,date=t.date){
    return canSet(data,accounts,id,t) && missing(data,accounts,id,t,cents,dest,date);
  }

  function set(data,accounts,id,t,parts){
    const c=context(data,accounts,id,t);
    check(c && Array.isArray(parts) && parts.length>=2);
    const previous=c.old?.parts.slice() || [];
    let next=data;
    const saved=parts.map(p=>{
      check(p && amount(t,p.cents));
      const {cents}=p;
      if(fields(p,'cents','create') || fields(p,'cents','create','date')){
        const {create:dest,date=t.date}=p;
        check(missing(next,accounts,id,t,cents,dest,date));
        const title=(t.cents<0?'Trasferimento da ':'Trasferimento verso ')+Manual.names(data)[id];
        next=Manual.save(next,{wallet:dest,cents,date,title,kind:t.cents<0?'in':'out'});
        return {cents,peer:{accountId:dest,manualId:next.entries[0].id,date,currency:'EUR',cents:-signed(t,cents)}};
      }
      if(fields(p,'cents','peer')){
        const row=p.peer && c.rows.get(tag(p.peer));
        check(c.available(row) && same(row.t,p.peer) && (p.peer.title===undefined || p.peer.title===row.t.title));
        return {cents,peer:ref(row.a.id,row.t)};
      }
      check(fields(p,'cents','id') || fields(p,'cents','id','sub'));
      const {id:category,sub=''}=p, choice=Categories.resolve(data,category,sub);
      if(choice.archived || choice.subArchived){
        const i=previous.findIndex(q=>q.id===category && q.sub===sub);
        check(i>=0);
        previous.splice(i,1);
      }
      return {cents,id:category,sub};
    });
    const splits=[...(data.splits || []).filter(s=>s!==c.old),{source:ref(id,t),parts:saved}];
    validate(splits,next.entries,next.links,next);
    return {...next,splits};
  }
  return {validate,apply,has,find,editable,remove,canSet,candidates,canCreate,set};
})();
