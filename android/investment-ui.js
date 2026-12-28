function investError(){
  const error=el('div');
  error.id='entryError';
  error.setAttribute('role','alert');
  return error;
}

function investAmount(cents){
  if(!Number.isSafeInteger(cents) || cents<0)return '';
  const digits=String(cents).padStart(3,'0');
  return digits.slice(0,-2)+decimalMark+digits.slice(-2);
}

function openInvestOpening(){
  if(!walletData || !walletPort || pendingWallet || privateMode || !$('walletIssue').hidden ||
     Manual.archived(walletData,'invest'))return;
  const form=el('form','entryForm'), value=el('input'), error=investError();
  form.id='investmentPanel';
  form.autocomplete='off';
  const label=el('label','amount',L('Capitale iniziale in euro'));
  value.id='investOpening';
  value.inputMode='decimal';
  value.maxLength=24;
  value.placeholder=L('0,00');
  value.value=investAmount(walletData.opening.invest);
  label.append(value);
  const save=button('action',null,L('Salva capitale iniziale'));
  save.id='investOpeningSave';
  save.type='submit';
  form.append(el('p','note',L('Inserisci quanto avevi già investito prima dei movimenti registrati. I versamenti si aggiungono e i disinvestimenti si sottraggono.')),label);
  if(walletData.investments?.marks.length)
    form.append(el('p','note',L('La valutazione di mercato più recente resta valida. Per cambiare il saldo attuale usa «Aggiorna valore di mercato».')));
  form.append(error,save,investCancel());
  form.onsubmit=e=>{
    e.preventDefault();
    if(privateMode || pendingWallet)return;
    const cents=inputCents(value.value);
    if(cents===null || cents<0){
      error.textContent=L('Inserisci un importo pari o superiore a zero.');
      return;
    }
    try{persist(Investments.opening(walletData,cents),L('Capitale iniziale salvato'));}
    catch(e){error.textContent=L(e.message);}
  };
  openSheet(L('Capitale iniziale'),form);
}

function openInvestments(editDate=''){
  if(!walletData || !walletPort || !$('walletIssue').hidden)return;
  if(Manual.archived(walletData,'invest'))return showWallets('invest');
  const account=accounts.find(a=>a.id==='invest'), v=walletData.investments;
  // Conserva l'insieme visto all'apertura. Un aggiornamento bancario durante
  // la modifica non deve far risultare già inclusi i versamenti appena arrivati.
  const snapshot=beforeDuplicates(walletData);
  if(privateMode)return showTradePlan();
  const error=investError();
  const form=el('form','entryForm'), value=el('input'), date=el('input');
  form.id='investmentPanel';
  form.autocomplete='off';
  value.id='investValue';
  value.inputMode='decimal';
  value.maxLength=24;
  value.placeholder=L('0,00');
  date.type='date';
  date.id='investDate';
  date.value=editDate || todayISO();
  date.max=todayISO();
  const amount=el('label','amount',L('Valore dei soli titoli in euro')), when=el('label','',L('Data della valutazione'));
  amount.append(value);
  when.append(date);
  const save=button('action',null,L('Salva valutazione'));
  save.id='investSave';
  save.type='submit';
  const notice=el('p','note'), scope=el('p','note');
  let typed=false;
  value.oninput=()=>{typed=true;};
  const remove=button('walletLink walletRemove',()=>{
    const chosen=date.value;
    openSheet(L('Eliminare la valutazione?'),el('p','note',L('Il patrimonio verrà ricalcolato senza la valutazione del ')+day(chosen)+'.'),investError(),
      button('action danger',()=>persist(Investments.mark(walletData,chosen,null),L('Valutazione eliminata')),L('Elimina valutazione')),
      investCancel(()=>openInvestments(chosen)));
  },L('Rimuovi valutazione'));
  remove.id='investRemoveValue';
  remove.type='button';
  function showMark(){
    const current=v?.marks.find(m=>m.date===date.value);
    const today=date.value===todayISO();
    if(!typed)value.value=investAmount(today?account?.balance.cents:current?.cents);
    scope.textContent=today?
      L('Inserisci il totale attuale, non la variazione. I nuovi giroconti aggiorneranno il valore anche oggi.'):
      L('Per una data passata inserisci il valore a fine giornata, comprese tutte le operazioni di quel giorno.');
    notice.textContent=current?L('Il salvataggio sostituisce la valutazione di questo giorno.'):
      date.value<account?.asOf?L('Aggiorni lo storico. Il saldo usa la valutazione più recente.'):'';
    remove.hidden=!current;
  }
  date.onchange=showMark;
  showMark();
  form.append(el('p','note',L('Inserisci il valore di mercato dei soli titoli. Escludi la liquidità già conteggiata sul conto TR.')),amount,when,
    scope,notice,error,save,investCancel(),remove);
  form.onsubmit=e=>{
    e.preventDefault();
    const cents=inputCents(value.value);
    if(cents===null || cents<0 || !date.value || date.value>todayISO() || !date.validity.valid){
      error.textContent=L('Verifica la data e inserisci un valore pari o superiore a zero.');
      return;
    }
    if(privateMode || pendingWallet)return;
    if(!bankLoaded || !$('bankIssue').hidden){
      error.textContent=L('Attendi il caricamento dei movimenti e riprova.');
      return;
    }
    try{
      const rows=date.value===todayISO()?snapshot:undefined;
      persist(Investments.mark(walletData,date.value,cents,rows),L('Valutazione salvata'));
    }
    catch(e){error.textContent=L(e.message);}
  };
  openSheet(L('Aggiorna valore di mercato'),form);
}

