// Condiviso tra il modulo manuale e le quote. Le etichette si risolvono dal catalogo corrente.
function categoryPicker(data,current,automatic=false,transfer=false) {
  const field=el('div','categoryPicker'),label=el('label','',L('Categoria')),select=el('select','partCategory');
  const subLabel=el('label','',L('Sottocategoria')),sub=el('select','partSub');
  const list=Categories.listFor(data,true);
  label.append(select);
  subLabel.append(sub);
  field.append(label,subLabel);
  if(automatic)select.add(new Option(L('Automatica'),''));
  if(transfer)select.add(new Option(L('Giroconto'),'transfer'));
  for(const c of list){
    if(c.id==='transfer' || c.archived && c.id!==current?.id)continue;
    select.add(new Option(c.name+(c.archived?L(' (archiviata)'):''),c.id));
  }
  select.value=current?.id || (automatic?'':'other');
  function choose(){
    const c=list.find(c=>c.id===select.value);
    sub.dataset.parent=select.value;
    sub.replaceChildren(new Option(L('Nessuna sottocategoria'),''));
    for(const o of c?.options || []){
      if((c.archived || o.archived) && !(c.id===current?.id && o.id===current.sub))continue;
      sub.add(new Option(o.name+(o.archived?L(' (archiviata)'):''),o.id));
    }
    sub.value=c && c.id===current?.id ? current.sub || '' : '';
    sub.disabled=!!c?.archived;
    subLabel.hidden=sub.options.length<2;
  }
  select.onchange=choose;
  choose();
  return {field,select,read:()=>select.value?{id:select.value,sub:sub.value}:null};
}

function splitLabel(t) {
  if(!t.split)return '';
  return L('Diviso · ')+t.split.map(p=>p.category?categoryName(p.category):L('Giroconto ')+labels[p.peer]).join(' · ');
}

function splitCategoryRow(category,amount=''){
  const row=pair(categoryName(category),amount);
  row.classList.add('splitCategory');
  row.firstElementChild.prepend(categoryIcon(category));
  return row;
}

function splitActions(a,t,divided){
  if(!divided && !Splits.canSet(walletData,accounts,a.id,t))return [];
  const nodes=[], data=walletData, record=Splits.find(data,a.id,t);
  let source=a, original=t;
  if(record){
    const ref=record.source;
    source=accounts.find(x=>x.id===ref.accountId);
    original=source?.transactions?.find(row=>Transfers.rows.key(source.id,row)===Transfers.rows.key(source.id,ref));
    if(!original?.split || t.staleSplit){
      nodes.push(el('p','note renew',L('Divisione sospesa. Uno dei movimenti non corrisponde più. Controlla le righe prima di rimuoverla.')));
    }else if(t.splitPeer){
      nodes.push(pair(L('Quota di'),txName(original)));
    }else{
      nodes.push(el('h3','group',L('Ripartizione')));
      for(const p of original.split){
        const row=p.category?splitCategoryRow(p.category):pair((p.cents<0?L('Verso '):L('Da '))+labels[p.peer],'');
        money(row.lastChild,p,true);
        nodes.push(row);
      }
    }
  }
  if(record && !Splits.editable(data,record)){
    nodes.push(el('p','note',L('Riattiva i portafogli archiviati coinvolti per modificare o rimuovere questa divisione.')));
    return nodes;
  }
  if(!record || original?.split && !t.staleSplit){
    const edit=button('action secondaryAction',()=>openSplit(source,original,record),record?L('Modifica divisione'):L('Dividi movimento'));
    edit.id='splitEdit';
    edit.disabled=privateMode;
    nodes.push(edit);
  }
  if(record){
    const remove=button('action danger',()=>{
      const error=el('p');error.id='entryError';error.setAttribute('role','alert');
      const confirm=button('action danger',()=>{
        if(pendingWallet || data!==walletData || privateMode)return;
        try{ persist(Splits.remove(data,a.id,t),L('Divisione rimossa')); }
        catch{error.textContent=L('Verifica il movimento e riprova.');}
      },L('Conferma rimozione'));
      confirm.id='splitRemoveConfirm';
      openSheet(L('Rimuovere la divisione?'),el('p','note',L('Il movimento tornerà alla categoria precedente. Le contropartite resteranno come movimenti separati, inclusi quelli creati a mano. I saldi resteranno invariati.')),error,confirm,button('action secondaryAction',closeSheet,L('Annulla')));
    },L('Rimuovi divisione'));
    remove.id='splitRemove';
    remove.disabled=privateMode;
    nodes.push(remove);
  }
  if(privateMode)nodes.push(el('p','note',L('Mostra gli importi per gestire le quote.')));
  return nodes;
}

