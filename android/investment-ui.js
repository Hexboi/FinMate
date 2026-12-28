function investError(){
  const error=el('div');
  error.id='entryError';
  error.setAttribute('role','alert');
  return error;
}

function openInvestments(editDate=''){
  if(!walletData || !walletPort || !$('walletIssue').hidden)return;
  if(Manual.archived(walletData,'invest'))return showWallets('invest');
  const account=accounts.find(a=>a.id==='invest'), v=walletData.investments;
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
  const amount=el('label','amount',L('Valore dei soli titoli in euro')), when=el('label','',L('Valutazione a fine giornata'));
  amount.append(value);
  when.append(date);
  const save=button('action',null,L('Salva valutazione'));
  save.id='investSave';
  save.type='submit';
  const notice=el('p','note');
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
    if(!typed)value.value=current?String(Math.floor(current.cents/100))+decimalMark+String(current.cents%100).padStart(2,'0'):'';
    notice.textContent=current?L('Il salvataggio sostituisce la valutazione di questo giorno.'):
      date.value<account?.asOf?L('Aggiorni lo storico. Il saldo usa la valutazione più recente.'):'';
    remove.hidden=!current;
  }
  date.onchange=showMark;
  showMark();
  form.append(el('p','note',L('Inserisci il valore di mercato dei soli titoli. Escludi la liquidità già conteggiata sul conto TR.')),amount,when,
    el('p','note',L('Includi tutte le operazioni fino alla data scelta. Solo i movimenti successivi si sommeranno al valore.')),
    notice,error,save,investCancel(),remove);
  form.onsubmit=e=>{
    e.preventDefault();
    const cents=inputCents(value.value);
    if(cents===null || cents<0 || !date.value || date.value>todayISO() || !date.validity.valid){
      error.textContent=L('Verifica la data e inserisci un valore pari o superiore a zero.');
      return;
    }
    try{persist(Investments.mark(walletData,date.value,cents),L('Valutazione salvata'));}
    catch(e){error.textContent=L(e.message);}
  };
  openSheet(account?.asOf?L('Aggiorna il valore'):L('Valutazione iniziale'),form);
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
