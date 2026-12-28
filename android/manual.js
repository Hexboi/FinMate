// Script classico condiviso dalla WebView e dai test. Nessun accesso a DOM o memoria locale.
const Manual = (() => {
  'use strict';
  const builtIn=['satispay','cash'];
  const standard={bcc:'BCC',tasca:'TASCA',tr:'Trade Republic',satispay:'Satispay',cash:'Contanti',invest:'Titoli TR'};
  const has=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const object=v=>Object.prototype.toString.call(v)==='[object Object]';
  const extra=id=>typeof id==='string' && /^w[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id.slice(1)));
  const isWallet=id=>builtIn.includes(id) || id==='invest' || extra(id);
  // Il registro bancario deriva dalla copia nativa. Nel backup manuale restano solo riferimenti locali.
  const isBank=id=>typeof id==='string' && /^(?:bcc|tasca|tr|bank[0-9a-f]{16})$/.test(id);
  const banks=new Map();
  const bankIds=()=>Array.from(banks.keys());
  function setBanks(list,demo=false){
    banks.clear();
    const selected=[];
    const clean=value=>typeof value==='string'?tidy(value.replace(/[\p{Cc}\u200B-\u200F\u202A-\u202E\u2066-\u2069]/gu,' ')):'';
    for(const a of list){
      if(!isBank(a?.id) || banks.has(a.id))continue;
      const card=a.kind==='card' || a.id==='tasca';
      const fallback=card?'Carta':'Conto bancario';
      const name=clean(a.name) || clean(a.bank) || standard[a.id] || (typeof L==='function'?L(fallback):fallback);
      banks.set(a.id,{name,card});
      // I movimenti di prova sono visibili, ma sono privi dei riferimenti necessari per
      // giroconti, doppioni, categorie, investimenti e divisioni nell'archivio personale.
      selected.push(demo?{...a,demo:true,transactions:(a.transactions || []).map(
        ({localId,duplicateKey,duplicateAuto,...tx})=>tx)}:a);
    }
    return selected;
  }
  const archived=(data,id)=>!!data?.wallets?.archived?.includes(id);
  function names(data){
    const custom=data?.wallets?.names;
    // Un vecchio portafoglio personalizzato può già avere il nuovo nome.
    const invest=Object.values(custom || {}).some(n=>key(n)==='investimenti tr')?standard.invest:'Investimenti TR';
    const defaults=typeof L==='function'?{...standard,cash:L(standard.cash),invest:L(invest)}:{...standard,invest};
    const result={...defaults,...custom};
    // Un nome fornito dalla banca può coincidere con un altro conto o con un portafoglio.
    const taken=new Set(Object.entries(result).filter(([id])=>!isBank(id) || custom?.[id]).map(([,s])=>key(s)));
    for(const [id,bank] of banks){
      if(custom?.[id])continue;
      let name=bank.name, count=1;
      while(taken.has(key(name)))name=bank.name+' ('+(++count)+')';
      taken.add(key(name));
      result[id]=name;
    }
    return result;
  }
  function naturalIds(data) {
    const more=Object.keys(data?.opening || {}).filter(id=>id==='invest' || extra(id));
    return [...builtIn.filter(id=>!data?.opening || has(data.opening,id)),...more];
  }
  // Il riordino è solo visivo. Non cambia la destinazione dei nuovi movimenti.
  const defaultWallet=data=>naturalIds(data).find(id=>id!=='invest' && !archived(data,id)) || 'satispay';
  function ids(data,includeArchived=false) {
    const remaining=new Set(naturalIds(data));
    const ordered=(data?.wallets?.order || []).filter(id=>remaining.delete(id));
    return [...ordered,...remaining].filter(id=>includeArchived || !archived(data,id));
  }
  function wallets(data,includeArchived=false) {
    const all=names(data);
    return ids(data,includeArchived).map(id=>({id,name:all[id],archived:archived(data,id)}));
  }
  const labels = {in:'Entrata',out:'Uscita',transfer:'Giroconto'};
  // Le installazioni nuove hanno solo Contanti. I vecchi registri conservano anche Satispay.
  const fresh = () => ({opening:{cash:0},entries:[],nextId:1});
  const empty = () => ({opening:{satispay:0,cash:0},entries:[],nextId:1});
  const valid = value => { if (!value) throw Error('Dati del portafoglio non validi.'); };
  const integer = value => { valid(Number.isSafeInteger(value)); return value; };

  // Componi le cifre prima di convertire in numero, evitando arrotondamenti decimali.
  function parseCents(text) {
    if (typeof text !== 'string') return null;
    const input = text.trim().replace(/^−/,'-');
    const parts = /^([+-]?)\s*(€\s*)?(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?\s*(€)?$/.exec(input)
      || /^([+-]?)\s*(€\s*)?(\d+)\.(\d{1,2})\s*(€)?$/.exec(input);
    if (!parts || (parts[2] && parts[5])) return null;
    const cents = Number(parts[3].replace(/\./g,'') + (parts[4] || '').padEnd(2,'0'));
    if (!Number.isSafeInteger(cents)) return null;
    return cents && parts[1] === '-' ? -cents : cents;
  }

  const tidy=name=>name.normalize('NFC').trim().replace(/\s+/g,' ');
  const key=name=>name.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  const metadata=()=>({nextId:1,names:{},archived:[]});
  // Solo chiavi di catalogo negli archivi, mai markup, URL o colori arbitrari.
  const colors={
    teal:['Petrolio','#087366'],green:['Verde','#277544'],blue:['Blu','#0050B5'],indigo:['Indaco','#4551AF'],
    violet:['Viola','#803F9C'],rose:['Lampone','#AE3565'],red:['Rosso','#EF493F'],amber:['Ambra','#A85A0E'],
    slate:['Ardesia','#455B71'],black:['Nero','#15171B']
  };
  const icons={
    wallet:['Portafoglio','teal'],cash:['Contanti','green'],card:['Carta','indigo'],bank:['Banca','slate'],
    savings:['Salvadanaio','rose'],invest:['Investimenti','teal'],travel:['Viaggi','blue'],work:['Lavoro','amber'],
    home:['Casa','violet'],gift:['Regali','rose'],satispay:['Satispay','red'],paypal:['PayPal','blue'],
    tr:['Trade Republic','black'],bcc:['BCC','blue'],tasca:['CartaBCC','indigo'],
    revolut:['Revolut','black'],mastercard:['Mastercard','black'],visa:['Visa','indigo']
  };
  function style(data,id) {
    const icon=has(standard,id)?id:isBank(id)?(banks.get(id)?.card?'card':'bank'):'wallet';
    return {...(data?.wallets?.styles?.[id] || {icon,color:icons[icon][1]})};
  }
  function checkStyle(value) {
    valid(object(value) && Object.keys(value).length===2 &&
      typeof value.icon==='string' && has(icons,value.icon) &&
      typeof value.color==='string' && has(colors,value.color));
  }
  function putStyle(meta,id,value) {
    checkStyle(value);
    const base=style(null,id);
    if(value.icon===base.icon && value.color===base.color) {
      if (meta.styles) {
        delete meta.styles[id];
        if (!Object.keys(meta.styles).length) delete meta.styles;
      }
    } else {
      if (!meta.styles) meta.styles={};
      meta.styles[id]={icon:value.icon,color:value.color};
    }
  }
  function setStyle(data,id,value) {
    const next=copy(data);
    valid(typeof id==='string' && (isWallet(id)?has(next.opening,id):isBank(id)));
    if (!next.wallets) next.wallets=metadata();
    putStyle(next.wallets,id,value);
    return checked(next);
  }
  function checkWallets(data) {
    const {opening,wallets:meta=metadata()}=data;
    valid(object(opening) && has(opening,'cash'));
    valid(object(meta) && Object.keys(meta).length===3+Number(has(meta,'styles'))+Number(has(meta,'order')) && integer(meta.nextId)>0 &&
      object(meta.names) && Array.isArray(meta.archived));
    for (const [id,cents] of Object.entries(opening)) {
      valid(isWallet(id));
      integer(cents);
      if (extra(id)) valid(Number(id.slice(1))<meta.nextId && has(meta.names,id));
    }
    if(has(meta,'styles')) {
      valid(object(meta.styles));
      for(const [id,value] of Object.entries(meta.styles)) {
        valid(isWallet(id)?has(opening,id):isBank(id));
        checkStyle(value);
      }
    }
    if (has(meta,'order')) valid(Array.isArray(meta.order) && new Set(meta.order).size===meta.order.length &&
      Array.from(meta.order).every(id=>isWallet(id) && has(opening,id)));
    const hidden=new Set(meta.archived);
    valid(hidden.size===meta.archived.length &&
      meta.archived.every(id=>isWallet(id) && has(opening,id)));
    if (hidden.has('invest') && data.investments?.rules?.length)
      throw Error('Disattiva le regole automatiche dei titoli prima di archiviare il portafoglio.');
    if (!ids(data).some(id=>id!=='invest'))
      throw Error('Mantieni attivo almeno un portafoglio per le registrazioni.');
    const used=new Map(Object.entries(standard).filter(([id])=>has(opening,'satispay') || !isBank(id) && id!=='satispay').map(([id,name])=>[key(name),id]));
    for (const [id,name] of Object.entries(meta.names)) {
      valid(isWallet(id)?has(opening,id):isBank(id));
      if (typeof name!=='string' || name.length>40 || tidy(name)!==name || !/[\p{L}\p{N}]/u.test(name) ||
          /[\p{Cc}\u200B-\u200F\u202A-\u202E\u2066-\u2069]/u.test(name))
        throw Error('Usa un nome di massimo 40 caratteri con almeno una lettera o un numero.');
      const k=key(name);
      if (used.has(k) && used.get(k)!==id)
        throw Error('Nome già in uso o riservato. Controlla anche i portafogli archiviati.');
      used.set(k,id);
    }
  }

  // Solo i vecchi giroconti fra i due portafogli originali hanno destinazione implicita.
  function destination({kind,wallet,to}) {
    if (kind!=='transfer') return;
    if (to!==undefined) return to;
    if (wallet==='cash') return 'satispay';
    if (wallet==='satispay') return 'cash';
  }
  const editable=(data,e)=>!archived(data,e.wallet) && !archived(data,destination(e));
  function entry({wallet,kind,cents,date,title='',to},id,opening) {
    valid(integer(id)>0 && typeof wallet==='string' && has(opening,wallet) && ['in','out','transfer'].includes(kind));
    valid(integer(cents)>0 && typeof title==='string' && title.length<=200);
    valid(typeof date==='string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
      Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date);
    const e={id,wallet,kind,cents,date,title:title.trim()};
    if (kind==='transfer') {
      if (to!==undefined) e.to=to;
      const peer=destination(e);
      valid(typeof peer==='string' && peer!==wallet && has(opening,peer));
    }
    return e;
  }

  function copy(data) {
    if (data == null || (object(data) && !Object.keys(data).length)) return empty();
    const {opening,entries,nextId,wallets:meta}=data;
    valid(Array.isArray(entries) && integer(nextId)>0);
    checkWallets(data);
    const seen=new Set();
    const next={...data,opening:{...opening},entries:entries.map(e=>{
      valid(e.id<nextId && !seen.has(e.id) && (e.kind==='transfer' || !has(e,'to')));
      seen.add(e.id);
      return entry(e,e.id,opening);
    })};
    if (meta) {
      next.wallets={nextId:meta.nextId,names:{...meta.names},archived:[...meta.archived]};
      if (meta.styles) next.wallets.styles={...meta.styles};
      if (meta.order) next.wallets.order=meta.order.slice();
    }
    return next;
  }

  // Gli archiviati restano nello storico e nel patrimonio, anche con saldo diverso da zero.
  function project(data) {
    const accounts=wallets(data,true).map(w=>({...w,manual:true,status:'manual',
      balance:{cents:data.opening[w.id],currency:'EUR',type:'MANUAL'},transactions:[]}));
    const byId=new Map(accounts.map(a=>[a.id,a]));
    function post(e,id,cents,peer) {
      const account=byId.get(id);
      account.balance.cents=integer(account.balance.cents+cents);
      const row={manualId:e.id,cents,currency:'EUR',title:e.title || labels[e.kind],
        date:e.date,dateKind:'operazione'};
      if(!e.title && typeof L==='function')row.displayTitle=L(labels[e.kind]);
      if (peer) Object.assign(row,{transfer:'matched',peer});
      account.transactions.push(row);
    }
    for (const e of data.entries) {
      if (e.kind==='transfer') {
        const other=destination(e);
        post(e,e.wallet,-e.cents,other);
        post(e,other,e.cents,e.wallet);
      } else post(e,e.wallet,e.kind==='in'?e.cents:-e.cents);
    }
    accounts.reduce((sum,a)=>integer(sum+a.balance.cents),0);
    return accounts;
  }

  const accounts=data=>project(copy(data));
  function checked(next) {
    checkWallets(next);
    project(next);
    return next;
  }
  function setOpening(data,wallet,cents) {
    const next=copy(data);
    valid(isWallet(wallet) && (wallet==='invest' || has(next.opening,wallet)) && !archived(next,wallet));
    next.opening[wallet]=integer(cents);
    return checked(next);
  }
  function create(data,name,cents=0,appearance) {
    const next=copy(data);
    const meta=next.wallets=next.wallets || metadata();
    const id='w'+meta.nextId++;
    meta.names[id]=tidy(name);
    next.opening[id]=integer(cents);
    if (appearance!==undefined) putStyle(meta,id,appearance);
    return checked(next);
  }
  function rename(data,id,name) {
    const next=copy(data);
    valid(typeof id==='string' && (isWallet(id)?has(next.opening,id):isBank(id)));
    const meta=next.wallets=next.wallets || metadata();
    const label=tidy(name);
    if ((isBank(id)?names()[id]:standard[id])===label) delete meta.names[id];
    else meta.names[id]=label;
    return checked(next);
  }
  function reorder(data,orderedIds) {
    const next=copy(data);
    valid(Array.isArray(orderedIds) && orderedIds.length);
    const hidden=archived(next,orderedIds[0]), all=ids(next,true);
    const expected=new Set(all.filter(id=>archived(next,id)===hidden));
    valid(orderedIds.length===expected.size && Array.from(orderedIds).every(id=>expected.delete(id)));
    const meta=next.wallets=next.wallets || metadata();
    let index=0;
    meta.order=all.map(id=>archived(next,id)===hidden?orderedIds[index++]:id);
    return checked(next);
  }
  function archive(data,id,hide=true) {
    const next=copy(data);
    valid(isWallet(id) && has(next.opening,id) && typeof hide==='boolean');
    const meta=next.wallets=next.wallets || metadata();
    meta.archived=meta.archived.filter(x=>x!==id);
    if (hide) {
      meta.archived.push(id);
      if (next.preferences?.wallet===id)
        next.preferences={...next.preferences,wallet:ids(next).find(x=>x!=='invest')};
    }
    return checked(next);
  }
  function canDelete(data,id) {
    const references=r=>r?.accountId===id;
    return extra(id) && data?.opening?.[id]===0 && data.preferences?.wallet!==id &&
      ids(data).some(x=>x!==id && x!=='invest') &&
      !data.entries.some(e=>e.wallet===id || destination(e)===id) &&
      !data.plans?.some(p=>p.account===id) && !data.links?.some(pair=>pair.some(references)) &&
      !data.splits?.some(s=>references(s.source) || s.parts.some(p=>references(p.peer)));
  }
  function deleteWallet(data,id) {
    const next=copy(data);
    valid(canDelete(next,id));
    delete next.opening[id];
    if (next.wallets.order) next.wallets.order=next.wallets.order.filter(x=>x!==id);
    delete next.wallets.names[id];
    if (next.wallets.styles) putStyle(next.wallets,id,style(null,id));
    next.wallets.archived=next.wallets.archived.filter(x=>x!==id);
    return checked(next);
  }
  function position(data,id) {
    const index = data.entries.findIndex(e=>e.id===id);
    valid(index>=0);
    return index;
  }
  function forget(next,id) {
    if(!next.categories)return;
    const items={...next.categories.items};
    delete items['m:'+id];
    next.categories={...next.categories,items};
  }
  function save(data,item) {
    const next=copy(data);
    valid(editable(next,item));
    if (item.id==null) {
      next.entries.unshift(entry(item,next.nextId,next.opening));
      next.nextId=integer(next.nextId+1);
    } else {
      const index=position(next,item.id);
      valid(editable(next,next.entries[index]));
      if (next.entries[index].kind!==item.kind) forget(next,item.id);
      next.entries[index]=entry(item,item.id,next.opening);
      if(typeof CardDuplicates!=='undefined')CardDuplicates.forget(next,item.id);
    }
    return checked(next);
  }
  function remove(data,id) {
    const next=copy(data), i=position(next,id);
    valid(editable(next,next.entries[i]));
    next.entries.splice(i,1);
    forget(next,id);
    if(typeof CardDuplicates!=='undefined')CardDuplicates.forget(next,id);
    return checked(next);
  }
  return {empty,fresh,isBank,setBanks,bankIds,parseCents,accounts,setOpening,save,remove,isWallet,ids,wallets,names,archived,
    destination,editable,create,rename,archive,reorder,defaultWallet,canDelete,deleteWallet,colors,icons,style,setStyle};
})();
