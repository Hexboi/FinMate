// Sagome locali su griglia 24. Nessun tracciato proviene dai dati del portafoglio.
const walletArt={
  wallet:'M20 8H5a2 2 0 0 1-.4-4L17 2v6M3 6v12a3 3 0 0 0 3 3h14V8m0 4h-4a2.5 2.5 0 0 0 0 5h4',
  cash:'M2 5h20v14H2zM2 9a4 4 0 0 0 4-4m12 0a4 4 0 0 0 4 4M2 15a4 4 0 0 1 4 4m12 0a4 4 0 0 1 4-4M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bank:'M2 9 12 3l10 6H2Zm3 3v5m4.7-5v5m4.6-5v5m4.7-5v5M3 20.5h18',
  card:'M5 5h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3ZM2 10h20M6 15h4',
  savings:'M5 9c2-3 6.4-4.1 10-2.7L19 4v4l2 3h1v5h-2l-2 2v3h-3l-1-2H9l-1 2H5v-4a7 7 0 0 1 0-8Zm0 1C2 10 1.8 7 3 6m6 3.5h3m5 2h.1',
  invest:'M3 3v17h18M6 15l4-5 4 3 7-9h-5m5 0v5',
  travel:'m3 8 2-1.6 6 2 5.3-5.3a3 3 0 0 1 4.2 4.2L15.3 13l1.5 6-2 2-3.4-5.7L7 19l-.2 2.5-2.4-2.4-2.2-2.3 2.8-.2 3.5-4.3Z',
  work:'M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 11l9 3 9-3m-9 2v3',
  home:'M2.5 11 12 3l9.5 8M5 9v12h5v-7h4v7h5V9',
  gift:'M3 8h18v5H3zM5 13v8h14v-8m-7 8V8m0 0C3 9 4 2 7.5 3 10 3 12 8 12 8Zm0 0c9 1 8-6 4.5-5C14 3 12 8 12 8Z',
  // Ogni livello è una superficie piena. Le parti bianche restano leggibili anche con un colore personale.
  satispay:[['M19.6 5.1C18 3.2 15.5 2 12.2 2 7.9 2 4.8 4.3 4.8 7.9c0 3.5 2.5 5 6.6 6 2.9.7 3.9 1.2 3.9 2.4s-1.3 2-3.4 2c-2.3 0-4.1-1-5.8-2.7l-2.6 2.9C5.5 20.8 8.3 22 11.9 22c4.6 0 7.8-2.3 7.8-6 0-3.6-2.5-5.1-6.8-6.1-2.8-.7-3.8-1.2-3.8-2.4 0-1.1 1-1.8 3-1.8 1.9 0 3.6.8 5 2.2Z']],
  paypal:[
    ['M5.2 2.7a1 1 0 0 1 1-.9h8.1c4.3 0 6 2.4 5.1 6.6-1.1 4.6-3.9 6.5-8.6 6.5H8.9L8 19.7H3Z'],
    ['M9 8h8.3c3.4 0 4.5 2.3 3.6 5.3-1 3.4-3.1 5-7.4 5H13l-.7 3.9H7Z','#8BD5FF'],
    ['M9 8h10.5c-1 4.6-3.9 6.9-8.7 6.9H8Z','#0646A5']
  ],
  tr:[
    ['M2.6 4h6v4h3V6l3.5 6H12l-2.2-3.5V20H6.1V8H2.6Z'],
    ['M10 4h6.3a5.4 5.4 0 0 1 1.5 10.6l4 5.4h-4.6l-5.5-8.1h4.5a2.1 2.1 0 0 0 0-4.2H12Z']
  ],
  bcc:[
    ['M3 2h14l4 4v8l-9 8-9-8Z'],
    ['M6 4.5h6v14L6 13Zm6 0h4.4L19 7v1.3h-7Zm0 6h7V13l-7 5.5Z','#008550']
  ],
  tasca:[
    ['M2 4h20v16H2ZM4 8v3h16V8Z'],
    ['M9 14a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0Z','#1C57A7'],
    ['M10 17v-6a3 3 0 0 1 3-3h4.2l2 2v4.1l-4.6 4.3Z','#169B5D']
  ],
  revolut:[['M5 3h9.2c7.6 0 8.6 9.5 2.4 11.6l5 6.4h-5.2l-6.1-9h3.8c3.8 0 3.8-5.3 0-5.3H5ZM5 8.6h4.2V21H5Z']],
  mastercard:[
    ['M15.5 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z','#EB001B'],
    ['M22.5 12a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z','#F79E1B'],
    ['M12 5.94a7 7 0 0 1 0 12.12 7 7 0 0 1 0-12.12Z','#FF5F00']
  ],
  visa:[['M.3 8.6h3.3c.4 0 .6.2.7.7l.7 3.9 1.8-4.6h1.9l-3 6.8H3.9L2.5 10Q2.2 9.3.3 8.9Zm9.1 0h1.8l-1.4 6.8H8Zm7.3.2-.3 1.5C14.3 9.4 13 10.6 14.6 11.3c3.4 1.6 1.1 5.5-3.6 3.9l.3-1.6c2.6 1.2 4-.1 2.1-1-3.4-1.7-.7-5.3 3.3-3.8Zm-.5 6.6 2.7-6.2q.3-.6.9-.6h1.6l1.5 6.8H21l-.2-1h-2.3l-.4 1Zm2.9-2.5h1.4l-.5-2.5Z']]
};