function openSplit(a,t,record){
  if(privateMode || pendingWallet)return;
  const data=walletData,total=Math.abs(t.cents),sign=Math.sign(t.cents);
  const format=cents=>number.format(cents/100)+' €';
  const def=Categories.get(data,a.id,{cents:t.cents,title:''});
  const first=Categories.listFor(data).find(c=>c.id!=='transfer');
  const fallback={id:def.archived?first?.id:def.id,sub:''};
  const form=el('div','entryForm'),list=el('div','partList'),rows=[];
  form.id='splitEditor';
  const summary=el('div','spread splitSummary'),remaining=el('strong'),error=el('p');
  remaining.id='splitRemaining';
  remaining.setAttribute('aria-live','polite');
  summary.append(el('span','',L('Totale ')+format(total)),remaining);
  error.id='entryError';
  error.setAttribute('role','alert');
  const add=button('action secondaryAction',()=>addRow(),L('+ Aggiungi quota'));
  add.id='splitAdd';
  const save=button('action',review,L('Verifica divisione'));
  save.id='splitReview';
  form.append(el('p','sub',labels[a.id]+' · '+txName(t)),summary,list,add,error,save);
  const start=()=>openSheet(L('Dividi movimento'),form);
  const sum=except=>rows.reduce((n,r)=>n+(r===except?0:r.cents() || 0),0);
  function refresh(changed){
    error.textContent='';
    const last=rows[rows.length-1];
    if(last && last!==changed && last.fill && rows.length>=2){
      const rest=total-sum(last);
      last.amount.value=rest>0 && rest<total?number.format(rest/100):'';
      last.choices();
    }
    const rest=total-sum();
    remaining.textContent=rest===0?L('Totale corretto'):(rest<0?L('In eccesso '):L('Da assegnare '))+format(Math.abs(rest));
    remaining.classList.toggle('over',rest<0);
    save.disabled=rest!==0 || rows.length<2 || !rows.every(r=>r.cents()>0);
    rows.forEach((r,i)=>{
      r.title.textContent=L('Quota ')+(i+1);
      r.remove.disabled=rows.length<=2;
      r.fillButton.disabled=total-sum(r)<=0;
    });
  }
  function addRow(part){
    const card=el('section','splitPart'),header=el('div','spread'),title=el('b');
    const amount=el('input','partAmount'),label=el('label','',L('Importo in euro'));
    amount.type='text';amount.inputMode='decimal';amount.placeholder=L('0,00');amount.maxLength=24;
    if(part?.cents)amount.value=number.format(part.cents/100);
    label.append(amount);
    const remove=button('partLink',()=>{
      rows.splice(rows.indexOf(row),1);card.remove();refresh();
    },L('Rimuovi'));
    const fillButton=button('partLink',()=>{
      amount.value=number.format((total-sum(row))/100);amount.oninput();
    },L('Usa residuo'));
    header.append(title,remove);
    const amt=el('div','partMoney');
    amt.append(label,fillButton);
    const picker=categoryPicker(data,part?.peer?{id:'transfer'}:part || fallback,false,true);
    const peers=el('div','partPeers'),peer=el('select','partTarget');
    const dest=el('label','',sign<0?L('Dove arrivano i soldi?'):L('Da quale conto provengono?'));
    dest.append(peer);
    const date=el('input','partDate'),dateLabel=el('label','',L('Data della contropartita'));
    date.type='date';date.max=todayISO();date.value=t.date || todayISO();
    dateLabel.append(date);
    const more=button('partLink',()=>{allDates=!allDates;choices();},'');
    const hint=el('p','sub');
    peers.append(dest,dateLabel,more,hint);
    let allDates=!!part?.peer, selected=part?.peer && Transfers.rows.key(part.peer.accountId,part.peer);
    const refs=new Map();
    function pickTarget(){
      selected=peer.value;
      const isNew=selected.startsWith('new:');
      dateLabel.hidden=!isNew;
      hint.textContent=isNew?L('Verrà creata una ')+(sign<0?L('entrata'):L('uscita'))+L(' nel portafoglio. Nessun pagamento reale.'):
        selected?L('Il movimento esistente verrà collegato una sola volta.'):L('Se hai già registrato la contropartita, selezionala senza crearne una nuova.');
    }
    function choices(){
      peers.hidden=picker.select.value!=='transfer';
      if(peers.hidden)return;
      const cents=row.cents();
      peer.replaceChildren(new Option(L('Scegli una contropartita'),''));
      refs.clear();
      more.textContent=allDates?L('Cerca entro 7 giorni'):L('Cerca in tutte le date');
      if(cents>0 && cents<total){
        const candidates=Splits.candidates(data,accounts,a.id,t,cents,allDates);
        for(const {a:b,t:other} of candidates){
          const k=Transfers.rows.key(b.id,other);
          refs.set(k,{...Transfers.rows.ref(b.id,other),title:other.title});
          peer.add(new Option(labels[b.id]+' · '+day(other.date)+' · '+txName(other),k));
        }
        for(const destId of Manual.ids(data)){
          if(destId!==a.id)peer.add(new Option((sign<0?L('Nuova entrata in '):L('Nuova uscita da '))+labels[destId],'new:'+destId));
        }
      }
      peer.value=selected && [...peer.options].some(o=>o.value===selected)?selected:'';
      pickTarget();
    }
    const row={title,amount,remove,fillButton,choices,fill:!part,cents:()=>inputCents(amount.value),
      read(){
        const cents=row.cents(),c=picker.read();
        if(!(cents>0) || !c)throw Error(L('Controlla importi e categorie di tutte le quote.'));
        if(c.id!=='transfer')return {cents,...c};
        if(refs.has(selected))return {cents,peer:refs.get(selected)};
        if(!selected.startsWith('new:'))throw Error(L('Scegli una contropartita per il giroconto.'));
        const wallet=selected.slice(4);
        if(!date.value || date.value>todayISO() || !date.validity.valid)throw Error(L('Controlla la data del giroconto.'));
        if(!Splits.canCreate(data,accounts,a.id,t,cents,wallet,date.value))
          throw Error(L('Controlla il portafoglio. Potrebbe esserci già un movimento dello stesso importo. Cerca anche in tutte le date.'));
        return {cents,create:wallet,date:date.value};
      }};
    rows.push(row);
    card.append(header,amt,picker.field,peers);
    list.append(card);
    amount.oninput=()=>{row.fill=false;choices();refresh(row);};
    picker.select.addEventListener('change',()=>{choices();refresh(row);});
    peer.onchange=pickTarget;
    choices();
    refresh();
  }
  if(record)record.parts.forEach(addRow);
  else{
    const original=Categories.get(data,a.id,t);
    addRow(original.archived || original.subArchived?fallback:{id:original.id,sub:original.subId});
    addRow();
  }
  start();

  function review(){
    if(pendingWallet || data!==walletData || privateMode)return;
    try{
      const parts=rows.map(r=>r.read());
      const preview=Splits.set(data,accounts,a.id,t,parts);
      const content=el('div','entryForm'),errorBox=el('p');
      content.id='splitEditor';
      errorBox.id='entryError';errorBox.setAttribute('role','alert');
      let net=0;
      content.append(el('p','sub',labels[a.id]+' · '+txName(t)));
      for(const p of parts){
        const amount=format(p.cents);
        if(p.id){
          net+=p.cents;
          content.append(splitCategoryRow(Categories.resolve(data,p.id,p.sub),amount));
        }else{
          let name=(sign<0?L('Verso '):L('Da '))+labels[p.create || p.peer.accountId]+' · '+day(p.date || p.peer?.date);
          name+=p.create?L(' · Nuova registrazione'):L(' · Collegamento');
          content.append(pair(name,amount));
        }
      }
      content.append(pair(sign<0?L('Spesa effettiva'):L('Entrata effettiva'),format(net)));
      for(const account of projectedAccounts(preview).filter(a=>a.manual)){
        const old=accounts.find(b=>b.id===account.id).balance.cents;
        if(account.balance.cents!==old && old!==null && account.balance.cents!==null)
          content.append(pair(L('Saldo ')+labels[account.id],format(old)+' → '+format(account.balance.cents)));
      }
      if(record?.parts.some(p=>p.peer && !parts.some(q=>q.peer && Transfers.rows.tag(q.peer)===Transfers.rows.tag(p.peer))))
        content.append(el('p','note renew',L('Le contropartite scollegate resteranno nel registro e torneranno a contare come entrate o uscite.')));
      const confirm=button('action',()=>{
        if(pendingWallet || privateMode || data!==walletData)return;
        try{
          if(!$('bankIssue').hidden)throw Error();
          const next=Splits.set(data,accounts,a.id,t,parts);
          persist(next,L('Divisione salvata'));
        }catch{errorBox.textContent=L('I movimenti sono cambiati. Riapri la divisione.');}
      },L('Salva divisione'));
      confirm.id='splitConfirm';
      content.append(el('p','note',L('I giroconti sono esclusi da entrate e uscite. Nessun pagamento viene effettuato.')),
        errorBox,confirm,button('action secondaryAction',start,L('Modifica quote')));
      openSheet(L('Riepilogo divisione'),content);
    }catch(e){
      error.textContent=L(e.message) || L('Controlla le quote e riprova.');
      error.scrollIntoView({block:'nearest'});
    }
  }
}