function investmentButton(t){
  if(t.cents<0)return planAction(t);
  const launch=button('action secondaryAction',()=>{
    const error=investError(), content=[detail(txName(t),'invest',t,true),pair(L('Data'),day(t.date)),
      el('p','note',L('Il denaro torna dai titoli alla liquidità. Il movimento viene escluso dalle entrate.'))];
    const action=button('action',()=>{
      try{
        if(privateMode || !$('bankIssue').hidden)throw Error(L('Riapri il conto e verifica il movimento.'));
        persist(Investments.set(walletData,accounts,t,true),L('Giroconto titoli salvato'));
      }catch(e){error.textContent=L(e.message);}
    },L('Conferma giroconto'));
    action.id='investConfirm';
    const panel=el('section');
    panel.id='investReview';
    panel.append(...content,error,action);
    openSheet(L('Disinvestimento'),panel);
  },L('Segna come disinvestimento'));
  launch.disabled=privateMode;
  launch.id='investLink';
  return launch;
}

function showInvestmentTransfer(t){
  const entry=accounts.find(a=>a.id==='tr')?.transactions.find(p=>p.localId===t.localId);
  if(!entry?.investment)return;
  if(entry.cents<0 && !privateMode && !Manual.archived(walletData,'invest'))return planDetail(entry,t);
  const error=investError(), info=[detail(txName(entry),'invest',t,true),pair(L('Conto'),labels[t.peer==='tr'?'invest':'tr']),pair(L('Data'),day(t.date)),
    pair(L('Da'),labels[entry.cents<0?'tr':'invest']),pair(L('Verso'),labels[entry.cents<0?'invest':'tr']),
    pair(L('Origine'),entry.investRule?L('Regola mensile'):L('Scelta manuale')),
    el('p','note',L('Il giroconto è escluso da spese ed entrate. Scollegando questa operazione resta la sola riga bancaria, con la categoria originale. Le regole mensili restano attive.'))];
  if(!privateMode && !Manual.archived(walletData,'invest')){
    const unlink=button('action danger',()=>{
      try{persist(Investments.set(walletData,accounts,entry,false),L('Giroconto scollegato'));}
      catch(e){error.textContent=L(e.message);}
    },L('Scollega solo questo giroconto'));
    unlink.id='investUnlink';
    info.push(error,unlink);
  }
  info.push(button('action secondaryAction',showTradePlan,L('Gestisci titoli')));
  openSheet(L('Giroconto titoli'),...info);
}

function investCancel(back=showTradePlan){
  const b=button('action secondaryAction',back,L('Annulla'));
  b.id='investCancel';
  b.type='button';
  return b;
}

function investRules(rules){
  const section=el('section','investRules');
  section.append(el('h3','',L('Regole mensili')));
  if(privateMode){
    section.append(el('p','note',L('Mostra gli importi per gestire le regole.')));
    return section;
  }
  for(const rule of rules){
    const text=el('span'), value=el('b'), days=Investments.ruleDays(rule);
    const when=(days.length===1?L('Giorno '):L('Giorni '))+days.join(', ');
    text.append(el('strong','',rule.title),el('small','',when+L(' · ±3 giorni')));
    money(value,{cents:-rule.cents,currency:'EUR'});
    const row=button('investRule',()=>editInvestRule(rule),text,value,icon('right',17));
    row.setAttribute('aria-label',L('Modifica ')+rule.title+', '+when+', '+value.textContent+L(' per rata'));
    section.append(row);
  }
  const add=button('action secondaryAction',()=>editInvestRule(),icon('plus',18),L('Aggiungi regola'));
  add.id='investRuleAdd';
  section.append(add);
  return section;
}