function walletBadge(kind,appearance) {
  if (!appearance && !Manual.isWallet(kind) && !Manual.isBank(kind)) return null;
  const {icon:mark,color}=appearance || Manual.style(walletData,kind);
  const chip=el('span','badge walletBadge '+kind), svg=svgNode('svg');
  chip.dataset.icon=mark;
  chip.dataset.color=color;
  chip.setAttribute('aria-hidden','true');
  chip.style.setProperty('--wallet-color',Manual.colors[color][1]);
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('focusable','false');
  const shape=walletArt[mark];
  const solid=Array.isArray(shape);
  if (solid) svg.classList.add('walletBrand');
  for(const [d,fill] of solid?shape:[[shape]]) {
    const path=svgNode('path');
    path.setAttribute('d',d);
    if (solid) {
      path.setAttribute('fill',fill || '#fff');
      path.setAttribute('fill-rule','evenodd');
    }
    svg.append(path);
  }
  chip.append(svg);
  return chip;
}

function walletAppearance(data,id) {
  return appearancePicker('wallet',Manual.style(data,id),Manual.style(null,id),Manual.icons,Manual.colors,
    style=>walletBadge('wallet',style));
}

// Le etichette delle singole scelte e dell'anteprima restano disponibili a TalkBack.
function appearancePicker(prefix,draft,base,marks,palette,render) {
  const panel=el('div','walletAppearance'), preview=el('div'), head=el('div','spread');
  let pickedColor=draft.color!==marks[draft.icon][1];
  preview.id=prefix+'Preview';
  preview.setAttribute('role','img');
  const reset=button('walletLink',()=>{
    Object.assign(draft,base);
    pickedColor=false;
    paint();
  },L('Ripristina aspetto'));
  reset.type='button';
  reset.id=prefix+'StyleReset';
  head.append(preview,reset);
  panel.append(head);
  function group(key,label,choices) {
    const grid=el('div','walletPicker');
    grid.id=prefix+(key==='icon'?'Icons':'Colors');
    grid.setAttribute('role','group');
    grid.setAttribute('aria-label',label);
    for(const [value,[name,paintValue]] of Object.entries(choices)) {
      const b=button('walletPick',()=>{
        draft[key]=value;
        if(key==='color') pickedColor=true;
        else if(!pickedColor && paintValue) draft.color=paintValue;
        paint();
      });
      b.type='button';
      b.dataset[key]=value;
      b.setAttribute('aria-label',L(name));
      if(key==='color') {
        const swatch=el('span','walletSwatch');
        swatch.style.backgroundColor=paintValue;
        swatch.append(icon('check',19));
        b.append(swatch);
      }
      grid.append(b);
    }
    panel.append(el('div','walletLegend',label),grid);
    return grid;
  }
  const icons=group('icon',L('Icona'),marks), colors=group('color',L('Colore'),palette);
  function paint() {
    preview.replaceChildren(render(draft));
    preview.setAttribute('aria-label',L(marks[draft.icon][0])+', '+L(palette[draft.color][0]));
    for(const b of icons.children) {
      const active=b.dataset.icon===draft.icon;
      b.setAttribute('aria-pressed',String(active));
      const color=active?draft.color:marks[b.dataset.icon][1] || draft.color;
      if(b.firstChild?.dataset.color!==color) b.replaceChildren(render({icon:b.dataset.icon,color}));
    }
    for(const b of colors.children) b.setAttribute('aria-pressed',String(b.dataset.color===draft.color));
  }
  paint();
  return {panel,draft};
}

