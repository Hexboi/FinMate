function duplicateLabel(t){
  if(!t.duplicateKey)return '';
  return t.duplicateMerged?L('Accorpato'):t.duplicateSeparated?L('Separato'):L('Possibile doppione');
}

// Digitare nella ricerca non deve ricalcolare tutto lo storico.
const duplicateGroups=(()=>{
  let saved,banks,all;
  return ()=>{
    if(saved!==walletData || banks!==bankAccounts || !all){
      all=CardDuplicates.groups(walletData,beforeDuplicates(walletData,bankAccounts));
      saved=walletData;
      banks=bankAccounts;
    }
    return all;
  };
})();

function duplicateActions(a,t){
  if(!t.duplicateKey || !walletData || !walletPort)return [];
  if(!duplicateGroups().some(g=>g.accountId===a.id && g.key===t.duplicateKey))return [];
  const action=button('action secondaryAction',()=>showCardDuplicates(t.duplicateKey),
    t.duplicateMerged?L('Separa movimenti'):L('Verifica doppione'));
  action.id='duplicateAction';
  action.disabled=privateMode || !$('walletIssue').hidden || !$('bankIssue').hidden;
  return [action];
}

function showCardDuplicates(key){
  if(pendingWallet)return;
  if(privateMode)return toast(L('Mostra gli importi per verificare i doppioni.'));
  const available=()=>walletData && walletPort && $('walletIssue').hidden && $('bankIssue').hidden;
  if(!available())return toast(L('Dati non disponibili. Riprova tra poco.'));
  const data=walletData, banks=bankAccounts, groups=duplicateGroups(), fromList=typeof key!=='string';
  const changed=L('I movimenti sono cambiati. Riapri i doppioni e verifica le due righe.');
  const panel=el('div','entryForm');
  panel.id='duplicateEditor';

  function row(id,t,caption,kind,click){
    const node=click?button('tx',click):el('div','tx');
    const desc=el('span'), value=el('span','cash');
    const meta=el('small');
    meta.append(caption,' · ',day(t.date));
    desc.append(el('strong','route',txName(t)),meta,el('small','category',kind));
    money(value,t,true);
    node.append(badge(id),desc,value);
    return node;
  }

  function original(id,t){
    const kind=Splits.has(data,id,t)?L('Suddiviso'):
      Transfers.has(data,id,t)?L('Giroconto'):categoryName(Categories.get(data,id,t));
    return row(id,t,dateLabels[t.dateKind] || L('Data'),kind);
  }

  function review(g){
    if(privateMode || pendingWallet)return;
    if(!g || data!==walletData || banks!==bankAccounts)return toast(changed);
    const {keep,merged,blocked,manual,isManual,archived,accountId:id}=g;
    const second=g.rows.find(t=>t!==keep);
    const rows=el('div','block'), error=el('div');
    rows.append(original(id,keep),original(id,second));
    error.id='entryError';
    error.setAttribute('role','alert');
    const title=el('h3','group');
    title.append(labels[id],' · ',L('Due righe originali'));
    panel.replaceChildren(title,rows);
    if(archived)panel.append(el('p','note',L('Riattiva il portafoglio per modificare questa scelta.')));
    else if(blocked)panel.append(el('p','note renew',L('Controlla categorie, suddivisioni e giroconti. Le modifiche delle due righe sono incompatibili.')));
    else{
      const hint=merged?L('Se le separi, entrambe le righe torneranno in Movimenti, analisi e budget.'):
        L('Accorpa solo se è la stessa operazione. FinMate conterà la prima riga e conserverà entrambe le originali.');
      if(merged && !manual)panel.append(el('p','note',L('FinMate ha accorpato queste righe in automatico.')));
      panel.append(el('p','note',hint));
      if(isManual){
        const account=accounts.find(a=>a.id===id), amount=account.balance;
        const delta=merged?keep.cents:-keep.cents;
        const before=pair(L('Saldo attuale'),''), after=pair(merged?L('Dopo la separazione'):L('Dopo l’accorpamento'),'');
        money(before.lastElementChild,amount);
        money(after.lastElementChild,g.mark?amount:{...amount,cents:amount.cents+delta});
        panel.append(before,after);
        if(g.mark){
          const mark=account.transactions.find(t=>t.valuation && t.date===g.mark.date);
          const line=pair(L('Rettifica valore titoli')+' · '+day(mark.date),'');
          const from=el('span'), to=el('span');
          money(from,mark,true);
          money(to,{...mark,cents:mark.cents-delta},true);
          line.lastElementChild.append(from,' → ',to);
          panel.append(line);
        }
      }else panel.append(el('p','note',L('Il saldo bancario resta invariato.')));
    }
    panel.append(error);

    // Non usare la lista in memoria per confermare dopo un aggiornamento della banca.
    const expected=JSON.stringify(g);
    function save(keepId){
      if(pendingWallet || privateMode || archived)return;
      try{
        if(data!==walletData || !available())throw Error();
        const raw=beforeDuplicates(data,bankAccounts);
        const current=CardDuplicates.groups(data,raw).find(x=>x.key===g.key);
        if(!current || JSON.stringify(current)!==expected)throw Error();
        persist(CardDuplicates.decide(data,raw,g.key,keepId),
          keepId?L('Movimenti accorpati'):merged?L('Movimenti separati'):L('Movimenti tenuti separati'));
      }catch{error.textContent=changed;}
    }
    const canMerge=!merged && !blocked && !archived;
    if(canMerge){
      const merge=button('action',()=>save(isManual?keep.manualId:keep.localId),L('Accorpa movimenti'));
      merge.id='duplicateMerge';
      panel.append(merge);
    }
    if(!archived && !g.separated){
      const separate=button(canMerge?'action secondaryAction':'action',()=>save(null),
        merged?L('Separa movimenti'):L('Tieni separati'));
      separate.id='duplicateSeparate';
      panel.append(separate);
    }
    const cancel=button('action secondaryAction',fromList?showList:closeSheet,fromList?L('Torna all’elenco'):L('Annulla'));
    cancel.id='duplicateCancel';
    panel.append(cancel);
    openSheet(merged?L('Separa movimenti'):L('Verifica doppione'),panel);
  }

  if(!fromList)return review(groups.find(g=>g.key===key));
  const picker=el('select'), field=el('label','',L('Portafoglio')), list=el('div','block');
  picker.id='duplicateWallet';
  list.id='duplicateList';
  const ids=new Set(accounts.map(a=>a.id));
  const empty=el('p','note',L('Nessuna coppia di movimenti da verificare.'));
  for(const id of ['',...ids]){
    const option=el('option','',id?labels[id]:L('Tutti i portafogli'));
    option.value=id;
    picker.append(option);
  }
  field.append(picker);
  picker.value=ids.has(filter)?filter:'';
  function render(){
    list.replaceChildren();
    const visible=groups.filter(g=>!picker.value || g.accountId===picker.value);
    list.hidden=!visible.length;
    empty.hidden=!!visible.length;
    for(const g of visible.sort((a,b)=>b.keep.date.localeCompare(a.keep.date))){
      const status=g.separated?L('Tenuti separati'):g.blocked?L('Modifiche incompatibili'):g.merged?
        (g.manual?L('Accorpati'):L('Accorpati in automatico')):L('Possibile doppione');
      list.append(row(g.accountId,g.keep,labels[g.accountId],status,()=>review(g)));
    }
  }
  picker.onchange=render;
  function showList(){
    if(privateMode || pendingWallet)return;
    render();
    panel.replaceChildren(field,list,empty);
    openSheet(L('Doppioni'),panel);
  }
  showList();
}
