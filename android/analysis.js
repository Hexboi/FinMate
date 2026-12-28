// Ogni scheda mantiene il proprio periodo e filtro finché la pagina resta aperta.
function showAnalysis(){
  const panel=el('section'), now=todayISO().slice(0,7);
  panel.id='analysisPanel';
  const views={year:{period:'year',ym:now},month:{period:'month',ym:now},custom:{period:'month',ym:now}};
  let view, filtersOpen=false, masked=privateMode;
  const name=ym=>new Intl.DateTimeFormat(appLocale,{month:'long',year:'numeric'}).format(new Date(ym+'-01T12:00:00'));
  const capital=s=>s[0].toUpperCase()+s.slice(1);
  const monthNames=Array.from({length:12},(_,i)=>capital(new Date(2024,i,1).toLocaleDateString(appLocale,{month:'long'})));
  function dayList(days){
    const ranges=[];
    for (let i=0;i<days.length;i++){
      const start=days[i];
      while(days[i+1]===days[i]+1)i++;
      ranges.push(start===days[i]?String(start):start+'–'+days[i]);
    }
    return ranges.join(', ');
  }
  function open(v,filter=false){
    view=v;
    filtersOpen=filter;
    openSheet(!v?L('Analisi'):v===views.custom?L('Filtri personalizzati'):
      v.period==='year'?L('Andamento annuale'):L('Andamento mensile'),panel);
    render();
  }
  panel.back=()=>{
    if(!view)return false;
    open();
    return true;
  };
  panel.redraw=()=>{
    if(masked!==privateMode){
      masked=privateMode;
      if(masked)for(const v of Object.values(views)){delete v.filters;delete v.saved;}
      filtersOpen=false;
      render();
    }else if(view){
      $('analysisAccounts')?.syncAccounts();
      results();
    }else render();
  };
  function missing(f){
    if(f?.accounts?.some(id=>!accounts.some(a=>a.id===id)))return true;
    if(!f?.category)return false;
    const c=Categories.listFor(walletData || {},true).find(row=>row.id===f.category);
    return !c || !!(f.sub && !c.options.some(o=>o.id===f.sub));
  }
  function render(draft){
    panel.replaceChildren();
    if(!view){
      for(const key of ['year','month']){
        const v=views[key], annual=v.period==='year', prefix=annual?'analysisYear':'analysisMonth';
        const header=el('div','spread'), title=button('trendTitle',()=>open(v),
          el('b','',annual?L('Andamento annuale'):L('Andamento mensile')),icon('right',17));
        title.id=prefix+'Open';
        const filtered=!!Object.keys(v.filters || {}).length;
        const change=button('trendFilter',()=>open(v,true),icon('filters',17),filtered?L('Filtri •'):L('Filtri'));
        change.id=prefix+'Filter';
        change.disabled=privateMode;
        change.setAttribute('aria-label',annual?L('Filtri annuali'):L('Filtri mensili'));
        header.append(title,change);
        const card=button('trendCard',()=>open(v));
        card.id=prefix+'Card';
        const label=annual?v.ym.slice(0,4):capital(name(v.ym));
        try{
          if(!privateMode && missing(v.filters)){
            card.append(el('span','trendChart',L('Verifica conti e categorie nei filtri')));
            panel.append(header,card);
            continue;
          }
          const data=privateMode?null:Stats.report(accounts,walletData,v.ym,v.period,v.filters);
          card.append(summaryBox(data,label,prefix),chart(data,v.period,false));
        }catch{card.append(el('span','note',L('Controlla gli importi dei movimenti.')));}
        panel.append(header,card);
      }
      const custom=button('action secondaryAction',()=>open(views.custom,true),icon('filters',20),L('Filtri personalizzati'),icon('right',18));
      custom.id='analysisCustom';
      custom.disabled=privateMode;
      panel.append(custom);
      return;
    }
    const bar=el('div','analysisPeriod'), annual=view.period==='year';
    if(view===views.custom){
      const mode=el('div','segments');
      for(const key of ['year','month']){
        const pick=button('',()=>{if(view.period!==key && !pendingWallet){view.period=key;render($('analysisFilters'));}},
          key==='year'?L('Anno'):L('Mese'));
        pick.id=key==='year'?'analysisByYear':'analysisByMonth';
        pick.setAttribute('aria-pressed',String(view.period===key));
        mode.append(pick);
      }
      if(!privateMode)panel.append(mode);
    }
    const field=el(annual?'select':'input');
    const min='0001-01', year=Number(view.ym.slice(0,4)), end=Number(now.slice(0,4));
    function go(ym){
      if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) || ym<min || ym>now)return;
      view.ym=ym;
      field.value=annual?ym.slice(0,4):ym;
      prev.disabled=annual?ym.slice(0,4)==='0001':ym===min;
      next.disabled=annual?ym.slice(0,4)===now.slice(0,4):ym===now;
      results();
    }
    function step(id,delta,title){
      const b=button('round',()=>{
        const d=new Date(view.ym+'-01T12:00:00Z');
        d.setUTCMonth(d.getUTCMonth()+delta*(annual?12:1));
        const ym=d.toISOString().slice(0,7);
        if(annual && ![...field.options].some(o=>o.value===ym.slice(0,4)) && ym<view.ym)field.add(new Option(ym.slice(0,4),ym.slice(0,4)));
        go(ym>now?now:ym);
      },icon('right'));
      b.id=id;
      b.setAttribute('aria-label',title);
      return b;
    }
    const prev=step('analysisPrev',-1,annual?L('Anno precedente'):L('Mese precedente'));
    const next=step('analysisNext',1,annual?L('Anno successivo'):L('Mese successivo'));
    if(annual){
      field.id='analysisYear';
      const first=accounts.reduce((v,a)=>(a.transactions || []).reduce((y,t)=>Math.min(y,Number(t.date?.slice(0,4)) || end),v),end-5);
      for(let y=end;y>=Math.max(1,Math.min(first,year));y--)field.add(new Option(String(y),String(y).padStart(4,'0')));
      field.onchange=()=>go(field.value+'-01');
    }else{
      field.id='analysisMonth';
      field.type='month';
      field.min=min;
      field.max=now;
      field.onchange=()=>go(field.value || view.ym);
    }
    field.setAttribute('aria-label',annual?L('Anno da analizzare'):L('Mese da analizzare'));
    bar.append(prev,field,next);
    const body=el('div');
    body.id='analysisData';
    panel.append(bar);
    if(!privateMode){
      const fields=draft || filters();
      if(draft)fields.syncPeriod();
      panel.append(fields);
    }
    panel.append(body);
    go(view.ym);
  }
  function metric(id,title,value){
    const cell=el('span'), n=el('strong');
    n.id=id;
    if(privateMode)n.textContent='••••••';
    else money(n,{cents:value,currency:'EUR'});
    cell.append(el('span','',title),n);
    return cell;
  }
  function summaryBox(data,label,prefix){
    const box=el('span','analysisSummary'), totals=el('span','analysisTotals');
    const value=k=>data?.available?data[k]:null;
    totals.append(metric(prefix+'Income',L('Entrate'),value('income')),metric(prefix+'Expenses',L('Uscite'),value('expenses')));
    box.append(metric(prefix+'Savings',(value('savings')<0?L('Disavanzo'):L('Risparmio'))+(label?' · '+label:''),value('savings')),totals);
    return box;
  }
  function chart(data,period,detail){
    const box=el('span','trendChart');
    if(privateMode){box.append(icon('hidden'));return box;}
    if(!data.available || !data.income && !data.expenses){
      box.append(el('span','',data.available?L('Nessun movimento'):L('Nessun dato nel periodo')));
      return box;
    }
    const bars=el('span','analysisBars'), readout=el('div','trendReadout'), annual=period==='year';
    const peak=Math.max(1,...data.points.map(p=>Math.max(p.income,p.expenses)));
    const euro=v=>number.format(v/100)+' €';
    bars.style.gridTemplateColumns='repeat('+data.points.length+',minmax('+(detail?'44px':'0')+',1fr))';
    const select=(i,title,p)=>{
      [...bars.children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
      const row=el('div','analysisTotals');
      row.append(metric('analysisFlowIn',L('Entrate'),p.income),metric('analysisFlowOut',L('Uscite'),p.expenses));
      const head=el('div','spread');
      head.append(el('b','',title),el('strong','',(p.savings<0?L('Disavanzo '):L('Risparmio '))+euro(p.savings)));
      readout.replaceChildren(head,row);
    };
    let initial;
    data.points.forEach((p,i)=>{
      const range=annual?'':dayList(p.days);
      const title=annual?capital(name(p.ym)):(p.days.length===1?L('Giorno '):L('Giorni '))+range;
      const group=el('span','analysisSticks'), text=annual?title.slice(0,detail || data.points.length<=7?3:1):range;
      const col=detail?button('analysisColumn',()=>select(i,title,p)):el('span','analysisColumn');
      const caption=el('span','',text);
      caption.className='analysisTick';
      col.append(group,caption);
      bars.append(col);
      if(!p.available){group.textContent='–';if(detail)col.disabled=true;}
      else{
        for(const amount of [p.income,p.expenses]){
          const stick=el('span');
          stick.style.height=amount?Math.max(2,amount/peak*100)+'%':'0';
          group.append(stick);
        }
        if(!initial || p.income || p.expenses)initial=col;
      }
      col.setAttribute('aria-label',title+(p.available?L(', entrate ')+euro(p.income)+L(', uscite ')+euro(p.expenses)+
        L(', differenza ')+euro(p.savings):L(', nessun dato')));
    });
    box.append(bars);
    if(detail){
      readout.setAttribute('aria-live','polite');
      box.append(readout);
      initial?.click();
      if(initial)requestAnimationFrame(()=>{
        if(initial.isConnected && initial.getAttribute('aria-pressed')==='true' && bars.scrollWidth>bars.clientWidth)
          bars.scrollLeft=initial.offsetLeft-bars.clientWidth/2+initial.offsetWidth/2;
      });
    }
    return box;
  }
  function breakdown(id,title,list,total){
    const section=el('section');
    section.id=id;
    section.append(el('h3','',title));
    const percent=new Intl.NumberFormat(appLocale,{style:'percent',maximumFractionDigits:1});
    for(const c of list){
      const row=el('div','analysisCategory'), desc=el('div'), amount=el('strong');
      const track=el('div','analysisTrack'), fill=el('div'), share=c.cents/total;
      track.setAttribute('aria-hidden','true');
      fill.style.width=share*100+'%';
      fill.style.backgroundColor=c.color;
      track.append(fill);
      desc.append(el('span','',c.name),track);
      money(amount,{cents:c.cents,currency:'EUR'});
      row.append(categoryIcon(c),desc,amount,el('small','',share<.001?L('<0,1%'):percent.format(share)));
      section.append(row);
    }
    return section;
  }
  function results(){
    const body=$('analysisData'), flows=el('div');
    flows.id='analysisFlows';
    try{
      if(!privateMode && missing(view.filters)){
        $('analysisFilters').open=true;
        $('analysisError').textContent=L('Verifica i conti e le categorie non più disponibili.');
        body.replaceChildren();
        return;
      }
      const data=privateMode?null:Stats.report(accounts,walletData,view.ym,view.period,view.filters);
      flows.append(chart(data,view.period,true));
      body.replaceChildren(summaryBox(data,'','analysis'),flows);
      if(!data)return;
      if(data.income)body.append(breakdown('analysisIncoming',L('Entrate per categoria'),data.incoming,data.income));
      if(data.expenses)body.append(breakdown('analysisCategories',L('Uscite per categoria'),data.categories,data.expenses));
      if(data.partial || !$('walletIssue').hidden || !$('bankIssue').hidden)
        body.append(el('p','note',L('Alcune fonti non sono aggiornate.')));
    }catch{body.replaceChildren(el('p','note',L('Controlla gli importi dei movimenti.')));}
  }
  function filters(){
    const box=el('details'), heading=el('summary'), form=el('form','entryForm');
    box.id='analysisFilters';
    box.open=filtersOpen;
    form.autocomplete='off';
    form.noValidate=true;
    const applied=view.filters || {}, saved=walletData?.analysis || [];
    const catList=Categories.listFor(walletData || {},true).filter(c=>c.id!=='transfer');
    function field(id,text,tag='select',wide=false){
      const label=el('label',wide?'analysisWide':'',text), node=el(tag);
      node.id='analysis'+id;
      label.append(node);
      form.append(label);
      return node;
    }
    function options(node,first,items,value){
      node.replaceChildren(new Option(first,''));
      for(const [id,title] of items)node.append(new Option(title,id));
      if(value){
        node.value=value;
        if(!node.value)node.add(new Option(L('Non disponibile'),value,true,true));
      }
      return node;
    }
    const error=el('p','analysisWide');
    error.id='analysisError';
    error.setAttribute('role','alert');
    function invalid(node,message){
      error.textContent=message;
      node.focus();
    }
    function apply(f,open=false){
      view.filters=f;
      filtersOpen=open;
      box.replaceWith(filters());
      results();
      document.querySelector('#analysisFilters summary').focus({preventScroll:true});
      if(!open)document.querySelector('.sheet').scrollTop=0;
    }
    const selected=saved.find(item=>item.name===view.saved);
    if(saved.length){
      const presets=options(field('Saved',L('Filtri salvati'),'select',true),L('Nuovo filtro'),
        saved.map(item=>[item.name,item.name+(item.period==='year'?L(' · Anno'):L(' · Mese'))]),selected?.name);
      presets.onchange=()=>{
        if(pendingWallet)return;
        const item=saved.find(x=>x.name===presets.value);
        if(item && view!==views.custom && item.period!==view.period){
          const next=views[item.period];
          next.ym=view.ym;
          next.saved=item.name;
          next.filters=item.filters;
          open(next);
          return;
        }
        view.saved=item?.name;
        view.filters=item?.filters;
        if(item && view===views.custom)view.period=item.period;
        filtersOpen=!item;
        render();
        document.querySelector('.sheet').scrollTop=0;
      };
    }
    const scope=el('details','analysisWide'), title=el('summary');
    scope.id='analysisAccounts';
    form.append(scope);
    const all=el('input'), group=new Map();
    let ids, selection=applied.accounts;
    function accountRow(input,text,a){
      const label=el('label','analysisAccount'), description=el('span');
      input.type='checkbox';
      description.append(el('b','',text));
      if(a)description.append(el('small','',a.archived?L('Archiviato'):a.id==='invest'?L('Titoli'):
        a.manual?L('Portafoglio manuale'):(a.id==='tasca' || a.kind==='card')?L('Carta'):L('Conto bancario')));
      label.append(a?badge(a.id):icon('wallet'),description,input);
      scope.append(label);
    }
    all.id='analysisAll';
    const checked=()=>ids.filter(id=>group.get(id).checked);
    const missingAccount=()=>selection?.some(id=>!group.has(id));
    function describe(){
      const list=checked(), stack=el('span','analysisBadges'), caption=el('span','analysisAccountCaption');
      const unavailable=missingAccount();
      all.checked=!!list.length && list.length===ids.length && !unavailable;
      all.indeterminate=!all.checked && !!list.length;
      for(const id of list.slice(0,3))stack.append(badge(id));
      if(!list.length)stack.append(icon('wallet'));
      const label=unavailable?L('Conto non disponibile'):all.checked?L('Tutti i conti'):
        !list.length?L('Seleziona i conti'):list.length===1?labels[list[0]]:list.length+L(' conti su ')+ids.length;
      caption.append(el('b','',label));
      if(list.length>1 && !all.checked)caption.append(el('small','',list.map(id=>labels[id]).join(', ')));
      title.replaceChildren(stack,caption,icon('down',18));
    }
    all.onchange=()=>{
      selection=all.checked?undefined:[];
      for(const c of group.values())c.checked=all.checked;
      describe();
    };
    // "Tutti" segue i nuovi conti. La scelta esplicita resta anche se un conto manca temporaneamente.
    scope.syncAccounts=()=>{
      const order=Preferences.get(walletData).order;
      const listed=[...accounts].sort((a,b)=>(a.manual?order.length:order.indexOf(a.id))-(b.manual?order.length:order.indexOf(b.id)));
      if(ids?.length===listed.length && listed.every((a,i)=>a.id===ids[i]))return;
      ids=listed.map(a=>a.id);
      error.textContent='';
      group.clear();
      scope.replaceChildren(title);
      accountRow(all,L('Tutti i conti'));
      for(const a of listed){
        const c=el('input');
        c.value=a.id;
        c.checked=!selection || selection.includes(a.id);
        c.onchange=()=>{selection=checked();describe();};
        group.set(a.id,c);
        accountRow(c,labels[a.id] || a.id,a);
      }
      describe();
    };
    scope.syncAccounts();

    // I numeri restano riferiti al calendario, indipendentemente da anno e lingua del dispositivo.
    function grid(kind,count,values){
      const months=kind==='month', grid=el('div','analysisWide analysisGrid');
      grid.id=months?'analysisMonthGrid':'analysisDays';
      grid.setAttribute('role','group');
      grid.setAttribute('aria-label',months?L('Mesi da includere'):L('Giorni del mese'));
      for(let n=1;n<=count;n++){
        const name=months?monthNames[n-1]:L('Giorno ')+n;
        const b=button('',()=>{
          b.setAttribute('aria-pressed',String(b.getAttribute('aria-pressed')!=='true'));
          error.textContent='';
        },months?name.slice(0,3):String(n));
        b.type='button';
        b.dataset[kind]=n;
        b.setAttribute('aria-label',L(name));
        b.setAttribute('aria-pressed',String(!!values?.includes(n)));
        grid.append(b);
      }
      grid.values=()=>[...grid.querySelectorAll('[aria-pressed=true]')].map(b=>Number(b.dataset[kind]));
      return grid;
    }
    const months=el('div','analysisWide'), mode=el('div','segments');
    months.id='analysisMonths';
    mode.setAttribute('role','group');
    mode.setAttribute('aria-label',L('Mesi da analizzare'));
    const monthGrid=grid('month',12,applied.months);
    const entire=button('',()=>pickMonths(false),L('Anno intero'));
    const subset=button('',()=>pickMonths(true),L('Scegli mesi'));
    entire.id='analysisAllMonths';
    subset.id='analysisPickMonths';
    entire.type=subset.type='button';
    mode.append(entire,subset);
    months.append(mode,monthGrid);
    form.append(months);
    function pickMonths(pick){
      entire.setAttribute('aria-pressed',String(!pick));
      subset.setAttribute('aria-pressed',String(pick));
      monthGrid.hidden=!pick;
      error.textContent='';
    }
    pickMonths(!!applied.months);

    const dayMode=options(field('DayMode',L('Giorni del mese'),'select',true),L('Tutti i giorni'),
      [['days',L('Solo i giorni scelti')],['excludeDays',L('Tutti tranne i giorni scelti')],['range',L('Intervallo di giorni')]],
      applied.days?'days':applied.excludeDays?'excludeDays':applied.from || applied.to?'range':'');
    const dayGrid=grid('day',31,applied.days || applied.excludeDays);
    const daySummary=el('p','analysisWide');
    daySummary.id='analysisDaySummary';
    daySummary.setAttribute('aria-live','polite');
    form.append(dayGrid,daySummary);
    const days=Array.from({length:31},(_,i)=>[i+1,i+1]);
    const from=options(field('From',L('Dal giorno')),L('Inizio mese'),days,applied.from);
    const to=options(field('To',L('Al giorno')),L('Fine mese'),days,applied.to);
    dayGrid.onclick=dayMode.onchange=()=>{
      dayGrid.hidden=daySummary.hidden=!['days','excludeDays'].includes(dayMode.value);
      from.parentElement.hidden=to.parentElement.hidden=dayMode.value!=='range';
      const omit=dayMode.value==='excludeDays', list=dayGrid.values();
      dayGrid.classList.toggle('excludeDays',omit);
      dayGrid.setAttribute('aria-label',omit?L('Giorni da escludere'):L('Giorni da includere'));
      daySummary.textContent=list.length?(omit?L('Esclusi · '):L('Inclusi · '))+dayList(list):
        omit?L('Scegli i giorni da escludere.'):L('Scegli i giorni da includere.');
      error.textContent='';
    };
    dayMode.onchange();
    const query=field('Query',L('Descrizione o categoria'),'input',true);
    query.type='search';
    query.maxLength=100;
    query.spellcheck=false;
    query.value=applied.query || '';
    const direction=options(field('Direction',L('Movimenti')),L('Tutti'),[['in',L('Entrate')],['out',L('Uscite')]],applied.direction);
    const transfers=options(field('Transfers',L('Giroconti')),L('Escludi'),[['include',L('Includi')],['only',L('Solo giroconti')]],applied.transfers);
    const names=list=>list.map(c=>[c.id,c.name+(c.archived?L(' · archiviata'):'')]);
    const category=options(field('Category',L('Categoria')),L('Tutte'),names(catList),applied.category);
    const sub=field('Sub',L('Sottocategoria'));
    function updateOptions(value){
      const list=catList.find(c=>c.id===category.value)?.options || [];
      options(sub,L('Tutte'),names(list),value);
      sub.disabled=!list.length && !value;
      category.disabled=transfers.value==='only';
    }
    category.onchange=()=>updateOptions();
    transfers.onchange=()=>{
      if(transfers.value==='only'){category.value='';updateOptions();}
      else category.disabled=false;
    };
    updateOptions(applied.sub);
    const min=field('Min',L('Minimo (€)'),'input'), max=field('Max',L('Massimo (€)'),'input');
    for(const [input,n] of [[min,applied.min],[max,applied.max]]){
      input.inputMode='decimal';
      input.maxLength=24;
      input.placeholder=L('Nessun limite');
      if(n!=null)input.value=number.format(n/100);
    }
    const submit=el('button','action',L('Applica'));
    submit.id='analysisApply';
    submit.type='submit';
    const reset=button('action secondaryAction',()=>{
      if(pendingWallet)return;
      delete view.saved;
      apply({});
    },L('Azzera filtri'));
    reset.type='button';
    reset.id='analysisReset';
    form.append(error,reset,submit);
    function read(){
      if(privateMode || pendingWallet)return;
      const f={};
      if(selection){
        if(!selection.length || missingAccount()){
          scope.open=true;
          return invalid(all,L('Seleziona i conti da includere.'));
        }
        f.accounts=selection;
      }
      for(const [k,n] of Object.entries({direction,transfers,category,sub})){
        if(n.value && !n.disabled)f[k]=n.value;
      }
      if(missing(f))return invalid(category,L('Seleziona una categoria disponibile.'));
      if(query.value.trim())f.query=query.value.trim();
      for(const [key,node] of Object.entries({min,max})){
        if(!node.value.trim())continue;
        const n=inputCents(node.value);
        if(n===null || n<0)return invalid(node,L('Usa un importo positivo o zero.'));
        f[key]=n;
      }
      if(f.min>f.max)return invalid(max,L('Il massimo deve essere almeno pari al minimo.'));
      if(view.period==='year' && !monthGrid.hidden){
        f.months=monthGrid.values();
        if(!f.months.length)return invalid(monthGrid.firstElementChild,L('Scegli almeno un mese.'));
        if(f.months.length===12)delete f.months;
      }
      if(dayMode.value==='range'){
        if(from.value)f.from=Number(from.value);
        if(to.value)f.to=Number(to.value);
        if(f.from>f.to)return invalid(to,L('Controlla l’ordine dei giorni.'));
      }else if(!dayGrid.hidden){
        const list=dayGrid.values();
        if(!list.length)return invalid(dayGrid.firstElementChild,L('Scegli almeno un giorno.'));
        if(list.length===31 && dayMode.value==='excludeDays')
          return invalid(dayGrid.firstElementChild,L('Mantieni almeno un giorno.'));
        if(list.length<31)f[dayMode.value]=list;
      }
      return f;
    }
    form.onsubmit=e=>{
      e.preventDefault();
      const f=read();
      if(f)apply(f);
    };
    if(walletData && walletPort && $('walletIssue').hidden){
      const label=field('Name',L('Nome del filtro'),'input',true);
      label.value=selected?.name || '';
      label.maxLength=48;
      label.placeholder=L('Es. Spese di casa');
      function save(remove){
        const f=remove?{}:read();
        if(!f || pendingWallet || privateMode)return;
        if(f.accounts?.some(id=>accounts.some(a=>a.id===id && a.demo)))
          return invalid(label,L('I conti di prova non si possono salvare nei filtri personali.'));
        const items=saved.filter(x=>x!==selected);
        const title=label.value.trim();
        if(!remove){
          if(!title)return invalid(label,L('Dai un nome al filtro.'));
          items.push({name:title,period:view.period,filters:f});
        }
        try{Stats.validate(items);}catch{return invalid(label,L('Nome già usato o limite di 64 filtri raggiunto.'));}
        panel.saved=ok=>{
          if(privateMode)return;
          if(!ok){error.textContent=L('Filtro non salvato. Riprova.');return;}
          for(const v of Object.values(views))if(selected && v.saved===selected.name)delete v.saved;
          view.saved=remove?undefined:title;
          apply(f,remove);
        };
        persist({...walletData,analysis:items},remove?L('Filtro eliminato'):L('Filtro salvato'));
      }
      const store=button('action secondaryAction',()=>save(false),selected?L('Aggiorna filtro'):L('Salva filtro'));
      store.type='button';
      store.id='analysisSave';
      if(selected){
        const del=button('action danger',()=>{
          if(del.dataset.confirm)save(true);
          else{del.dataset.confirm='1';del.textContent=L('Conferma');}
        },L('Elimina'));
        del.id='analysisDelete';
        del.type='button';
        form.append(del);
      }else store.classList.add('analysisWide');
      form.append(store);
    }
    box.syncPeriod=()=>{
      const annual=view.period==='year';
      months.hidden=!annual;
      dayMode.parentElement.firstChild.textContent=annual?L('Giorni di ogni mese selezionato'):L('Giorni del mese');
      from.options[0].textContent=annual?L('Primo giorno'):L('Inizio mese');
      to.options[0].textContent=annual?L('Ultimo giorno'):L('Fine mese');
      const count=Object.keys(applied).filter(k=>k!=='months' || !months.hidden).length;
      const detail=[];
      if(!months.hidden && applied.months)detail.push([...applied.months].sort((a,b)=>a-b).map(m=>monthNames[m-1].slice(0,3)).join(', '));
      if(applied.days)detail.push(L('Solo ')+dayList(applied.days));
      if(applied.excludeDays)detail.push(L('Esclusi ')+dayList(applied.excludeDays));
      heading.textContent=(selected?.name || L('Filtri'))+(count?' · '+count+' '+(count===1?L('attivo'):L('attivi')):'');
      if(detail.length)heading.append(el('small','',detail.join(' · ')));
    };
    box.syncPeriod();
    box.append(heading,form);
    return box;
  }
  open();
}
function updateAnalysis(){
  $('analysisPanel')?.redraw();
}
