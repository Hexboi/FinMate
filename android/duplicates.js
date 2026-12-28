// Le chiavi esistenti di CartaBCC restano valide. Le proposte locali usano solo conto e ID.
const CardDuplicates=(()=>{
  'use strict';
  const native=k=>typeof k==='string' && /^[a-f0-9]{64}$/.test(k);
  const local=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  const manual=id=>Number.isSafeInteger(id) && id>0;
  const bank=id=>typeof id==='string' && /^(?:bcc|tasca|tr|bank[0-9a-f]{16})$/.test(id);
  const wallet=id=>id==='cash' || id==='satispay' || id==='invest' || /^w[1-9]\d{0,15}$/.test(id) && manual(Number(id.slice(1)));
  function validKey(key){
    if(native(key))return true;
    const parts=key.split(':'),[type,id,x,y]=parts;
    if(parts.length!==4)return false;
    if(type==='b')return bank(id) && local(x) && local(y) && x<y;
    const number=s=>manual(Number(s)) && String(Number(s))===s;
    return type==='m' && wallet(id) && number(x) && number(y) && Number(x)<Number(y);
  }
  function validate(value){
    if(value===undefined)return;
    if(Object.prototype.toString.call(value)!=='[object Object]' ||
        Object.entries(value).some(([k,v])=>!validKey(k) || (v!=='merge' && v!=='separate')))
      throw Error('Decisioni sui doppioni non valide.');
  }
  function forget(next,id){
    if(!next.cardDuplicates)return;
    const kept={...next.cardDuplicates};
    for(const k of Object.keys(kept)){
      if(k.startsWith('m:') && k.split(':').slice(2).includes(String(id)))delete kept[k];
    }
    next.cardDuplicates=kept;
  }

  // Una riga riservata rimane protetta anche se il collegamento è sospeso.
  function reserved(data){
    const used=new Set();
    function add(row){if(row)used.add(row.accountId+':'+(row.manualId ?? row.localId));}
    for(const pair of data.links || [])pair.forEach(add);
    for(const split of data.splits || []){
      add(split.source);
      for(const part of split.parts)add(part.peer);
    }
    for(const plan of [data.trPlan,data.investments])
      for(const item of plan?.items || [])used.add('tr:'+item.localId);
    return used;
  }

  const details=t=>JSON.stringify([t.date,t.dateKind,t.cents,t.title]);
  function eligible(t){
    if(!Number.isSafeInteger(t.cents) || !t.cents || t.currency!=='EUR' ||
      typeof t.title!=='string' || !t.title.trim() || !['operazione','contabile','valuta'].includes(t.dateKind) ||
      typeof t.date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(t.date) || t.date.startsWith('0000'))return false;
    const d=new Date(t.date);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===t.date;
  }

  function groups(data,accounts){
    if(!data)return [];
    const result=[], used=reserved(data), confirmed=new Map();
    for(const key of Object.keys(data.cardDuplicates || {})){
      if(native(key))continue;
      const [,id,x,y]=key.split(':');
      for(const row of [id+':'+x,id+':'+y])confirmed.set(row,confirmed.has(row)?null:key);
    }
    for(const account of accounts){
      const {id}=account, isManual=!!account.manual;
      if(!(isManual?wallet(id):bank(id)) || accounts.filter(a=>a.id===id).length!==1)continue;
      const uid=t=>isManual?t.manualId:t.localId;
      const pairs=new Map(), seen=new Set(), repeated=new Set(), signals=new Map();
      const marks=[], adjusted=new Map();
      for(const t of account.transactions || []){
        if(id==='invest'){
          if(t.valuation)marks.push(t);
          if(t.valuation || t.investment || t.localId || t.peer || t.transfer || t.plan || t.investRule)continue;
        }
        const identifier=uid(t);
        if(seen.has(identifier))repeated.add(identifier);
        seen.add(identifier);
        if(native(t.duplicateKey))signals.set(t.duplicateKey,(signals.get(t.duplicateKey) || 0)+1);
        if(!(isManual?manual(identifier):local(identifier)) || !eligible(t))continue;
        // Segnali nativi incompleti o incoerenti non diventano proposte locali.
        const marked=t.duplicateKey!==undefined || t.duplicateAuto!==undefined;
        if(marked && (id!=='tasca' || !native(t.duplicateKey) || typeof t.duplicateAuto!=='boolean'))continue;
        const token=marked?t.duplicateKey:details(t);
        if(!pairs.has(token))pairs.set(token,[]);
        pairs.get(token).push(t);
      }
      // Se arriva una terza copia, restano valide solo le coppie già scelte per ID.
      const known=new Map();
      for(const [token,rows] of pairs){
        if(rows.length<=2 || native(token))continue;
        const byId=new Map(rows.map(t=>[String(uid(t)),t]));
        for(const t of rows){
          const key=confirmed.get(id+':'+uid(t));
          if(!key)continue;
          const [, ,x,y]=key.split(':');
          if(byId.has(x) && byId.has(y) && confirmed.get(id+':'+x)===key && confirmed.get(id+':'+y)===key)
            known.set(key,[byId.get(x),byId.get(y)]);
        }
      }
      for(const [key,rows] of known)pairs.set(key,rows);
      marks.sort((a,b)=>a.date.localeCompare(b.date));
      let balance=account.balance?.cents;
      for(const [token,rows] of pairs){
        if(rows.length!==2 || rows.some(t=>repeated.has(uid(t))))continue;
        if(uid(rows[0])>uid(rows[1]))rows.reverse();
        const [a,b]=rows, fromBank=native(token);
        if(fromBank && (signals.get(token)!==2 || a.duplicateAuto!==b.duplicateAuto || details(a)!==details(b)))continue;
        const keyLocal=[isManual?'m':'b',id,uid(a),uid(b)].join(':');
        const key=fromBank?token:keyLocal;
        const [x,y]=rows.map(t=>data.categories?.items?.[isManual?'m:'+uid(t):'b:'+id+':'+uid(t)]);
        const [p,q]=rows.map(t=>used.has(id+':'+uid(t)) || t.transfer || t.linked || t.staleLink ||
          t.split || t.splitPeer || t.staleSplit || t.investment || t.valuation || t.plan);
        // Solo le coppie native sono in grado di preservare la gamba di un giroconto già riconosciuto.
        if(!fromBank && (p || q))continue;
        const keep=!(p || x) && (q || y)?b:a;
        const choice=data.cardDuplicates?.[key] ?? data.cardDuplicates?.[keyLocal];
        const automatic=fromBank && a.duplicateAuto===true;
        // La variazione è assorbita dalla prima valutazione che includeva la riga eliminata.
        const removed=keep===a?b:a;
        const mark=marks.find(m=>m.date>removed.date || m.date===removed.date &&
          (!m.included || m.included.includes('invest:'+removed.manualId)));
        const current=mark?(adjusted.get(mark) ?? mark.cents):balance;
        const nextCents=mark?current+keep.cents:balance-keep.cents;
        const blocked=!!((p && (q || y)) || (q && x) || (x && y && (x.id!==y.id || x.sub!==y.sub)) ||
          isManual && !(Number.isSafeInteger(current) && Number.isSafeInteger(nextCents)));
        const merged=!blocked && (choice?choice==='merge':automatic);
        if(isManual && merged){
          if(mark)adjusted.set(mark,nextCents);
          else balance=nextCents;
        }
        result.push({key,rows,merged,keep,manual:!!choice,automatic,blocked,accountId:id,
          isManual,archived:!!account.archived,separated:choice==='separate',mark,nextCents:isManual?nextCents:undefined});
      }
    }
    return result;
  }

  function apply(data,accounts){
    const changes=new Map(), balances=new Map();
    for(const {key,rows,merged,keep,separated,isManual,accountId,mark,nextCents} of groups(data,accounts)){
      if(merged && isManual){
        if(mark)changes.set(mark,{...mark,cents:nextCents});
        else balances.set(accountId,nextCents);
      }
      for(const t of rows){
        if(merged && t!==keep)changes.set(t,null);
        else if(merged || separated || t.duplicateKey!==key){
          const row={...t,duplicateKey:key};
          if(merged)row.duplicateMerged=true;
          if(separated)row.duplicateSeparated=true;
          changes.set(t,row);
        }
      }
    }
    if(!changes.size)return accounts;
    return accounts.map(a=>{
      const balance=balances.has(a.id)?{...a.balance,cents:balances.get(a.id)}:a.balance;
      const transactions=(a.transactions || []).map(t=>changes.has(t)?changes.get(t):t).filter(Boolean);
      return {...a,balance,transactions};
    });
  }

  function decide(data,accounts,key,keepId){
    const group=groups(data,accounts).find(g=>g.key===key);
    if(!group || group.archived || keepId!==null &&
        (group.blocked || keepId!==(group.isManual?group.keep.manualId:group.keep.localId)))
      throw Error('Verifica i movimenti e le modifiche della coppia.');
    const choices={...data.cardDuplicates,[key]:keepId===null?'separate':'merge'};
    if(native(key))delete choices['b:tasca:'+group.rows.map(t=>t.localId).join(':')];
    return {...data,cardDuplicates:choices};
  }

  return {validate,groups,apply,decide,forget};
})();
if(typeof module!=='undefined')module.exports=CardDuplicates;
