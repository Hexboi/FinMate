// Si sceglie la riga bancaria, il movimento speculare viene proiettato nel portafoglio.
function tradePlanRows(){
  return (accounts.find(a=>a.id==='tr')?.transactions || []).filter(t=>t.cents<0 && (t.investment || t.planCandidate))
    .sort((a,b)=>b.date.localeCompare(a.date));
}
function tradePlanButton(){
  const title=el('span');
  title.append(el('strong','',L('Investimenti TR')),el('small','',L('Valore e versamenti')));
  const b=button('row',showTradePlan,badge('invest'),title,el('span','planSummary',L('Configura')),icon('right',16));
  b.id='walletInvest';
  return b;
}
function showTradePlan(){
  if(!walletData || !walletPort || !$('walletIssue').hidden)return;
  if(Manual.archived(walletData,'invest'))return showWallets('invest');
  const panel=el('section'), rows=tradePlanRows(), months=new Map();
  panel.id='tradePlan';
  const account=accounts.find(a=>a.id==='invest'), hero=el('div','investIntro'), amount=el('strong');
  const last=walletData.investments?.marks.slice(-1)[0], base=last?.cents ?? walletData.opening.invest ?? 0;
  if(account)money(amount,account.balance);
  else amount.textContent=L('Investimenti TR');
  hero.append(el('span','',account?L('Valore stimato'):L('Portafoglio titoli')),amount);
  if(account){
    const line=(name,cents,signed=false)=>{
      const row=el('div','spread'), sum=el('b');
      money(sum,{cents,currency:'EUR'},signed);
      row.append(el('span','',name),sum);
      hero.append(row);
    };
    line(last?L('Valutazione del ')+day(last.date):L('Capitale iniziale'),base);
    const total=account.balance.cents;
    line(last?L('Movimenti successivi'):L('Movimenti netti'),Number.isSafeInteger(total)?total-base:null,true);
  }else hero.append(el('small','',L('Parti da zero oppure indica il capitale già investito.')));
  panel.append(hero);
  if(account?.balance.cents<0)panel.append(el('p','note renew',L('Stima negativa. Controlla i movimenti e aggiorna la valutazione.')));
  if(!privateMode){
    const opening=button(account?'action secondaryAction':'action',openInvestOpening,
      account?L('Modifica capitale iniziale'):L('Imposta capitale iniziale'));
    opening.id='investEditOpening';
    if(account){
      const value=button('action',()=>openInvestments(),L('Aggiorna valore di mercato'));
      value.id='investEditValue';
      panel.append(value,opening);
    }else{
      const error=investError(), empty=button('action secondaryAction',()=>{
        if(privateMode || pendingWallet || walletData.investments)return;
        try{persist(Investments.opening(walletData,0),L('Portafoglio creato'));}
        catch(e){error.textContent=L(e.message);}
      },L('Crea portafoglio a zero'));
      empty.id='investStartEmpty';
      panel.append(opening,empty,error);
    }
  }
  if(account){
    const movements=button('action secondaryAction',()=>selectAccount('invest'),L('Mostra movimenti dei titoli'));
    movements.id='investMovements';
    panel.append(movements);
  }
  panel.append(investRules(TradePlan.settings(walletData).rules),el('h3','',L('Addebiti sul conto')));
  if(!rows.length)panel.append(el('p','note',L('Nessun versamento o addebito da verificare.')));
  for(const t of rows){
    const ym=t.date.slice(0,7);
    if(!months.has(ym))months.set(ym,[]);
    months.get(ym).push(t);
  }
  if(privateMode)panel.append(el('p','note',L('Mostra gli importi per verificare i versamenti.')));
  for(const [ym,list] of months){
    const label=new Date(ym+'-01T12:00:00').toLocaleDateString(appLocale,{month:'long',year:'numeric'});
    const taken=list.filter(t=>t.investment);
    const heading=el('div','spread pair'), amount=el('b','',L('Da verificare'));
    if(taken.length)money(amount,{cents:taken.reduce((sum,t)=>sum-t.cents,0),currency:'EUR'});
    heading.append(el('strong','',label),amount);
    panel.append(heading);
    for(const t of list){
      const label=el('span'), value=el('span','cash');
      label.append(el('strong','',day(t.date)),el('small','',t.investment?
        (t.investRule?L('Regola mensile'):L('Versamento confermato')):L('Da verificare · ')+txName(t)));
      money(value,t,true);
      const pick=button('tx',()=>planDetail(t),badge(t.investment?'invest':'possible'),label,value);
      pick.disabled=privateMode;
      panel.append(pick);
    }
  }
  panel.append(button('action secondaryAction',()=>selectAccount('tr'),L('Tutti i movimenti di ')+labels.tr));
  openSheet(account?labels.invest:L('Investimenti Trade Republic'),panel);
}
function canPlanDebit(t){
  if(!walletData || !walletPort || privateMode || !TradePlan.eligible(t) || Manual.archived(walletData,'invest'))return false;
  const rows=accounts.find(a=>a.id==='tr')?.transactions || [];
  const matches=rows.filter(x=>x.localId===t.localId);
  return matches.length===1 && TradePlan.eligible(matches[0]) && Transfers.rows.same(matches[0],t) &&
    matches[0].title===t.title && !accounts.find(a=>a.id==='invest')?.transactions.some(
      p=>p.manualId && Transfers.rows.free(p) && Transfers.rows.opposite(t,p));
}
function reviewPlanDebit(t){
  if(canPlanDebit(t))planDetail(t);
  else toast(L('Riapri il movimento e verifica i dati.'));
}

