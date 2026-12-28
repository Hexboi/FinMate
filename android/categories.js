// Script classico condiviso fra WebView e test. Usa solo il titolo visibile e gli ID locali.
const Categories = (() => {
  'use strict';
  // Le espressioni si applicano ai titoli normalizzati e a parole intere.
  const catalog = [
    ['groceries','Spesa alimentare','#26734C',{
      'Supermercato':/supermercat[oi]|ipermercat[oi]|esselunga|conad|coop|ipercoop|eurospin|lidl|aldi|carrefour|despar|interspar|eurospar|famila|penny market|md discount|spesa alimentare/,
      'Alimentari':/alimentari|ortofrutta|macelleria|pescheria|fruttivendolo/,
      'Panetteria':/panetteria|panificio|forno artigianale/
    }],
    ['food','Bar e ristoranti','#994921',{
      'Consegne a domicilio':/deliveroo|just eat|glovo|uber eats/,
      'Pizzeria':/pizzeria|pizza/,
      'Ristorante':/ristorante|trattoria|osteria|ristorazione|sushi|pranzo|cena/,
      'Fast food':/mcdonald s|mcdonalds|mc donald s|burger king|kfc|piadineria/,
      'Caffetteria':/bar|caffe|caffetteria|pasticceria|gelateria|colazione|starbucks/
    }],
    ['home','Casa','#7C4A80',{
      'Affitto':/affitto|canone di locazione/,
      'Mutuo':/rata mutuo|mutuo casa/,
      'Condominio':/condominio|spese condominiali/,
      'Arredamento':/ikea|mondo convenienza|arredamento/,
      'Manutenzione':/ferramenta|idraulico|elettricista|leroy merlin|bricoman/
    }],
    ['bills','Bollette e utenze','#885600',{
      'Luce e gas':/enel energia|enel|servizio elettrico nazionale|plenitude|edison energia|bolletta (?:luce|gas)|energia elettrica|hera comm/,
      'Acqua':/acquedotto|servizio idrico|bolletta acqua/,
      'Telefono e internet':/vodafone|windtre|wind tre|iliad|fastweb|tim|telecom italia|ricarica telefonica|very mobile/
    }],
    ['transport','Trasporti','#225F99',{
      'Carburante':/carburante|benzina|benzinaio|gasolio|diesel|rifornimento|eni station|ip station|q8|esso|tamoil/,
      'Treni e mezzi pubblici':/trenitalia|trenord|italo treno|tper|start romagna|abbonamento autobus|biglietto treno|metropolitana/,
      'Pedaggi e parcheggi':/telepass|autostrade per l italia|pedaggio|parcheggio|easypark/,
      'Taxi':/taxi|uber|freenow/,
      'Manutenzione veicolo':/autofficina|gommista|autolavaggio|revisione auto/
    }],
    ['health','Salute','#B33951',{
      'Farmacia':/farmacia|farmacie|parafarmacia|farmaci/,
      'Visite ed esami':/visita medica|dentista|odontoiatra|fisioterapia|poliambulatorio|analisi cliniche|ticket sanitario|ausl/,
      'Ottica':/ottica|occhiali/
    }],
    ['leisure','Tempo libero','#713FAC',{
      'Abbonamenti digitali':/netflix|spotify|disney plus|prime video|amazon prime|youtube premium|dazn|apple music/,
      'Cinema e spettacoli':/cinema|teatro|concerto|ticketone|uci cinemas/,
      'Sport':/palestra|piscina|abbonamento sportivo|decathlon/,
      'Giochi':/steam games|playstation store|nintendo eshop/
    }],
    ['shopping','Acquisti','#A23872',{
      'Acquisti online':/amazon|amzn|ebay|aliexpress|temu/,
      'Abbigliamento':/abbigliamento|calzature|zalando|zara|h m|oviesse|primark/,
      'Elettronica':/mediaworld|unieuro|euronics|apple store/,
      'Cura personale':/parrucchiere|barbiere|estetista|profumeria|sephora/
    }],
    ['travel','Viaggi','#007582',{
      'Alloggio':/hotel|albergo|airbnb|booking com|bed and breakfast/,
      'Voli':/ryanair|easyjet|ita airways|lufthansa|biglietto aereo/,
      'Noleggio':/autonoleggio|noleggio auto/
    }],
    ['education','Istruzione','#3F587E',{
      'Scuola e università':/universita|tasse universitarie|mensa scolastica|retta scolastica|asilo nido/,
      'Libri e materiale':/libreria|cartoleria|libri scolastici/,
      'Corsi':/corso di formazione|udemy|coursera/
    }],
    ['family','Famiglia e animali','#81533B',{
      'Bambini':/baby sitter|babysitter|pannolini|giocattoli/,
      'Animali':/veterinario|clinica veterinaria|arcaplanet|zooplus/,
      'Regali':/regalo|regali/
    }],
    ['finance','Banca e assicurazioni','#46646D',{
      'Costi bancari':/commissioni bancarie|commissione bonifico|canone (?:carta|conto)|spese tenuta conto/,
      'Assicurazioni':/assicurazione|assicurazioni|polizza|rc auto/,
      'Finanziamenti':/rata finanziamento|rata prestito/
    }],
    ['tax','Imposte e tasse','#685C48',{
      'Imposte':/f24|imposta di bollo|irpef|imu|tari|agenzia delle entrate/,
      'Bollo auto':/bollo auto|tassa automobilistica/,
      'Sanzioni':/multa|sanzione amministrativa/
    }],
    ['income','Entrate','#13765A',{
      'Stipendio':/stipendio|stipendi|retribuzione|emolumenti|busta paga/,
      'Pensione':/pensione/,
      'Rimborsi':/rimborso|rimborsi|storno|cashback/,
      'Interessi e dividendi':/interessi attivi|dividendo|dividendi|cedola/,
      'Bonifici ricevuti':/bonifico/
    }],
    ['transfer','Giroconti','#446B94',{}],
    ['other','Altro','#5E6570',{}]
  ];
  // Per le sottocategorie predefinite il vecchio nome resta la chiave anche dopo una rinomina.
  const list=catalog.map(([id,name,color,subs])=>({
    id,name,icon:id,color,archived:false,subs:Object.keys(subs),
    options:Object.keys(subs).map(key=>({id:key,name:key,archived:false}))
  }));
  const defaults=new Map(list.map(c=>[c.id,c]));
  const cache=new WeakMap(), orderCache=new WeakMap();
  const baseStyle=id=>defaults.get(id) || {options:[],subs:[],icon:'custom',
    color:list[Number(id.slice(1))%list.length].color};
  const decoration=row=>row?.icon ? {icon:row.icon,color:row.color} : {};
  function checkStyle(value) {
    valid(typeof value.icon==='string' && (defaults.has(value.icon) || ['custom','sub'].includes(value.icon) ||
      typeof subcategoryIcons!=='undefined' && has(subcategoryIcons,value.icon)) &&
      typeof value.color==='string' && /^#[\da-f]{6}$/i.test(value.color));
  }
  const patterns=catalog.flatMap(([id,,,subs])=>Object.entries(subs)
    .map(([sub,re])=>({id,sub,re:new RegExp('(?:^| )(?:'+re.source+')(?: |$)')})));
  const valid=ok=>{ if (!ok) throw Error('Dati delle categorie non validi.'); };
  const object=v=>Object.prototype.toString.call(v)==='[object Object]';
  const has=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const fields=(v,a,b)=>object(v) && Object.keys(v).length===2 && has(v,a) && has(v,b);
  const nameOf=title=>typeof title==='string' ? title.normalize('NFD').replace(/\p{M}/gu,'')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim() : '';
  const useful=name=>name.length>0 && name.length<=200 && /\p{L}/u.test(name) &&
    !/^(?:entrata|uscita|spesa|accredito|addebito|bonifico|giroconto|prelievo|ricarica|pagamento|pagamento pos|pos|paypal|satispay)$/.test(name) &&
    !/\b(?:iban|[a-z]{2}\d{2}[a-z0-9]{11,30})\b/.test(name);
  const manualKey=/^m:([1-9]\d*)$/;
  const bankKey=k=>{
    const parts=k.split(':');
    return parts.length===3 && parts[0]==='b' && Manual.isBank(parts[1]) && /^[a-zA-Z0-9_-]{1,80}$/.test(parts[2]);
  };

  const tidy=name=>name.normalize('NFC').trim().replace(/\s+/g,' ');
  function checkName(name) {
    if (typeof name!=='string' || name.length>48 || !nameOf(name) || tidy(name)!==name ||
        /[\p{Cc}\u200B-\u200F\u202A-\u202E\u2066-\u2069]/u.test(name))
      throw Error('Usa un nome di massimo 48 caratteri con almeno una lettera o un numero.');
  }
  function distinct(rows,reserved) {
    const names=new Set([nameOf(reserved)]);
    for (const row of rows) {
      const key=nameOf(row.name);
      if (names.has(key)) throw Error('Nome già in uso o riservato. Controlla anche le voci archiviate.');
      names.add(key);
    }
  }

  // I nomi composti e l'archiviazione ereditata sono solo una proiezione, mai dati salvati.
  function orderedOptions(byId) {
    const roots=[], children=new Map();
    for (const o of byId.values()) {
      if (!o.under) { roots.push(o); continue; }
      const mother=byId.get(o.under);
      valid(mother && !mother.under);
      if (!children.has(o.under)) children.set(o.under,[]);
      children.get(o.under).push(o);
    }
    distinct(roots,'Nessuna sottocategoria');
    const options=[];
    for (const root of roots) {
      options.push(root);
      const leaves=children.get(root.id);
      if (!leaves) continue;
      distinct(leaves,'Nessuna sottocategoria');
      for (const leaf of leaves) options.push({...leaf,leaf:leaf.name,name:root.name+' › '+leaf.name,
        ownArchived:leaf.archived,archived:root.archived || leaf.archived});
    }
    // Un vecchio nome libero potrebbe contenere già il separatore del percorso.
    if (new Set(options.map(o=>o.name.toLowerCase())).size!==options.length)
      throw Error('Percorso già in uso. Scegli un altro nome.');
    return options;
  }

  // Nei vecchi backup la destinazione è la sola sottovoce. Se cambia anche
  // la categoria si conservano entrambi gli ID, mai un percorso basato sui nomi.
  const destination=(id,to)=>typeof to==='string'?{id,sub:to}:to;
  const route=(id,target)=>target.id===id?target.sub:target;

  // Si salvano solo le modifiche. Un archivio vecchio usa integralmente i valori predefiniti.
  function build(changes) {
    valid(Array.isArray(changes));
    const map=new Map(defaults), moved=new Map(), seen=new Set(), children=new Map();
    for (const row of changes) {
      valid(object(row) && typeof row.id==='string' && typeof row.parent==='string');
      const key=row.parent+':'+row.id;
      valid(!seen.has(key));
      seen.add(key);
      if (has(row,'to')) {
        valid(Object.keys(row).length===(has(row,'routes')?4:3) && (row.parent || typeof row.to==='string'));
        if(has(row,'routes'))valid(!row.parent && defaults.has(row.id) && object(row.routes));
        moved.set(key,row.to);
      } else {
        const styled=has(row,'icon') || has(row,'color'), nested=has(row,'under');
        valid(Object.keys(row).length===4+(styled?2:0)+(nested?1:0) && typeof row.archived==='boolean');
        if (nested) valid(row.parent && /^s[1-9]\d{0,7}$/.test(row.id) &&
          typeof row.under==='string' && row.under);
        if (styled) checkStyle(row);
        checkName(row.name);
      }
      if (row.parent) {
        if (!children.has(row.parent)) children.set(row.parent,[]);
        children.get(row.parent).push(row);
        continue;
      }
      const base=defaults.get(row.id);
      valid(row.id!=='transfer' && (base || /^c[1-9]\d{0,7}$/.test(row.id)));
      if (has(row,'to')) { map.delete(row.id); continue; }
      map.set(row.id,{...baseStyle(row.id),id:row.id,name:row.name,archived:row.archived,...decoration(row)});
    }
    distinct(map.values(),'Totale spese');
    for (const [id,rows] of children) {
      const c=map.get(id);
      valid(c && id!=='transfer');
      const byId=new Map(c.options.map(o=>[o.id,o]));
      for (const row of rows) {
        valid(byId.has(row.id) || /^s[1-9]\d{0,7}$/.test(row.id));
        if (has(row,'to')) byId.delete(row.id);
        else byId.set(row.id,{id:row.id,name:row.name,archived:row.archived,
          ...(row.under?{under:row.under}:{}),...decoration(row)});
      }
      const options=orderedOptions(byId);
      map.set(id,{...c,options,subs:options.map(o=>o.name)});
    }
    // Ogni riferimento punta alla destinazione finale, mai a un'altra voce rimossa.
    function checkRoute(parent,to) {
      valid(typeof to==='string' || fields(to,'id','sub') && to.id!==parent);
      const {id,sub}=destination(parent,to);
      valid(map.has(id) && id!=='transfer' && (sub==='' || map.get(id).options.some(o=>o.id===sub)));
    }
    for (const row of changes) if (has(row,'to')) {
      if (row.parent) { checkRoute(row.parent,row.to); continue; }
      valid(map.has(row.to) && row.to!=='transfer');
      for(const [from,to] of Object.entries(row.routes || {})){
        valid(!from || defaults.get(row.id).subs.includes(from));
        checkRoute(row.to,to);
        moved.set(row.id+':'+from,to);
      }
    }
    const view={map,moved};
    cache.set(changes,view);
    return view;
  }
  const original={map:defaults,moved:new Map()};
  const mainRows=map=>[...map.values()].filter(c=>c.id!=='transfer');
  function baseFor({catalog}={}) {
    return catalog===undefined ? original : cache.get(catalog) || build(catalog);
  }

  // Solo i gruppi riordinati hanno una sequenza salvata. Ogni ID è locale
  // alla sua categoria. I figli seguono sempre la madre, anche se archiviati.
  function ordered(base,order,update=false) {
    valid(object(order) && Object.keys(order).length);
    const saved={};
    let map=new Map(base.map);
    for (const [id,keys] of Object.entries(order)) {
      const main=id==='all', rows=main?mainRows(map):id!=='transfer' && map.get(id)?.options;
      if (update && !rows?.length) continue;
      valid(rows?.length && Array.isArray(keys));
      // Dopo una modifica al catalogo si mantengono le posizioni esistenti,
      // poi si aggiungono le voci nuove nel rispettivo ramo.
      const rest=new Map(rows.map(o=>[o.id,o])), sequence=[];
      for (const key of keys) if (rest.has(key)) {
        sequence.push(rest.get(key));
        rest.delete(key);
      }
      for (const o of rest.values()) sequence.push(o);
      if (main) {
        let i=0;
        map=new Map([...map.values()].map(c=>{
          const row=c.id==='transfer'?c:sequence[i++];
          return [row.id,row];
        }));
        saved.all=sequence.map(c=>c.id);
      } else {
        const branches=new Map(sequence.filter(o=>!o.under).map(o=>[o.id,[o]]));
        for (const o of sequence) if (o.under) branches.get(o.under).push(o);
        const options=[...branches.values()].flat();
        map.set(id,{...map.get(id),options,subs:options.map(o=>o.name)});
        saved[id]=options.map(o=>o.id);
      }
      // Un backup deve già descrivere esattamente il catalogo che contiene.
      valid(update || keys.length===saved[id].length && saved[id].every((key,i)=>keys[i]===key));
    }
    const view={map,moved:base.moved,order:saved};
    orderCache.set(update?saved:order,{base,view});
    return view;
  }
  function catalogFor(data) {
    const base=baseFor(data?.categories), order=data?.categories?.order;
    if (order===undefined) return base;
    const cached=orderCache.get(order);
    return cached?.base===base ? cached.view : ordered(base,order);
  }
  function withOrder(categories,order) {
    if (order!==undefined) {
      const saved=ordered(baseFor(categories),order,true).order;
      if (Object.keys(saved).length) categories.order=saved;
      else delete categories.order;
    }
    return categories;
  }
  function reorder(data,orderedIds,parent='',under='') {
    valid(Array.isArray(orderedIds) && orderedIds.length && typeof parent==='string' &&
      typeof under==='string' && (parent || !under) && parent!=='transfer');
    const {map}=catalogFor(data);
    const rows=parent?map.get(parent)?.options:mainRows(map);
    valid(rows?.length);
    const hidden=map.get(orderedIds[0])?.archived;
    const group=new Set(rows.filter(o=>parent?(o.under || '')===under:o.archived===hidden).map(o=>o.id));
    valid(orderedIds.length===group.size && new Set(orderedIds).size===group.size &&
      Array.from(orderedIds).every(id=>group.has(id)));
    let i=0;
    const sequence=rows.map(o=>group.has(o.id)?orderedIds[i++]:o.id);
    const order={...data.categories?.order,[parent || 'all']:sequence};
    return {...data,categories:withOrder({items:{},rules:{},...data.categories},order)};
  }
  function listFor(data,includeArchived=false) {
    const all=[...catalogFor(data).map.values()];
    return includeArchived ? all : all.filter(c=>!c.archived).map(c=>{
      const options=c.options.filter(o=>!o.archived);
      return {...c,options,subs:options.map(o=>o.name)};
    });
  }
  function validChoice(data,id,sub) {
    const c=catalogFor(data).map.get(id);
    return !!c && id!=='transfer' && (sub==='' || c.options.some(o=>o.id===sub));
  }
  function resolve(data,id,sub='') {
    const c=catalogFor(data).map.get(id), option=sub && c?.options.find(o=>o.id===sub);
    valid(c && (sub==='' || option));
    // Le aggregazioni usano sempre la tinta della categoria, i singoli movimenti possono avere la loro.
    return {...c,sub:option?.name || '',subId:sub,subArchived:!!option?.archived,
      ...(option?.under ? {under:option.under} : {}),
      ...(option?.icon ? {subStyle:decoration(option)} : {})};
  }
  function saveChange(data,change) {
    const categories={items:{},rules:{},...data.categories};
    const changes=(categories.catalog || []).slice();
    const i=changes.findIndex(row=>row.parent===change.parent && row.id===change.id);
    changes[i===-1?changes.length:i]=change;
    build(changes);
    return {...data,categories:withOrder({...categories,catalog:changes},categories.order)};
  }
  function nextId(data,parent) {
    const {map,moved}=catalogFor(data), category=map.get(parent);
    valid(!parent || category && !category.archived && parent!=='transfer');
    const used=parent?new Set(category.options.map(o=>o.id)):map;
    const prefix=parent?'s':'c';
    let n=1;
    while (used.has(prefix+n) || moved.has(parent+':'+prefix+n)) n++;
    return prefix+n;
  }
  function style(data,id,sub='',reset=false) {
    if (!id) return decoration(baseStyle(nextId(data,'')));
    const c=resolve(data,id,sub || '');
    if (sub!=='') return !reset && c.subStyle || {icon:'sub',color:c.color};
    return decoration(reset?baseStyle(id):c);
  }
  function picked(value) {
    if (value===null) return {};
    valid(fields(value,'icon','color'));
    checkStyle(value);
    return decoration(value);
  }
  function create(data,name,parent='',appearance=null,under='') {
    valid(typeof under==='string');
    if (under) {
      const mother=resolve(data,parent,under);
      valid(!mother.under && !mother.subArchived);
    }
    return saveChange(data,{parent,id:nextId(data,parent),name:tidy(name),archived:false,
      ...(under?{under}:{}),...picked(appearance)});
  }
  function change(data,id,sub,fields,appearance) {
    const c=resolve(data,id,sub), parent=sub?id:'', key=sub || id;
    const old=data.categories?.catalog?.find(r=>r.id===key && r.parent===parent);
    return saveChange(data,{parent,id:key,name:old?.name ?? (sub?c.sub:c.name),
      archived:old?.archived ?? (sub?c.subArchived:c.archived),...(old?.under?{under:old.under}:{}),
      ...(appearance===undefined ? decoration(old) : picked(appearance)),...fields});
  }
  const setStyle=(data,id,value,sub='')=>change(data,id,sub,{},value);
  const rename=(data,id,name,sub='')=>change(data,id,sub,{name:tidy(name)});
  const archive=(data,id,archived,sub='')=>change(data,id,sub,{archived});

  // Copia una tantum. Riutilizza gli ID, anche per le equivalenze fra le voci di serie.
  function copyCatalog(data,{groups}) {
    if (data.walletCatalog) return data;
    const counts={groups:0,subcategories:0,children:0};
    function add(item,parent='',under='',appearance=null,alias='') {
      const [label,...children]=Array.isArray(item)?item:[item];
      const hidden=label.startsWith('-'), name=tidy(hidden?label.slice(1):label);
      const rows=parent?resolve(data,parent).options:listFor(data,true);
      let row=rows.find(o=>(o.under || '')===under && nameOf(o.leaf || o.name)===nameOf(name));
      if (!row && alias) row=rows.find(o=>o.id===alias && o===defaults.get(alias));
      let id;
      if (row) {
        id=row.id;
        const root=parent || id, sub=parent?id:'';
        if (alias && row.name!==name && row===defaults.get(alias)) data=rename(data,id,name);
        if (appearance && !data.categories?.catalog?.some(o=>!o.parent && o.id===id && o.icon))
          data=setStyle(data,id,appearance);
        if (row.archived) data=archive(data,root,false,sub);
      } else {
        data=create(data,name,parent,appearance,under);
        const changes=data.categories.catalog;
        id=changes[changes.length-1].id;
      }
      counts[under?'children':parent?'subcategories':'groups']++;
      for (const child of children) add(child,parent || id,parent?id:'');
      if (hidden) data=archive(data,parent || id,true,parent?id:'');
    }
    for (const [label,icon,color,items,alias] of groups)
      add([label,...items],'','',{icon,color},alias);
    return {...data,walletCatalog:counts};
  }

  // Solo per il catalogo confrontato sul dispositivo. Una corrispondenza mancante ferma l'intera operazione.
  function keepWallet(data,{keep,routes={},aliases={}},review) {
    valid(data.walletCatalog && Array.isArray(keep) && keep.length);
    if(data.walletCatalog.aligned)return data;
    const all=listFor(data,true).filter(c=>c.id!=='transfer'), selected=new Map();
    const group=name=>all.find(c=>nameOf(c.name)===nameOf(name) && !c.archived);
    const option=(c,name,under='')=>c.options.find(o=>!o.archived && (o.under || '')===under &&
      nameOf(o.leaf || o.name)===nameOf(name));
    // Wallet usa sia virgole sia congiunzioni in alcune etichette.
    const words=name=>nameOf(name).split(' ').filter(w=>w!=='e' && w!=='ed').join(' ');
    let subs=0, children=0, restored=0;
    function conflict(label){
      if(!review)throw Error('Voce personale da verificare.');
      review.push(label);
    }
    function present(value,index){
      if(!value)throw Object.assign(Error('Percorso Wallet non trovato.'),{catalogIssue:'missing-'+index});
    }
    for(const [index,[name,items]] of keep.entries()){
      let c=group(name);
      present(c,index);
      valid(!selected.has(c.id));
      const icons=new Map();
      selected.set(c.id,icons);
      function add([label,icon,...leaves],position,under=''){
        let o=option(c,label,under);
        if(!o){
          const same=c.options.filter(v=>!v.archived && (v.under || '')===under && !icons.has(v.id));
          const variants=same.filter(v=>words(v.leaf || v.name)===words(label) ||
            aliases[position]?.some(a=>nameOf(a)===nameOf(v.leaf || v.name)));
          // Una corrispondenza esplicita nella stessa categoria conserva anche l'ID predefinito.
          const fallback=same.filter(v=>!under && v.name===v.id && routes[c.id]?.[1]?.[v.id]===label);
          const candidates=variants.length?variants:fallback;
          if(candidates.length===1)data=rename(data,c.id,label,candidates[0].id);
          else if(!candidates.length && Array.isArray(aliases[position])){
            data=create(data,label,c.id,null,under);
            restored++;
          }else present(false,position);
          c=resolve(data,c.id);
          all[all.findIndex(v=>v.id===c.id)]=c;
          o=option(c,label,under);
        }
        present(o,position);
        valid(o && !icons.has(o.id) && icon!=='sub' && (!under || !leaves.length));
        checkStyle({icon,color:c.color});
        icons.set(o.id,icon);
        if(under)children++;else subs++;
        leaves.forEach((leaf,i)=>add(leaf,position+'-'+i,o.id));
      }
      items.forEach((item,i)=>add(item,index+'-'+i));
    }
    valid(selected.has('other') && selected.has('income'));
    for(const c of all){
      const icons=selected.get(c.id);
      const [to,aliases={}]=routes[c.id] || [];
      const dest=to?group(to):icons?c:all.find(o=>o.id==='other');
      valid(dest && selected.has(dest.id) && (!icons || dest.id===c.id));
      const mapped={};
      for(const [from,label] of Object.entries(aliases)){
        const o=option(dest,label);
        valid(o && selected.get(dest.id).has(o.id));
        mapped[from]=o.id;
      }
      if(!icons){
        const base=defaults.get(c.id);
        if(!base || c.name!==base.name)conflict(c.name);
        for(const o of c.options)if(o.name!==o.id || !base?.subs.includes(o.id))conflict(c.name+' › '+o.name);
        data=merge(data,c.id,dest.id,'',mapped);
        continue;
      }
      for(const o of c.options.slice().reverse()){
        if(!icons.has(o.id)){
          if(!defaults.get(c.id)?.subs.includes(o.id) || o.name!==o.id)conflict(c.name+' › '+o.name);
          data=merge(data,c.id,mapped[o.id] || '',o.id);
        }else if(!o.icon || o.icon==='sub'){
          data=setStyle(data,c.id,{icon:icons.get(o.id),color:o.color || c.color},o.id);
        }
      }
    }
    const result=listFor(data,true).filter(c=>c.id!=='transfer');
    valid(result.length===selected.size && result.every(c=>c.options.length===selected.get(c.id)?.size &&
      c.options.every(o=>selected.get(c.id).has(o.id) && o.icon && o.icon!=='sub')));
    const aligned={groups:keep.length,subs,children,restored,removedGroups:all.length-result.length,
      removedSubs:all.reduce((n,c)=>n+c.options.length,0)-subs-children};
    return {...data,walletCatalog:{...data.walletCatalog,aligned}};
  }

  // Anche gli alias storici puntano direttamente alla destinazione attiva.
  function redirect(row,move) {
    if (!has(row,'to')) return row;
    if (row.parent) return {...row,to:route(row.parent,move(destination(row.parent,row.to)))};
    const base=move({id:row.to,sub:''}), routes={};
    if (base.sub && defaults.has(row.id)) routes['']=base.sub;
    for (const [k,v] of Object.entries(row.routes || {}))
      routes[k]=route(base.id,move(destination(row.to,v)));
    return {parent:'',id:row.id,to:base.id,...(Object.keys(routes).length?{routes}:{})};
  }

  // Si sostituiscono le scelte per ID senza toccare importi, chiavi o contropartite.
  function remap(data,changes,move) {
    const {items={},rules={}}=data.categories || {};
    function moveAll(values) {
      const result={...values};
      for (const k of Object.keys(result)) result[k]=move(result[k]);
      return result;
    }
    const categories=withOrder({items:moveAll(items),rules:moveAll(rules),catalog:changes},data.categories?.order);
    validate(categories,data.entries);
    const next={...data,categories};
    if(data.analysis)next.analysis=data.analysis.map(item=>{
      const f=item.filters, current={id:f.category,sub:f.sub || ''}, dest=move(current);
      if (dest===current) return item;
      const filters={...f,category:dest.id};
      if (dest.sub) filters.sub=dest.sub;
      else delete filters.sub;
      return {...item,filters};
    });
    if (data.splits) next.splits=data.splits.map(s=>({...s,parts:s.parts.map(move)}));
    return next;
  }

  function moveSub(data,id,sub,to,absorb=false) {
    valid(typeof sub==='string' && sub && typeof absorb==='boolean' && id!=='transfer' && to!=='transfer');
    const source=resolve(data,id,sub), dest=resolve(data,to);
    if (source.archived || source.subArchived || dest.archived)
      throw Error('Riattiva le voci archiviate prima di spostarle.');
    if (id===to) {
      if (absorb) return merge(data,id,'',sub);
      throw Error('Scegli una categoria di destinazione diversa.');
    }

    // Gli ID delle sottocategorie sono locali alla madre. Anche gli ID già
    // eliminati restano riservati, così una vecchia scelta non cambia significato.
    const {moved}=catalogFor(data), used=new Set(dest.options.map(o=>o.id));
    const ids=new Map(), additions=[];
    let n=1;
    for (const o of source.options) if (o.id===sub || o.under===sub) {
      if (absorb && o.id===sub) { ids.set(o.id,''); continue; }
      while (used.has('s'+n) || moved.has(to+':s'+n)) n++;
      const key='s'+n++;
      ids.set(o.id,key);
      const under=o.under===sub && ids.get(sub);
      additions.push({parent:to,id:key,name:o.leaf || o.name,archived:o.ownArchived ?? o.archived,
        ...(under?{under}:{}),...decoration(o)});
    }
    const move=v=>v.id===id && ids.has(v.sub)?{...v,id:to,sub:ids.get(v.sub)}:v;
    const changes=(data.categories?.catalog || []).filter(r=>r.parent!==id || !ids.has(r.id))
      .map(r=>redirect(r,move));
    for (const [old,key] of ids)
      changes.push({parent:id,id:old,to:route(id,{id:to,sub:key})});
    return remap(data,changes.concat(additions),move);
  }

  function merge(data,id,to,sub='',routes={}) {
    const source=resolve(data,id,sub), parent=sub?id:'', removed=sub || id;
    valid(id!=='transfer' && to!==removed && typeof to==='string');
    if (sub) {
      const target=source.options.find(o=>o.id===to);
      valid(!source.archived && (to==='' || target && !target.archived));
      if (target?.under && source.options.some(o=>o.under===sub))
        throw Error('Per mantenere le sottovoci scegli una destinazione di secondo livello.');
    } else valid(to!=='transfer' && !resolve(data,to).archived);

    const target=key=>sub?to:routes[key] ?? routes[''] ?? '';
    const move=v=>v.id===id && (!sub || v.sub===sub)?
      {...v,id:sub?id:to,sub:target(v.sub)}:v;
    const aliases={...routes}, changes=[];
    for (const r of data.categories?.catalog || []) {
      if (r.parent===parent && r.id===removed) continue;
      if (!sub && r.parent===id) {
        // Una sottovoce spostata altrove non segue la successiva eliminazione
        // della sua categoria di origine. Ne resta il percorso automatico.
        if (has(r,'to') && defaults.get(id)?.subs.includes(r.id)) {
          if (object(r.to)) aliases[r.id]=route(to,r.to);
          else if (!has(routes,r.id) && target(r.to)!==target('')) aliases[r.id]=target(r.to);
        }
        continue;
      }
      if (sub && r.parent===id && r.under===sub) {
        // I figli mantengono ID e riferimenti anche quando salgono di un livello.
        const {under,...child}=r;
        changes.push(to?{...child,under:to}:child);
      } else changes.push(redirect(r,move));
    }
    changes.push({parent,id:removed,to,...(Object.keys(aliases).length?{routes:aliases}:{})});
    const next=remap(data,changes,move);
    if (!sub && data.budgets) {
      next.budgets={...data.budgets};
      const recurring=data.budgets.recurring || {};
      for (const [month,limits] of Object.entries(data.budgets)) if (has(limits,id)) {
        if (to==='income') throw Error('Scegli una categoria di spesa per trasferire i budget.');
        // Un limite per tutti i mesi si sovrappone anche alle eccezioni dell’altra categoria.
        if (has(limits,to) || has(recurring,to) ||
            month==='recurring' && Object.values(data.budgets).some(other=>has(other,to)))
          throw Error('Entrambe le categorie hanno un budget nello stesso mese. Modifica i budget o scegli un’altra destinazione.');
        next.budgets[month]={...limits,[to]:limits[id]};
        delete next.budgets[month][id];
      }
    }
    return next;
  }

  // La copia storica e la selezione finale vengono validate e salvate in un unico passaggio.
  function restoreCatalog(data,request) {
    valid(!data.walletCatalog && !data.categories?.catalog?.length);
    return keepWallet(removeArchived(copyCatalog(data,request)),request);
  }

  function removeArchived(data) {
    for (const c of listFor(data,true)) {
      if (c.archived) {
        data=merge(data,c.id,'other');
        continue;
      }
      // Le figlie precedono la madre nella rimozione, altrimenti l'unione le renderebbe attive.
      for (const o of c.options.slice().reverse()) if (o.archived) {
        const parent=o.under && c.options.find(p=>p.id===o.under);
        data=merge(data,c.id,parent && !parent.archived?parent.id:'',o.id);
      }
    }
    return data;
  }

  function itemKey(accountId,tx) {
    if (Manual.isWallet(accountId))
      return Number.isSafeInteger(tx.manualId) && tx.manualId>0 ? 'm:'+tx.manualId : null;
    const key='b:'+accountId+':'+tx.localId;
    return typeof tx.localId==='string' && bankKey(key) ? key : null;
  }
  function ruleKey(tx) {
    const name=nameOf(tx.title);
    if (!useful(name) || !tx.cents || tx.transfer==='matched') return null;
    return (tx.cents>0?'in:':'out:')+name;
  }
  const canRemember=tx=>!!ruleKey(tx);
  const hasRule=(data,tx)=>!!data?.categories?.rules?.[ruleKey(tx)];
  function validate(value,entries) {
    if (value===undefined) return;
    valid(object(value) && object(value.items) && object(value.rules) &&
      Object.keys(value).every(k=>['items','rules','catalog','order'].includes(k)));
    if (has(value,'catalog')) build(value.catalog);
    if (has(value,'order')) ordered(baseFor(value),value.order);
    const data={categories:value};
    valid(entries===undefined || Array.isArray(entries));
    const manual=entries===undefined ? null : new Map(entries.map(e=>[e.id,e.kind]));
    function choice(v) {
      valid(fields(v,'id','sub') && validChoice(data,v.id,v.sub));
    }
    for (const [k,v] of Object.entries(value.items)) {
      const m=manualKey.exec(k);
      if (m) {
        const id=Number(m[1]);
        valid(Number.isSafeInteger(id) && (!manual || ['in','out'].includes(manual.get(id))));
      } else valid(bankKey(k));
      choice(v);
    }
    for (const [k,v] of Object.entries(value.rules)) {
      const name=/^(?:in|out):(.+)$/u.exec(k)?.[1];
      valid(name && useful(name) && name===nameOf(name));
      choice(v);
    }
  }

  function get(data,accountId,tx) {
    const result=(id,sub,source)=>({...resolve(data,id,sub),source});
    if (tx.transfer==='matched') return result('transfer','','auto');
    const item=data?.categories?.items?.[itemKey(accountId,tx)];
    if (item && item.id!=='transfer') return result(item.id,item.sub,'manual');
    const rule=data?.categories?.rules?.[ruleKey(tx)];
    if (rule && rule.id!=='transfer') return result(rule.id,rule.sub,'rule');
    const title=nameOf(tx.title), income=tx.cents>0;
    const match=patterns.find(p=>(p.id==='income')===income && p.re.test(title));
    const id=match?.id || (income?'income':'other'), sub=match?.sub || '';
    const {moved}=catalogFor(data), target=moved.get(':'+id);
    const to=moved.get(id+':'+sub) ?? (target?moved.get(id+':') ?? '':sub);
    const resolved=destination(target || id,to);
    return result(resolved.id,resolved.sub,target || match || income?'auto':'none');
  }

  function assign(data,accountId,tx,categoryId,sub='',remember=false) {
    const key=itemKey(accountId,tx);
    valid(key && !tx.investment && !tx.valuation && tx.transfer!=='matched' && typeof remember==='boolean');
    if (Manual.isWallet(accountId)) valid(!Manual.archived(data,accountId) &&
      data.entries?.some(e=>e.id===tx.manualId && e.wallet===accountId && e.kind!=='transfer'));
    const items={...data?.categories?.items}, rules={...data?.categories?.rules};
    const rule=remember && ruleKey(tx);
    if (categoryId===null) {
      delete items[key];
      if (rule) delete rules[rule];
    } else {
      const c=resolve(data,categoryId,sub);
      if (c.archived || c.subArchived) {
        const same=v=>v?.id===categoryId && v.sub===sub;
        valid(same(items[key]) && (!rule || same(rules[rule])));
      }
      items[key]={id:categoryId,sub};
      if (rule) rules[rule]={id:categoryId,sub};
    }
    const categories={...data?.categories,items,rules};
    validate(categories,data?.entries);
    return {...data,categories};
  }
  // Le chiavi delle sottocategorie di serie sono italiane anche in un archivio in altre lingue.
  // Traduciamo la proiezione, mai i nomi del catalogo usato per importazione e convalida.
  function display(c){
    if(typeof L!=='function' || typeof appLocale==='undefined' || appLocale==='it')return c;
    const base=defaults.get(c.id);
    if(!base)return c;
    const name=base.name===c.name?L(c.name):c.name;
    const options=c.options.map(o=>base.subs.includes(o.id) && o.name===o.id?{...o,name:L(o.name)}:o);
    const view={...c,name,options,subs:options.map(o=>o.name)};
    if(c.subId)view.sub=options.find(o=>o.id===c.subId)?.name || c.sub;
    return view;
  }
  return {list,listFor:(...args)=>listFor(...args).map(display),resolve:(...args)=>display(resolve(...args)),
    validChoice,itemKey,get:(...args)=>display(get(...args)),assign,validate,canRemember,hasRule,
    create,rename,archive,reorder,merge,moveSub,style,setStyle,copyCatalog,removeArchived,keepWallet,restoreCatalog};
})();
