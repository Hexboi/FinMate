function budgetMonthName(ym) {
  return new Date(ym+'-01T12:00:00').toLocaleDateString(appLocale,{month:'long',year:'numeric'});
}

// Il campo nativo resta interattivo per il selettore condiviso e per i lettori di schermo.
function budgetMonthField(input) {
  const box=el('span','budgetMonthField'), label=el('span','budgetMonthLabel');
  label.id=input.id+'Label';
  label.setAttribute('aria-live','polite');
  input.setAttribute('aria-haspopup','dialog');
  const render=()=>{label.textContent=input.value?budgetMonthName(input.value):L('Scegli il mese');};
  input.addEventListener('change',render);
  render();
  box.append(label,icon('down',18),input);
  return box;
}

function showBudgets() {
  const panel=el('section'), period=el('div'), month=el('input');
  panel.id='budgetPanel';
  month.id='budgetMonth';
  month.type='month';
  month.min='0001-01';
  month.max='9999-12';
  month.value=todayISO().slice(0,7);
  month.setAttribute('aria-label',L('Mese del budget'));
  month.onchange=updateBudgets;
  function step(id,delta,label) {
    const b=button('round',()=>{
      const d=new Date(month.value+'-01T12:00:00');
      d.setMonth(d.getMonth()+delta);
      month.value=String(d.getFullYear()).padStart(4,'0')+'-'+String(d.getMonth()+1).padStart(2,'0');
      updateBudgets();
    },icon('right'));
    b.id=id;
    b.setAttribute('aria-label',label);
    return b;
  }
  period.setAttribute('role','group');
  period.setAttribute('aria-label',L('Periodo del budget'));
  period.append(step('budgetPrev',-1,L('Mese precedente')),budgetMonthField(month),step('budgetNext',1,L('Mese successivo')));
  const editor=el('div'), add=el('button','action',L('Nuovo budget')), rows=el('div');
  editor.id='budgetEditor';
  add.id='budgetAdd';
  rows.id='budgetRows';
  period.id='budgetPeriod';
  panel.append(period,editor,rows,add);
  openSheet(L('Budget'),panel);
  updateBudgets();
}