// Solo il foglio può scorrere. La testata fissa non deve coprire il pulsante attivo.
function sortViewport(sheet) {
  const view=sheet.getBoundingClientRect();
  return {top:Math.max(view.top,$('sheetHead').getBoundingClientRect().bottom),bottom:view.bottom};
}
function showSortControl(sheet,line,control) {
  const {top,bottom}=sortViewport(sheet);
  const bounds=line.getBoundingClientRect();
  const target=bounds.height<=bottom-top?bounds:control.getBoundingClientRect();
  if(target.top<top)sheet.scrollTop-=top-target.top;
  else if(target.bottom>bottom)sheet.scrollTop+=target.bottom-bottom;
}

// Muoviamo i blocchi interi ma confrontiamo le maniglie. Una testata può
// precedere molte sottovoci e il centro del blocco può essere fuori schermo.
function sortDrag({panel,group,box,from,count,valid,rows},grip,move) {
  grip.oncontextmenu=e=>e.preventDefault();
  grip.onpointerdown=e=>{
    if(e.button!==0 || e.isPrimary===false || panel.cancelDrag || !valid()) return;
    const sheet=group.closest('.sheet'), list=Array.from(rows?rows():group.children);
    const source=list[from];
    if(!sheet || list.length!==count || !source?.contains(grip))return;
    const start=e.clientY, pointer=e.pointerId, origin=group.getBoundingClientRect().top;
    const slots=list.map(row=>{
      const rect=row.getBoundingClientRect(), handle=row.querySelector('.walletGrip').getBoundingClientRect();
      return {y:rect.top-origin,h:rect.height,end:rect.bottom-origin,
        center:handle.top-origin+handle.height/2,margin:handle.height*.28};
    });
    const slot=slots[from], end=slots[slots.length-1];
    const above=from?slot.y-slots[from-1].end:0, below=from+1<count?slots[from+1].y-slot.end:0;
    const tail=box===source?0:Math.max(0,slot.end+origin-box.getBoundingClientRect().bottom);
    let y=start,frame=0,active=false,to=from;
    const ok=()=>group.isConnected && source.isConnected && !sheet.closest('[hidden]') && valid();
    const render=()=>{
      frame=0;
      if(!ok()){cancel();return;}
      const travel=y-start+origin-group.getBoundingClientRect().top, center=slot.center+travel;
      const dy=Math.max(slots[0].y-slot.y,Math.min(end.end-slot.end,travel));
      to=from;
      while(to+1<count && center>=slots[to+1].center-slots[to+1].margin)to++;
      while(to>0 && center<=slots[to-1].center+slots[to-1].margin)to--;
      list.forEach((row,i)=>{
        const offset=i===from?dy:i>from && i<=to?-slot.h-below:i<from && i>=to?slot.h+above:0;
        row.style.transform='translateY('+offset+'px)';
      });
      // Al limite inferiore il blocco si ferma, ma la maniglia continua a seguire il dito.
      if(tail){
        const extra=Math.max(0,Math.min(tail,travel-dy));
        box.classList.toggle('sortFloating',extra>0);
        box.style.transform='translateY('+extra+'px)';
      }
      grip.dataset.position=(to+1)+'/'+count;
    };
    // Scorre soltanto il foglio e si ferma ai limiti del gruppo trascinato.
    const tick=()=>{
      render();
      if(!active)return;
      const view=sortViewport(sheet), top=view.top, bounds=group.getBoundingClientRect();
      const edge=Math.min(64,(view.bottom-top)/4);
      if(edge<=0)return;
      const speed=d=>Math.ceil(14*Math.min(1,d/edge));
      const delta=y<top+edge && bounds.top<top?-Math.min(top-bounds.top,speed(top+edge-y)):
        y>view.bottom-edge && bounds.bottom>view.bottom?Math.min(bounds.bottom-view.bottom,speed(y-view.bottom+edge)):0;
      if(delta){
        const before=sheet.scrollTop;
        sheet.scrollTop+=delta;
        if(before!==sheet.scrollTop)frame=requestAnimationFrame(tick);
      }
    };
    function track(event){
      if(event.pointerId!==pointer)return;
      y=event.clientY;
      if(!active){
        if(Math.abs(y-start)<6)return;
        active=true;
        group.classList.add('walletSorting');
        source.classList.add('walletLifted');
      }
      if(!frame)frame=requestAnimationFrame(tick);
    }
    function cancel(){finish();}
    function escape(event){
      if(event.key!=='Escape')return;
      event.stopPropagation();
      event.preventDefault();
      cancel();
    }
    function finish(event){
      if(event && event.pointerId!==pointer)return;
      delete panel.cancelDrag;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove',track,true);
      window.removeEventListener('pointerup',finish,true);
      window.removeEventListener('pointercancel',finish,true);
      grip.removeEventListener('lostpointercapture',finish);
      window.removeEventListener('blur',cancel);
      window.removeEventListener('keydown',escape,true);
      document.removeEventListener('visibilitychange',cancel);
      if(grip.hasPointerCapture?.(pointer))grip.releasePointerCapture(pointer);
      if(!active)return;
      const drop=event?.type==='pointerup' && ok();
      if(drop){y=event.clientY;render();}
      active=false;
      group.classList.remove('walletSorting');
      source.classList.remove('walletLifted');
      for(const row of list)row.style.removeProperty('transform');
      if(tail){
        box.classList.remove('sortFloating');
        box.style.removeProperty('transform');
      }
      delete grip.dataset.position;
      // Alcune WebView inviano un click dopo pointerup, anche a un’altra riga.
      function clear(){
        window.removeEventListener('click',swallow,true);
        window.removeEventListener('pointerdown',clear,true);
      }
      function swallow(click){
        if(click.detail===0)return;
        click.preventDefault();
        click.stopImmediatePropagation();
        clear();
      }
      window.addEventListener('click',swallow,true);
      window.addEventListener('pointerdown',clear,true);
      setTimeout(clear,450);
      if(drop && to!==from)move(to);
    }
    panel.cancelDrag=cancel;
    // Anche se il browser non offre la cattura, il gesto continua sul resto del foglio.
    try{grip.setPointerCapture?.(pointer);}catch{}
    window.addEventListener('pointermove',track,true);
    window.addEventListener('pointerup',finish,true);
    window.addEventListener('pointercancel',finish,true);
    grip.addEventListener('lostpointercapture',finish);
    window.addEventListener('blur',cancel);
    window.addEventListener('keydown',escape,true);
    document.addEventListener('visibilitychange',cancel);
  };
}