function editInvestRule(rule=null){
  if(privateMode || pendingWallet)return;
  const form=el('form','entryForm'), error=investError(), amount=el('input'), name=el('input');
  form.id='investRuleForm';
  form.autocomplete='off';
  amount.id='investRuleAmount';
  amount.inputMode='decimal';
  amount.maxLength=24;
  amount.placeholder=L('0,00');
  if(rule)amount.value=String(Math.floor(-rule.cents/100))+decimalMark+String(-rule.cents%100).padStart(2,'0');
  name.id='investRuleTitle';
  name.maxLength=200;
  name.value=rule?.title || 'Addebito';
  const value=el('label','amount',L('Importo per versamento in euro')), title=el('label','',L('Descrizione sul conto TR'));
  value.append(amount);
  title.append(name);
  const field=el('fieldset'), grid=el('div','investDays');
  field.append(el('legend','',L('Giorni del mese')),grid);
  const days=new Set(rule?Investments.ruleDays(rule):[]);
  for(let n=1;n<=31;n++){
    const b=button('',()=>{
      if(days.has(n))days.delete(n);else days.add(n);
      b.setAttribute('aria-pressed',String(days.has(n)));
    },String(n));
    b.type='button';
    b.dataset.day=String(n);
    b.setAttribute('aria-pressed',String(days.has(n)));
    grid.append(b);
  }
  const save=button('action',null,rule?L('Salva modifiche'):L('Crea regola'));
  save.id='investRuleSave';
  save.type='submit';
  const start=el('input'), from=el('label','',L('Primo mese da controllare'));
  start.id='investRuleStart';
  start.type='month';
  const nextMonth=new Date(todayISO().slice(0,7)+'-01T00:00:00Z');
  nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);
  start.value=nextMonth.toISOString().slice(0,7);
  from.append(start);
  form.append(value,title,field,from,
    el('p','note',L('Scegli un mese passato per includere lo storico. Per ogni rata serve un solo addebito con la stessa descrizione e importo entro 3 giorni dalla data scelta. Le conferme precedenti restano valide.')),
    error,save);
  function commit(next){
    if(privateMode || pendingWallet || !$('bankIssue').hidden || !bankLoaded){
      error.textContent=L('Attendi il caricamento dei movimenti e riprova.');
      return;
    }
    try{
      const data=Investments.editRule(walletData,accounts,rule,next);
      persist(data,next?L('Regola mensile salvata'):L('Regola rimossa'));
    }catch(e){error.textContent=L(e.message);}
  }
  form.onsubmit=e=>{
    e.preventDefault();
    const cents=inputCents(amount.value);
    if(!(cents>0))error.textContent=L('Inserisci un importo positivo.');
    else if(!name.value.trim())error.textContent=L('Inserisci la descrizione dell’addebito.');
    else if(!days.size)error.textContent=L('Scegli almeno un giorno del mese.');
    else if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(start.value) || start.value<'0001-02')error.textContent=L('Scegli il primo mese.');
    else {
      const anchor=new Date(start.value+'-01T00:00:00Z');
      anchor.setUTCDate(0);
      commit({date:anchor.toISOString().slice(0,10),cents:-cents,title:name.value,days:[...days]});
    }
  };
  if(rule){
    const remove=button('action danger',()=>{
      const yes=button('action danger',()=>commit(null),L('Rimuovi regola'));
      yes.id='investRuleConfirmRemove';
      error.textContent='';
      const box=el('section');
      box.id='investReview';
      box.append(el('p','note',L('I versamenti già riconosciuti resteranno confermati. Le prossime rate andranno indicate singolarmente.')),
        error,yes,investCancel(()=>editInvestRule(rule)));
      openSheet(L('Rimuovere la regola?'),box);
    },L('Rimuovi regola'));
    remove.type='button';
    remove.id='investRuleRemove';
    form.append(remove);
  }
  form.append(investCancel());
  openSheet(rule?L('Modifica regola'):L('Nuova regola mensile'),form);
}