function updateBudgets() {
  const month=$('budgetMonth');
  if (!month) return;
  const root=$('budgetRows'), add=$('budgetAdd'), editor=$('budgetEditor'), data=walletData;
  editor.hidden=privateMode;
  if (privateMode && !pendingWallet) editor.replaceChildren();
  const editing=!!editor.children.length;
  $('budgetPanel').classList.toggle('budgetEditing',editing);
  if (editing || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month.value) || month.value<month.min)
    month.value=month.dataset.last || todayISO().slice(0,7);
  const hasBudgets=Object.values(data?.budgets || {}).some(limits=>Object.keys(limits).length);
  if (!editing && !hasBudgets)month.value=todayISO().slice(0,7);
  const ym=month.dataset.last=month.value, name=budgetMonthName(ym);
  if ($('budgetMonthLabel').textContent!==name)$('budgetMonthLabel').textContent=name;
  month.disabled=editing;
  $('budgetPrev').disabled=editing || ym<=month.min;
  $('budgetNext').disabled=editing || ym>=month.max;
  $('sheetTitle').textContent=editing?$('budgetForm').dataset.title:L('Budget');
  $('budgetPeriod').hidden=editing || privateMode || !hasBudgets;
  root.hidden=editing;
  add.hidden=editing;
  if (editing) return;
  add.disabled=true;
  root.replaceChildren();
  const panel=$('budgetPanel');
  panel.classList.remove('budgetEmpty');
  if (privateMode || !data || !walletPort || !$('walletIssue').hidden) {
    add.hidden=true;
    root.append(el('p','empty',privateMode?L('Mostra gli importi per vedere i budget.'):L('Archivio non disponibile.')));
    return;
  }
  const targets=[...Budgets.targets(data).values()];
  const recurring=data.budgets?.recurring || {}, local=data.budgets?.[ym] || {};
  function euros(cents) {
    const digits=String(cents).padStart(3,'0');
    return digits.slice(0,-2)+decimalMark+digits.slice(-2);
  }
  let rows;
  try {rows=Budgets.rows(data,accounts,ym);}
  catch {root.append(el('p','note renew',L('Controlla gli importi dei movimenti.')));return;}
  const free=targets.find(c=>!c.archived && !local[c.id] && !recurring[c.id]);
  add.disabled=add.hidden=!free;
  add.onclick=()=>edit();
  add.replaceChildren(icon('plus'),hasBudgets?L('Nuovo budget'):L('Crea budget'));
  if (!rows.length){
    panel.classList.add('budgetEmpty');
    const art=el('div','budgetArt');
    art.setAttribute('aria-hidden','true');
    art.append(icon('target',48));
    root.append(art,el('h3','',hasBudgets?L('Nessun budget questo mese'):L('Nessun budget')));
  }
  for(const r of rows){
    const row=el('section','budgetRow'), head=el('div','row budgetHead'), title=el('div');
    const monthly=!!local[r.id], override=monthly && !!recurring[r.id];
    row.dataset.id=r.id;
    row.dataset.level=r.level;
    row.dataset.scope=monthly?'month':'recurring';
    row.dataset.override=String(override);
    const source=el('p','budgetSource',monthly?L('Solo questo mese'):L('Tutti i mesi'));
    if(override) source.textContent=L('Eccezione · Base ')+euros(recurring[r.id])+' €';
    title.append(el('h3','',r.name),source);
    head.append(r.id==='all'?badge('wallet'):categoryIcon(targets.find(c=>c.id===r.id)),title);
    const figures=el('div','budgetFigures'), spent=el('b','budgetSpent'), limit=el('b','budgetLimit');
    const used=el('div','',L('Speso')), cap=el('div','',L('Limite'));
    money(spent,{cents:r.spent,currency:'EUR'});
    money(limit,{cents:r.limit,currency:'EUR'});
    used.append(spent);
    cap.append(limit);
    figures.append(used,cap);
    row.append(head,figures);
    const foot=el('div','spread budgetFoot');
    if (r.available) {
      const percent=100*r.spent/r.limit, track=el('div','budgetTrack'), bar=el('div');
      const value=r.level==='over' && percent<101?'>100%':Math.floor(percent)+'%';
      track.setAttribute('role','progressbar');
      track.setAttribute('aria-label',L('Budget utilizzato per ')+r.name);
      track.setAttribute('aria-valuenow',String(Math.min(100,Math.floor(percent))));
      track.setAttribute('aria-valuetext',value);
      bar.style.width=Math.min(100,percent)+'%';
      track.append(bar);
      row.append(track);
      const remaining=el('b','budgetRemaining');
      money(remaining,{cents:Math.abs(r.remaining),currency:'EUR'});
      const line=el('span','',r.remaining<0?L('Oltre il limite · '):r.remaining===0?L('Limite raggiunto'):L('Residuo · '));
      if(r.remaining)line.append(remaining);
      foot.append(line,el('b','',value));
    } else foot.append(el('span','',L('Spese non disponibili')));
    const actions=el('div','row budgetActions');
    for (const remove of [false,true]) {
      const label=remove?L('Rimuovi'):L('Modifica');
      const b=button(remove?'budgetRemove':'budgetEdit',()=>edit(r,remove),label);
      b.setAttribute('aria-label',label+L(' budget per ')+r.name);
      actions.append(b);
    }
    row.append(foot,actions);
    root.append(row);
  }

  function edit(row,remove=false) {
    if (privateMode || pendingWallet || data!==walletData || editor.children.length) return;
    const form=el('form','entryForm'), error=el('div'), category=el('select'), amount=el('input');
    form.id='budgetForm';
    form.dataset.title=remove?L('Rimuovi budget'):row?L('Modifica budget'):L('Nuovo budget');
    form.noValidate=true;
    form.autocomplete='off';
    error.id='entryError';
    error.setAttribute('role','alert');
    const id=row?.id, archived=targets.find(c=>c.id===id)?.archived;
    const scope=el('div','segments'), date=el('input'), period=el('label','',L('Mese'));
    scope.id='budgetScope';
    scope.setAttribute('role','group');
    scope.setAttribute('aria-label',L('Validità del budget'));
    const single=button('',()=>choose('month'),row?name:L('Un mese'));
    const repeat=button('',()=>choose('recurring'),L('Tutti i mesi'));
    single.type=repeat.type='button';
    if (!(remove || archived) || local[id]) scope.append(single);
    if (!(remove || archived) || recurring[id]) scope.append(repeat);
    scope.hidden=scope.children.length===1;
    date.id='budgetDate';
    date.type='month';
    date.min=month.min;
    date.max=month.max;
    date.value=ym;
    date.setAttribute('aria-label',L('Mese del limite'));
    period.append(budgetMonthField(date));
    const save=el('button',remove?'action danger':'action'), hint=el('p','budgetHint');
    hint.id='budgetHint';
    hint.setAttribute('aria-live','polite');
    if (remove) {
      form.append(el('h3','budgetName',row.name),scope);
    } else {
      const label=el('label','',L('Categoria')), field=el('label','budgetAmount',L('Limite mensile'));
      category.id='budgetCategory';
      for (const target of targets) if (!target.archived || target.id===id) {
        const option=el('option','',target.name);
        option.value=target.id;
        category.append(option);
      }
      category.value=id || free.id;
      category.onchange=describe;
      date.onchange=refreshOptions;
      amount.id='budgetAmount';
      amount.type='text';
      amount.inputMode='decimal';
      amount.placeholder=L('0,00');
      amount.maxLength=24;
      amount.required=true;
      label.append(category);
      const line=el('span','row');
      const euro=el('span','','€');
      euro.setAttribute('aria-hidden','true');
      line.append(amount,euro);
      field.append(line);
      form.append(field,scope,period,label);
    }
    const drafts={};
    const periodKey=()=>scope.value==='recurring'?'recurring':row?ym:date.value;
    const conflict=L('Per questa categoria esiste già un budget nel periodo scelto.');
    function refreshOptions(){
      const key=periodKey(), taken=Budgets.occupied(data,key);
      // Se il limite non esiste ancora, si crea una base o un’eccezione sulla categoria aperta.
      category.disabled=!!row && !data.budgets[key]?.[id];
      for(const option of category.options)
        option.disabled=option.value!==id && taken.has(option.value);
      describe();
    }
    function describe(){
      const all=scope.value==='recurring', moving=row && category.value!==id;
      error.textContent=category.selectedOptions[0]?.disabled?conflict:'';
      save.textContent=moving?L('Sposta budget'):!row?L('Crea budget'):!category.disabled?L('Salva modifiche'):
        all?L('Crea limite ricorrente'):L('Crea eccezione');
      let text='';
      if(moving){
        if(all)text=L('Sposti il limite ricorrente di ')+row.name+L('. Le eccezioni restano nella categoria iniziale.');
        else text=L('Sposti solo il limite di ')+name+'.'+(recurring[id]?L(' Per ')+row.name+L(' torna il limite di ')+euros(recurring[id])+' €.':'');
      }else if(all){
        text=local[id]?L('Per ')+name+L(' resta il limite di ')+euros(local[id])+' €.':L('Include anche i mesi passati.');
      }else if(recurring[id])text=L('Per ')+name+L(' sostituisce il limite di ')+euros(recurring[id])+' €.';
      hint.textContent=text;
      hint.hidden=!text;
    }
    function choose(value){
      if (scope.value && row && !remove)drafts[scope.value]={amount:amount.value,id:category.value};
      scope.value=value;
      const all=value==='recurring';
      repeat.setAttribute('aria-pressed',String(all));
      single.setAttribute('aria-pressed',String(!all));
      period.hidden=all || !!row;
      const current=all?recurring[id]:local[id];
      error.textContent='';
      if(remove){
        const restore=!all && recurring[id];
        save.textContent=restore?L('Ripristina limite ricorrente'):L('Conferma rimozione');
        hint.textContent=all?
          L('Rimuovi il limite di ')+euros(current)+L(' € da tutti i mesi. Le eccezioni restano valide.'):
          restore?L('Per ')+name+L(' tornerà il limite di ')+euros(recurring[id])+' €.':
          L('Rimuovi il limite di ')+euros(current)+L(' € per ')+name+'?';
        return;
      }
      if(row){
        amount.value=drafts[value]?.amount ?? euros(current || row.limit);
        category.value=drafts[value]?.id ?? id;
      }
      refreshOptions();
    }
    choose(row && !local[id]?'recurring':'month');
    save.type='submit';
    save.id=remove?'budgetRemoveConfirm':'budgetSave';
    const cancel=button('action secondaryAction',()=>{
      if (pendingWallet) return;
      editor.replaceChildren();
      updateBudgets();
      add.focus({preventScroll:true});
    },L('Annulla'));
    cancel.type='button';
    cancel.id='budgetCancel';
    form.append(hint,error,save,cancel);
    form.onsubmit=e=>{
      e.preventDefault();
      if (pendingWallet || privateMode || !walletPort || !walletData) return;
      if (data!==walletData || !$('walletIssue').hidden || month.value!==ym) {
        error.textContent=L('I dati sono cambiati. Riapri il budget.');
        return;
      }
      const cents=remove?null:inputCents(amount.value);
      if (!remove && !(cents>0)) {
        error.textContent=L('Inserisci un importo positivo.');
        amount.focus();
        return;
      }
      const key=periodKey(), target=remove?id:category.value;
      if(!key){error.textContent=L('Seleziona un mese.');return;}
      if(!target){error.textContent=L('Scegli una categoria.');return;}
      if(target!==id && Budgets.occupied(data,key).has(target)){
        error.textContent=conflict;
        return;
      }
      try {
        const next=row && target!==id?Budgets.move(data,key,id,target,cents):Budgets.set(data,key,target,cents);
        const restored=remove && key===ym && recurring[id];
        form.dataset.returnMonth=key==='recurring'?ym:key;
        persist(next,restored?L('Limite ricorrente ripristinato'):remove?L('Budget rimosso'):L('Budget salvato'));
      } catch {error.textContent=L('Controlla la categoria e il limite.');}
    };
    editor.append(form);
    updateBudgets();
    document.querySelector('.sheet').scrollTop=0;
    (remove?cancel:amount).focus({preventScroll:true});
  }
}