function planDetail(t,leg=t){
  if(privateMode)return;
  const error=investError(), repeat=el('input'), panel=el('section');
  panel.id='investReview';
  const confirmed=!!t.investment;
  panel.append(detail(txName(t),'invest',leg,true),pair(L('Conto'),labels[leg.peer==='tr'?'invest':'tr']),pair(L('Data'),day(t.date)));
  if(confirmed)panel.append(pair(L('Da'),labels.tr),pair(L('Verso'),labels.invest));
  if(confirmed)panel.append(pair(L('Origine'),t.investRule?L('Regola mensile'):L('Scelta manuale')));
  repeat.type='checkbox';
  repeat.id='investRepeat';
  if(!confirmed && t.title?.trim()){
    const label=el('label','row');
    label.append(repeat,L('Riconosci anche i prossimi mesi'));
    panel.append(label,el('p','note',L('Dal mese successivo al movimento cerca un solo addebito con lo stesso importo e descrizione, entro tre giorni dalla data mensile.')));
  }
  panel.append(el('p','note',confirmed?
    L('Rimuovendo il versamento, solo questa rata torna tra le spese con la categoria originale. Le regole mensili restano attive.'):
    L('Il giroconto accredita il portafoglio titoli. Il saldo bancario resta invariato e il versamento non pesa su spese e budget.')),error);
  function commit(include){
    if(privateMode || pendingWallet || !$('bankIssue').hidden){error.textContent=L('Riapri il movimento e verifica i dati.');return;}
    try{
      const data=TradePlan.choose(walletData,accounts,t,include,include && repeat.checked);
      persist(data,include?L('Versamento in titoli confermato'):L('Addebito escluso dal piano'));
    }catch(e){error.textContent=L(e.message);}
  }
  const action=button(confirmed?'action danger':'action',()=>commit(!confirmed),confirmed?L('Rimuovi solo questo versamento'):L('Conferma versamento'));
  action.id=confirmed?'investUnlink':'investConfirm';
  panel.append(action);
  if(!confirmed && t.planCandidate)panel.append(button('action secondaryAction',()=>commit(false),L('Non è un versamento')));
  panel.append(button('action secondaryAction',showTradePlan,L('Torna agli investimenti')));
  openSheet(L('Versamento in titoli'),panel);
}
function planAction(t){
  const b=button('action secondaryAction',()=>reviewPlanDebit(t),L('Versamento in titoli'));
  b.disabled=privateMode;
  b.id='investLink';
  b.type='button';
  return b;
}