function sortableHandle(options) {
  const {panel,box,from,count,valid,move,name,key,prefix='wallet',hintId='walletOrderHint'}=options;
  if(count<2)return;
  const menu=el('div','walletMoves');
  const current=()=>box.isConnected && !panel.cancelDrag && valid();
  function control(id,text,action,cls) {
    const b=button(cls,action,text);
    b.type='button';
    b.id=id;
    return b;
  }
  function place(to,focus){
    if(to>=0 && to<count && to!==from && current())move(to,focus);
  }
  menu.id=prefix+'Moves-'+key;
  menu.hidden=true;
  const grip=control(prefix+'Grip-'+key,'',()=>{
    if(!current())return;
    const expand=menu.hidden;
    for(const opened of panel.querySelectorAll('.walletGrip[aria-expanded=true]')){
      opened.setAttribute('aria-expanded','false');
      $(opened.getAttribute('aria-controls')).hidden=true;
    }
    menu.hidden=!expand;
    grip.setAttribute('aria-expanded',String(expand));
    if(expand)showSortControl(panel.closest('.sheet'),box,menu);
  },'walletGrip');
  grip.setAttribute('aria-label',L('Sposta ')+name+' · '+(from+1)+'/'+count);
  grip.setAttribute('aria-describedby',hintId);
  grip.setAttribute('aria-expanded','false');
  grip.setAttribute('aria-controls',menu.id);
  grip.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown Home End');
  const dots=svgNode('svg');
  dots.setAttribute('viewBox','0 0 24 24');
  dots.setAttribute('aria-hidden','true');
  for(const x of [9,15])for(const y of [5,12,19]){
    const dot=svgNode('circle');
    dot.setAttribute('cx',x);
    dot.setAttribute('cy',y);
    dot.setAttribute('r','1.8');
    dots.append(dot);
  }
  grip.append(dots);
  grip.onkeydown=e=>{
    const to={ArrowUp:from-1,ArrowDown:from+1,Home:0,End:count-1}[e.key];
    if(!Number.isInteger(to))return;
    e.preventDefault();
    place(to,'Grip');
  };
  for(const step of [-1,1]){
    const dir=step<0?'Up':'Down',to=from+step;
    const label=step<0?L(' in alto'):L(' in basso');
    const b=control(prefix+dir+'-'+key,L('Sposta')+label,()=>place(to,dir),'walletMove');
    b.disabled=to<0 || to>=count;
    b.prepend(icon('down',18));
    b.setAttribute('aria-label',L('Sposta ')+name+label);
    menu.append(b);
  }
  box.prepend(grip);
  box.append(menu);
  sortDrag(options,grip,place);
  return grip;
}
function restoreSortFocus(panel,data,prefix='wallet',rowSelector='.walletRow') {
  const restore=panel.orderRestore;
  delete panel.orderRestore;
  if(!restore || restore.next!==data)return;
  const {id,focus,top}=restore, grip=$(prefix+'Grip-'+id);
  const sheet=panel.closest('.sheet');
  if(grip && focus && focus!=='Grip'){
    grip.setAttribute('aria-expanded','true');
    $(prefix+'Moves-'+id).hidden=false;
  }
  sheet.scrollTop=top;
  if(!grip)return;
  let control=grip;
  if(focus){
    control=$(prefix+focus+'-'+id);
    if(control.disabled)control=$(prefix+(focus==='Up'?'Down':'Up')+'-'+id);
    control.focus({preventScroll:true});
  }
  showSortControl(sheet,focus?grip.closest(rowSelector):grip,control);
}

function showWallets(id) {
  const panel=el('section');
  panel.id='walletPanel';
  if (typeof id==='string') panel.target=id;
  openSheet(L('Gestione portafogli'),panel);
  updateWallets();
}

function updateWallets() {
  const panel=$('walletPanel');
  if (!panel) return;
  if (pendingWallet) {
    panel.hidden=privateMode && !panel.private;
    return;
  }
  panel.hidden=false;
  const data=walletData;
  if (!data || !walletPort || !$('walletIssue').hidden) {
    panel.source=null;
    panel.replaceChildren(el('p','note',L('Archivio locale non disponibile. Riapri FinMate prima di modificare i portafogli.')));
    return;
  }
  const manual=Manual.wallets(data,true), active=manual.filter(w=>!w.archived);
  const names=Manual.names(data), original=Manual.names(), prefs=Preferences.get(data);
  const banks=prefs.order.map(id=>({id,name:names[id],bank:true,demo:!!Mobile.demo?.()}));
  const hasTrade=banks.some(w=>w.id==='tr' && !w.demo);
  const bankList=JSON.stringify(banks);
  const account=id=>accounts.find(a=>a.id===id);
  function paint(row) {
    const id=row.dataset.id, a=account(id), info=row.querySelector('.walletState');
    money(row.querySelector('.walletValue'),a.balance);
    if (a.manual) {
      info.textContent=a.archived?L('Archiviato'):id==='invest'?(a.asOf?L('Valore stimato'):L('Valore da impostare')):
        id===prefs.wallet?L('Predefinito'):L('Manuale');
    } else {
      const read=window.bankReadButton?.(id);
      const old=row.querySelector('.walletRead');
      if (read) {
        read.type='button';
        read.classList.add('walletRead');
        if (old) old.replaceWith(read);
        else row.append(read);
      } else old?.remove();
      const reading=Mobile.reading?.(id), current=reading?.code || state(a);
      const status=current==='ok' && a.balance?L('Disponibile'):syncLabel(a,reading);
      info.textContent=(names[id]!==original[id]?original[id]+' · ':'')+status;
      info.dataset.tone=['error','limited','expired'].includes(current)?'warn':'';
    }
  }

  if (panel.source===data && panel.private===privateMode && panel.bankList===bankList) {
    // Alla ricezione di nuovi saldi non sostituire i campi che l’utente sta compilando.
    const rows=$('walletRows');
    if (rows) {
      rows.querySelectorAll('.walletRow').forEach(paint);
      if (hasTrade && !data.investments) $('walletInvest')?.replaceWith(tradePlanButton());
    }
    return;
  }
  panel.cancelDrag?.();
  panel.source=data;
  panel.bankList=bankList;
  panel.private=privateMode;
  const current=w=>data===walletData && !pendingWallet && walletPort && $('walletIssue').hidden &&
    privateMode===panel.private && (!w || names[w.id]===w.name);
  function page(...nodes) {
    panel.replaceChildren(...nodes);
    document.querySelector('.sheet').scrollTop=0;
  }
  function control(id,text,action,cls='action') {
    const b=button(cls,action,text);
    b.type='button';
    b.id=id;
    return b;
  }
  function sortable(box,w,index,group,container) {
    const id=w.id;
    function move(to,focus){
      if(to<0 || to>=group.length || to===index || !current(w) || !box.isConnected)return;
      const ids=group.map(item=>item.id);
      ids.splice(index,1);
      ids.splice(to,0,id);
      const error=$('entryError');
      error.textContent='';
      try{
        let next;
        if(w.bank){
          // Mantieni in posizione anche i riferimenti di un backup non ancora ricollegati.
          const visible=new Set(ids);
          let i=0;
          const order=(data.preferences?.order || []).map(k=>visible.has(k)?ids[i++]:k).concat(ids.slice(i));
          const preferences={...prefs,order};
          Preferences.validate(preferences,data);
          next={...data,preferences};
        }else next=Manual.reorder(data,ids);
        panel.orderRestore={next,id,focus,top:panel.closest('.sheet').scrollTop};
        persist(next,L('Ordine salvato')+' · '+(to+1)+'/'+ids.length);
      }catch{
        error.textContent=L('Salvataggio non riuscito. Riprova.');
      }
    }
    sortableHandle({panel,box,group:container,from:index,count:group.length,valid:()=>current(w),
      move,name:w.name,key:id,rows:()=>container.querySelectorAll('.walletRow')});
  }
  function row(w,index,group,container) {
    const movable=group.length>1 && !w.demo;
    const box=el('div',movable?'walletRow walletSortable':'walletRow'), title=el('span','walletLabel');
    box.dataset.id=w.id;
    title.append(el('b','',w.name),el('small','walletState'));
    const open=button('walletOpen',()=>showAccount(account(w.id)),badge(w.id),title,
      el('span','walletValue'),icon('right',16));
    open.dataset.account=w.id;
    if(w.id==='invest' && !w.archived)open.id='walletInvest';
    const pen=svgNode('svg'), path=svgNode('path');
    pen.setAttribute('viewBox','0 0 24 24');
    pen.setAttribute('aria-hidden','true');
    path.setAttribute('d','m14 6 4 4M4 20l5-1L20 8a2.8 2.8 0 0 0-4-4L5 15Z');
    pen.append(path);
    const editButton=button('walletEdit',()=>edit(w),pen);
    editButton.setAttribute('aria-label',L('Gestisci ')+w.name);
    box.append(open);
    if(!w.demo)box.append(editButton);
    if(movable)sortable(box,w,index,group,container);
    paint(box);
    return box;
  }
  function list(archived=panel.archived || false) {
    const rows=el('div'), banksList=el('div','walletGroup');
    const tabs=el('div','segments'), locals=el('div','walletGroup');
    rows.id='walletRows';
    banksList.id='accounts';
    locals.id='wallets';
    const add=control('walletNew',L('Nuovo portafoglio'),()=>edit(),'action walletShortcut');
    add.prepend(icon('plus',18));
    const error=el('div'), hint=el('p','walletHint',L('Trascina la maniglia per cambiare ordine o toccala per usare le frecce.'));
    error.id='entryError';
    error.setAttribute('role','alert');
    hint.id='walletOrderHint';
    rows.append(error,hint);
    banksList.append(...banks.map((w,i)=>row(w,i,banks,banksList)));
    const connect=control('walletConnect',L('Collega banca'),showSync,'walletShortcut');
    connect.prepend(icon('bank',18));
    rows.append(el('h3','',L('Conti bancari')),banksList,connect);
    const hidden=manual.length-active.length;
    for (const flag of [false,true]) {
      const title=flag?(hidden?L('Archiviati · ')+hidden:L('Archiviati')):L('Attivi');
      const b=control(flag?'walletArchived':'walletActive',title,()=>showGroup(flag),'');
      tabs.append(b);
    }
    function showGroup(flag) {
      panel.archived=flag;
      for (const tab of tabs.children) tab.setAttribute('aria-pressed',String((tab.id==='walletArchived')===flag));
      const group=manual.filter(w=>w.archived===flag);
      hint.hidden=group.length<2 && (banks.length<2 || banks[0].demo);
      locals.replaceChildren(...group.map((w,i)=>row(w,i,group,locals)));
      if (!flag && hasTrade && !data.investments) locals.append(tradePlanButton());
      note.hidden=!flag;
    }
    const note=el('p','note',hidden?L('Saldi e movimenti restano inclusi nel patrimonio e nelle analisi.'):
      L('Nessun portafoglio archiviato.'));
    rows.append(el('h3','',L('Portafogli manuali')),tabs,locals,note,add);
    showGroup(archived);
    page(rows);
    restoreSortFocus(panel,data);
  }
  function formFor(saveId,text,action,cancel,...nodes) {
    const form=el('form','entryForm'), error=el('div'), save=el('button','action',text);
    form.id='walletForm';
    form.autocomplete='off';
    form.noValidate=true;
    error.id='entryError';
    error.setAttribute('role','alert');
    save.type='submit';
    save.id=saveId;
    form.append(...nodes,error,save,control('walletCancel',L('Annulla'),cancel,'action secondaryAction'));
    form.onsubmit=e=>{
      e.preventDefault();
      if (!current()) return;
      try { action(); }
      catch (err) { error.textContent=L(err.message) || L('Verifica il nome e il saldo iniziale.'); }
    };
    page(form);
  }
  // Solo alla conferma di eliminazione si rimuovono i promemoria del vecchio calendario.
  function withoutReminders(id) {
    return data.plans?.length?{...data,plans:data.plans.filter(p=>p.account!==id)}:data;
  }
  function edit(w) {
    if (!current(w) || w?.demo) return;
    const label=el('label','',w?.bank?L('Nome locale del conto'):L('Nome del portafoglio')), name=el('input');
    name.id='walletName';
    name.maxLength=40;
    name.autocapitalize='sentences';
    name.value=w?.name || '';
    label.append(name);
    const title=w?.bank?original[w.id]:w?.archived?L('Portafoglio archiviato'):w?L('Modifica portafoglio'):L('Nuovo portafoglio');
    const nodes=[el('h3','',title),label], appearance=walletAppearance(data,w?.id);
    let amount;
    if (w?.archived) nodes.push(el('p','note',L('Ripristina il portafoglio per registrare o modificare movimenti.')));
    else if (w?.id==='invest') nodes.push(el('p','note',L('Gestisci il valore del portafoglio dalla scheda del conto titoli.')));
    else if (privateMode && w && !w.bank) nodes.push(el('p','note',L('Mostra gli importi per modificare il saldo iniziale.')));
    else if(!w?.bank) {
      const field=el('label','amount',L('Saldo iniziale in euro'));
      amount=el('input');
      amount.id='walletOpening';
      amount.inputMode='decimal';
      amount.maxLength=24;
      amount.placeholder=L('0,00');
      if (w) {
        const cents=data.opening[w.id], digits=String(Math.abs(cents)).padStart(3,'0');
        amount.value=(cents<0?'-':'')+digits.slice(0,-2)+decimalMark+digits.slice(-2);
      }
      field.append(amount);
      nodes.push(field);
    }
    nodes.push(appearance.panel);
    formFor('walletSave',w?L('Salva modifiche'):L('Crea portafoglio'),()=>{
      const cents=amount?(!w && !amount.value.trim()?0:inputCents(amount.value)):undefined;
      if (cents===null) throw Error(L('Inserisci un saldo valido, ad esempio 25,50.'));
      let next=w?Manual.setStyle(name.value===names[w.id]?data:Manual.rename(data,w.id,name.value),w.id,appearance.draft):
        Manual.create(data,name.value,cents,appearance.draft);
      if (w && amount && cents!==data.opening[w.id]) next=Manual.setOpening(next,w.id,cents);
      persist(next,w?L('Modifiche salvate'):L('Portafoglio creato'));
    },()=>list(!!w?.archived),...nodes);
    if (!w) { name.focus({preventScroll:true}); return; }
    if (w.bank) return;
    const actions=el('div','walletActions');
    if (w.id==='invest' && !w.archived)
      panel.append(control('walletInvest',L('Gestisci titoli'),showTradePlan,'action secondaryAction'));
    if (w.id==='invest' && data.investments?.rules?.length)
      panel.append(el('p','note',L('Per archiviare il conto, apri Gestisci titoli e disattiva le regole automatiche.')));
    else if (w.archived || w.id==='invest' || active.some(a=>a.id!==w.id && a.id!=='invest'))
      actions.append(control(w.archived?'walletRestore':'walletArchive',w.archived?L('Ripristina'):L('Archivia'),
        ()=>confirm(w,false),'walletLink'));
    else panel.append(el('p','note',L('Mantieni attivo un portafoglio per le registrazioni.')));
    if (Manual.canDelete(withoutReminders(w.id),w.id))
      actions.append(control('walletDelete',L('Elimina portafoglio'),()=>confirm(w,true),'walletLink walletRemove'));
    else if (!original[w.id])
      panel.append(el('p','note',L('Puoi eliminare solo un portafoglio senza movimenti, saldo iniziale o altri collegamenti.')));
    panel.append(actions);
  }
  function confirm(w,remove) {
    const verb=remove?L('Elimina'):w.archived?L('Ripristina'):L('Archivia');
    const count=data.plans?.filter(p=>p.account===w.id).length || 0;
    const note=remove?L('Il portafoglio vuoto verrà eliminato definitivamente.')+
      (count?' Anche i promemoria del vecchio calendario associati a questo portafoglio verranno eliminati ('+count+').':''):
      w.archived?L('Potrai selezionare di nuovo il portafoglio per le registrazioni.'):
      L('Il saldo resta nel patrimonio e i movimenti nello storico. Potrai ripristinare il portafoglio in qualsiasi momento.');
    formFor('walletConfirm',verb+L(' portafoglio'),()=>{
      const next=remove?Manual.deleteWallet(withoutReminders(w.id),w.id):Manual.archive(data,w.id,!w.archived);
      persist(next,remove?L('Portafoglio eliminato'):w.archived?L('Portafoglio ripristinato'):L('Portafoglio archiviato'));
    },()=>edit(w),el('h3','',w.name),el('p','note',note));
    if (remove) $('walletConfirm').classList.add('danger');
  }
  const target=[...banks,...manual].find(w=>w.id===panel.target);
  delete panel.target;
  if (target) edit(target);
  else list();
}
