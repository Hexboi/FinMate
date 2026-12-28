// Disegni originali su griglia 24. Solo il codice locale fornisce i tracciati SVG.
const categoryPaths=new Map([
  ...Object.entries(subcategoryIcons).map(([id,[,path]])=>[id,path]),
  ['groceries','M2.5 9h19l-1.9 9.2A2.3 2.3 0 0 1 17.3 20H6.7a2.3 2.3 0 0 1-2.3-1.8L2.5 9ZM6.5 9l4-6m7 6-4-6M9 13l.5 3.2M15 13l-.5 3.2'],
  ['food','M4 9h13v3.5a6.5 6.5 0 0 1-13 0ZM17 10h1.7a2.8 2.8 0 1 1 0 5.6h-2.4M2.5 21h16M8 6c1.7-1.4-1.3-2.6.3-4m4.7 4c1.7-1.4-1.3-2.6.3-4'],
  ['home','M2.5 10.5 10.6 3a2 2 0 0 1 2.8 0l8.1 7.5M5 8.5V19a2 2 0 0 0 2 2h3v-6a2 2 0 0 1 4 0v6h3a2 2 0 0 0 2-2V8.5'],
  ['bills','M13.5 2 4.7 12.5a.8.8 0 0 0 .6 1.3h5.5L9.9 22l9.4-11a.8.8 0 0 0-.6-1.3h-6Z'],
  ['transport','M3 16v-3a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM5 10l1.5-4A2.5 2.5 0 0 1 9 4.4h6A2.5 2.5 0 0 1 17.5 6l1.5 4M6.5 14h2m7 0h2M6 18v2m12-2v2'],
  ['health','M3.3 11.4C-.1 5.2 7.5.8 12 6.3c4.5-5.5 12.1-1.1 8.7 5.1-1.5 2.9-5.4 6.3-8.7 9.1L7.8 17M2 14h5l2.2-4 3 6 1.9-3.5H17'],
  ['leisure','M9 17V6l11-3v11M9 10l11-3M9 17a3.3 2.8-20 1 1-6.2 2A3.3 2.8-20 1 1 9 17M20 14a3.3 2.8-20 1 1-6.2 2A3.3 2.8-20 1 1 20 14'],
  ['shopping','M5 8h14l1.4 10.7A2 2 0 0 1 18.4 21H5.6a2 2 0 0 1-2-2.3ZM8.5 10V6a3.5 3.5 0 0 1 7 0v4'],
  ['travel','m3 9 2-2 6 1 5.5-5.5c2.6-2 5.8.9 3.4 3.6L14.7 12l1.8 7-2 2-3.8-6.1-4.1 3.5.1 2.8-1 1L4 19.5l-2.5-1.7 1-1 2.6.1 3.5-4.1Z'],
  ['education','M12 6C9 4 6 3.7 2.5 4.5v14C6 17.7 9 18 12 20c3-2 6-2.3 9.5-1.5v-14C18 3.7 15 4 12 6Zm0 0v14M6 9l2.5.6M6 13l2.5.6'],
  ['family','M13 8a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 1 1 7.2 0ZM2.5 20v-1a5 5 0 0 1 5-5h3.8a5 5 0 0 1 5 5v1Zm14-15a3.3 3.3 0 0 1 0 6.5M18 14a5 5 0 0 1 3.5 4.8V20'],
  ['finance','M2.5 8 12 2.8 21.5 8v1H2.5ZM5.5 12v5m4.3-5v5m4.4-5v5m4.3-5v5M3 20.5h18'],
  ['tax','M4.5 21V5A2 2 0 0 1 6.5 3h11a2 2 0 0 1 2 2v16L16 19l-4 2-4-2ZM9 15l6-7M9 8h.1M15 15h.1'],
  ['income','M12 3v12m-5-5 5 5 5-5M3 14v4a2.5 2.5 0 0 0 2.5 2.5h13A2.5 2.5 0 0 0 21 18v-4'],
  ['transfer','M3 7h17l-4-4M21 17H4l4 4'],
  ['other','M5 4h3a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM15 4h5v5h-5ZM4 15h5v5H4ZM17.5 14.5v6M14.5 17.5h6'],
  ['custom','M3 5a2 2 0 0 1 2-2h6.2a3 3 0 0 1 2.1.9l7 7a2.2 2.2 0 0 1 0 3.1L14 20.3a2.2 2.2 0 0 1-3.1 0l-7-7A3 3 0 0 1 3 11.2ZM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0'],
  ['sub','M5 4v7.5A3.5 3.5 0 0 0 8.5 15H20m-5-5 5 5-5 5']
]);

function categoryIcon(c,child=false) {
  const chip=el('span','badge catIcon'), svg=svgNode('svg'), path=svgNode('path');
  const style=child || c?.subStyle || c;
  const fallback=child?'sub':/^c[1-9]\d*$/.test(c?.id)?'custom':c?.id;
  const key=categoryPaths.has(style?.icon)?style.icon:fallback;
  const color=style?.color || c?.color;
  const tone=/^#[\da-f]{6}$/i.test(color)?color:'#5E6570';
  chip.setAttribute('aria-hidden','true');
  chip.setAttribute('data-icon',key);
  chip.setAttribute('data-color',tone);
  chip.style.setProperty('--category',tone);
  const rgb=parseInt(tone.slice(1),16);
  if (.299*(rgb>>16)+.587*((rgb>>8)&255)+.114*(rgb&255)>145) chip.setAttribute('data-bright','');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('focusable','false');
  path.setAttribute('d',categoryPaths.get(key) || categoryPaths.get('other'));
  svg.append(path);
  chip.append(svg);
  return chip;
}

// I valori delle opzioni sono gli ID originali, anche per voci rinominate o archiviate.
function categoryChoices(field) {
  if (!field.matches('.partCategory,.partSub,#categorySub,#analysisCategory,#analysisSub,#budgetCategory,#catalogTarget,#catalogMoveTarget,#catalogUnder')) return;
  const parent=field.dataset.parent || (field.id==='analysisSub' ? $('analysisCategory')?.value :
    field.id==='categorySub' ? document.querySelector('#categoryList [aria-pressed=true]')?.dataset.category : '');
  const byId=new Map(Categories.listFor(walletData,true).map(c=>[c.id,c]));
  return (row,value)=>{
    const c=byId.get(parent || value);
    if (value && c) row.append(categoryIcon(c,parent?c.options.find(o=>o.id===value) || true:false));
    else if (value==='all') row.append(badge('wallet'));
  };
}

function catalogAppearance(data,id,sub) {
  const base=Categories.style(data,id,sub,true), initial=Categories.style(data,id,sub);
  const icons=Object.fromEntries(Categories.list.map(c=>[c.id,[c.name]]));
  icons.custom=[L('Etichetta')];
  icons.sub=[L('Sottocategoria')];
  for(const [key,[text]] of Object.entries(subcategoryIcons))icons[key]=[text];
  const colors=Object.fromEntries(Object.values(Manual.colors).map(pair=>[pair[1],pair]));
  if (!colors[base.color]) colors[base.color]=[L('Colore predefinito'),base.color];
  if (!colors[initial.color]) colors[initial.color]=[L('Colore salvato'),initial.color];
  const {panel,draft}=appearancePicker('catalog',{...initial},base,icons,colors,style=>categoryIcon(style));
  const grid=panel.querySelector('#catalogIcons');
  const current=grid.querySelector('[aria-pressed=true]');
  if(current)grid.prepend(current);
  const more=button('walletLink',()=>{
    const expanded=grid.classList.toggle('expanded');
    more.textContent=expanded?L('Mostra meno'):L('Tutte le icone');
    more.setAttribute('aria-expanded',String(expanded));
  },L('Tutte le icone'));
  more.type='button';
  more.id='allCatalogIcons';
  more.setAttribute('aria-expanded','false');
  more.setAttribute('aria-controls',grid.id);
  grid.after(more);
  const same=other=>draft.icon===other.icon && draft.color===other.color;
  return {panel,value:()=>same(initial)?undefined:same(base)?null:draft};
}

function showCatalog() {
  const panel=el('section');
  panel.id='catalogPanel';
  openSheet(L('Categorie'),panel);
  updateCatalog();
}

function updateCatalog() {
  const panel=$('catalogPanel');
  if (!panel) return;
  if (pendingWallet) return;
  const data=walletData;
  if (!data || !walletPort || !$('walletIssue').hidden) {
    panel.cancelDrag?.();
    panel.source=null;
    panel.replaceChildren(el('p','note',L('Archivio locale non disponibile. Riapri FinMate prima di modificare le categorie.')));
    return;
  }
  // Il ricaricamento dei conti non deve cancellare un nome in corso di modifica.
  if (panel.source===data) return;
  panel.source=data;
  const all=Categories.listFor(data,true).filter(c=>c.id!=='transfer');
  function page(...nodes) {
    panel.cancelDrag?.();
    panel.replaceChildren(...nodes);
    document.querySelector('.sheet').scrollTop=0;
  }
  function control(id,text,action,cls='action') {
    const b=button(cls,action,text);
    b.type='button';
    b.id=id;
    return b;
  }
  function row(item,child,open,parent) {
    const label=el('span','catalogLabel'), b=button(child?'catalogSub':'catalogRow',open);
    b.dataset.id=item.id;
    label.append(el('b','',item.leaf || item.name));
    if(item.under)b.classList.add('catalogLeaf');
    if (!child) {
      const n=item.options.filter(o=>!o.archived).length;
      label.append(el('small','',n===1?L('1 sottocategoria'):n?n+L(' sottocategorie'):L('Nessuna sottocategoria')));
      b.append(categoryIcon(item));
    } else {
      b.append(categoryIcon(parent,item));
      if (item.archived) label.append(el('small','',L('Archiviata')));
    }
    b.append(label,icon('right',17));
    return b;
  }
  // Ogni contenitore ordina soltanto i figli diretti. La testata e le
  // eventuali sottovoci si spostano insieme, senza cambiare categoria.
  function fillGroup(group,items,parent=null,children=null) {
    const current=()=>data===walletData && !pendingWallet && walletPort && $('walletIssue').hidden && group.isConnected;
    items.forEach((item,from)=>{
      const block=el('div','catalogBlock'), line=el('div','catalogLine');
      const open=parent?()=>edit(parent,item):()=>details(item);
      line.append(row(item,!!parent,open,parent));
      block.append(line);
      group.append(block);
      if(items.length>1){
        const key=encodeURIComponent(item.id);
        line.classList.add('catalogSortable');
        const move=(to,focus)=>{
          if(!current() || !Number.isInteger(to) || to<0 || to>=items.length || to===from)return;
          const ids=items.map(o=>o.id);
          ids.splice(from,1);
          ids.splice(to,0,item.id);
          const error=$('entryError');
          error.textContent='';
          try{
            const next=Categories.reorder(data,ids,parent?.id || '',item.under || '');
            panel.orderRestore={next,id:key,focus,top:panel.closest('.sheet').scrollTop};
            persist(next,L('Ordine salvato')+' · '+(to+1)+'/'+items.length);
          }catch{
            delete panel.orderRestore;
            error.textContent=L('Salvataggio non riuscito. Riprova.');
          }
        };
        sortableHandle({panel,group,box:line,from,count:items.length,valid:current,move,
          name:item.name,key,prefix:'catalog',hintId:'catalogOrderHint'});
      }
      const branch=children?.get(item.id);
      if(branch){
        const nested=el('div','catalogChildren');
        nested.setAttribute('role','group');
        nested.setAttribute('aria-label',item.name);
        block.append(nested);
        fillGroup(nested,branch,parent);
      }
    });
  }
  function showRows(rows,...controls){
    const error=el('div'), hint=el('p','walletHint',L('Trascina la maniglia per cambiare ordine o toccala per usare le frecce.'));
    error.id='entryError';
    error.setAttribute('role','alert');
    hint.id='catalogOrderHint';
    hint.hidden=!rows.querySelector('.walletGrip');
    page(...controls,hint,error,rows);
    restoreSortFocus(panel,data,'catalog','.catalogLine');
  }
  function list(archived=false) {
    panel.parentId=null;
    panel.archived=archived;
    const tabs=el('div','segments'), rows=el('div');
    rows.id='catalogRows';
    for (const flag of [false,true]) {
      const b=control(flag?'catalogArchived':'catalogActive',flag?L('Archiviate'):L('Attive'),()=>list(flag),'');
      b.setAttribute('aria-pressed',String(archived===flag));
      tabs.append(b);
    }
    fillGroup(rows,all.filter(c=>c.archived===archived));
    if (!rows.children.length) rows.append(el('p','note',archived?L('Nessuna categoria archiviata.'):L('Nessuna categoria attiva.')));
    showRows(rows,control('catalogAdd',L('Nuova categoria'),()=>edit()),tabs);
  }
  function heading(c,sub) {
    const title=el('div','row catalogHeading');
    title.append(categoryIcon(c,sub),el('h3','',sub?c.name+' · '+sub.name:c.name));
    return title;
  }
  function toggle(c,sub) {
    const restore=(sub || c).archived;
    return control(restore?'catalogRestore':'catalogArchive',restore?L('Ripristina'):L('Archivia'),
      ()=>confirm(c,sub),restore?'catalogLink':'catalogLink catalogRemove');
  }
  function mergeAction(c,sub) {
    return control('catalogMerge',L('Unisci e rimuovi'),()=>merge(c,sub),'catalogLink catalogRemove');
  }
  function details(c) {
    panel.parentId=c.id;
    const actions=el('div','row catalogActions'), rows=el('div');
    rows.id='catalogSubs';
    actions.append(control('catalogRename',L('Modifica'),()=>edit(c),'catalogLink'),toggle(c),mergeAction(c));
    const roots=[], children=new Map();
    for(const sub of c.options){
      if(!sub.under){roots.push(sub);continue;}
      if(!children.has(sub.under))children.set(sub.under,[]);
      children.get(sub.under).push(sub);
    }
    fillGroup(rows,roots,c,children);
    if (!rows.children.length) rows.append(el('p','note',L('Nessuna sottocategoria.')));
    showRows(rows,control('catalogBack',L('‹ Tutte le categorie'),()=>list(c.archived),'catalogLink'),
      heading(c),actions,c.archived?el('p','note',L('Ripristina la categoria per aggiungere sottocategorie.')):
        control('catalogAddSub',L('Nuova sottocategoria'),()=>edit(c,null)));
  }
  function submit(title,saveLabel,action,cancel,confirming=false) {
    const form=el('form','entryForm'), error=el('div'), save=el('button','action',saveLabel);
    form.id='catalogForm';
    form.autocomplete='off';
    form.noValidate=true;
    error.id='entryError';
    error.setAttribute('role','alert');
    save.type='submit';
    save.id=confirming || 'catalogSave';
    form.append(...title,error,save,control('catalogCancel',L('Annulla'),cancel,'action secondaryAction'));
    form.onsubmit=e=>{
      e.preventDefault();
      if (pendingWallet || !walletPort || data!==walletData || !$('walletIssue').hidden) return;
      try { action(); }
      catch (err) { error.textContent=L(err.message) || L('Verifica il nome e riprova.'); }
    };
    page(form);
    return save;
  }
  function edit(c,sub) {
    const child=sub!==undefined, item=child?sub:c, name=el('input');
    panel.parentId=child?c.id:null;
    const label=el('label','',child?L('Nome sottocategoria'):L('Nome categoria'));
    name.id='catalogName';
    name.maxLength=48;
    name.value=item?.leaf || item?.name || '';
    name.autocapitalize='sentences';
    label.append(name);
    const appearance=catalogAppearance(data,c?.id,child?sub?.id || null:'');
    const title=[child?heading(c,sub):el('h3','',item?L('Modifica categoria'):L('Nuova categoria')),label,appearance.panel];
    if(sub && !sub.archived && !c.archived) {
      title.splice(1,0,control('catalogMove',L('Sposta in un’altra categoria'),()=>moveSub(c,sub),'catalogLink catalogMove'));
    }
    const under=el('select');
    if(child && !item){
      const parents=c.options.filter(o=>!o.archived && !o.under);
      if(parents.length){
        const field=el('label','',L('Raggruppa sotto'));
        under.id='catalogUnder';
        under.dataset.parent=c.id;
        under.add(new Option(c.name,''));
        for(const parent of parents)under.add(new Option(parent.name,parent.id));
        field.append(under);
        title.splice(2,0,field);
      }
    }
    submit(title,L('Salva'),()=>{
      const selected=appearance.value();
      let next=item?(name.value===(item.leaf || item.name)?data:Categories.rename(data,c.id,name.value,sub?.id)):
        Categories.create(data,name.value,c?.id,selected,under.value);
      if (item && selected!==undefined) next=Categories.setStyle(next,c.id,selected,sub?.id);
      if(!child)panel.archived=!!c?.archived;
      persist(next,child?L('Sottocategoria salvata'):L('Categoria salvata'));
    },()=>c?details(c):list());
    if (sub) {
      const actions=el('div','row catalogActions');
      if(!sub.under || !c.options.find(o=>o.id===sub.under)?.archived)actions.append(toggle(c,sub));
      if (!c.archived) actions.append(mergeAction(c,sub));
      panel.append(actions);
    }
    name.focus({preventScroll:true});
  }
  function moveSub(c,sub,join=false) {
    // Conserva il modulo di partenza se l'utente torna indietro senza confermare.
    const previous=[...panel.children], back=()=>{panel.parentId=c.id;page(...previous);};
    const targets=all.filter(o=>!o.archived && o.id!==c.id);
    if(!targets.length) {
      page(heading(c,sub),el('p','note',L('Crea o ripristina una categoria prima di procedere.')),
        control('catalogCancel',L('Indietro'),back));
      return;
    }
    const label=el('label','',L('Categoria di destinazione')), target=el('select');
    target.id='catalogMoveTarget';
    const blank=new Option(L('Scegli una destinazione'),'?');
    blank.disabled=true;
    target.add(blank);
    for(const to of targets)target.add(new Option(to.name,to.id));
    target.value='?';
    label.append(target);
    const modes=el('div','segments'), preview=el('div','catalogPreview'), note=el('p','note');
    const keep=control('catalogMoveKeep',L('Sposta'),()=>update(false),'');
    const absorb=control('catalogMoveMerge',L('Unisci'),()=>update(true),'');
    modes.append(keep,absorb);
    preview.id='catalogMovePreview';
    preview.setAttribute('aria-live','polite');
    note.setAttribute('aria-live','polite');
    const children=c.options.some(o=>o.under===sub.id);
    const save=submit([heading(c,sub),label,modes,preview,note],'',()=>{
      if(!targets.some(o=>o.id===target.value))throw Error(L('Scegli una destinazione.'));
      const next=Categories.moveSub(data,c.id,sub.id,target.value,join);
      panel.parentId=target.value;
      persist(next,join?L('Voci unite'):L('Sottocategoria spostata'));
    },back,'catalogMoveConfirm');
    function update(merge) {
      join=merge;
      keep.setAttribute('aria-pressed',String(!join));
      absorb.setAttribute('aria-pressed',String(join));
      const to=targets.find(o=>o.id===target.value);
      save.disabled=!to;
      save.textContent=join?L('Unisci alla categoria'):L('Sposta sottocategoria');
      $('entryError').textContent='';
      preview.hidden=!to;
      if(to)preview.replaceChildren(categoryIcon(to),el('strong','',to.name+(join?'':' › '+(sub.leaf || sub.name))));
      const text=[join?L('La sottocategoria verrà rimossa.'):L('La sottocategoria manterrà il suo nome.')];
      if(children)text.push(join?L('Le sottovoci passeranno direttamente alla categoria di destinazione.'):
        L('Le sottovoci resteranno raggruppate sotto questa sottocategoria.'));
      text.push(L('Movimenti, quote e regole passano alla destinazione scelta.'));
      if(join)text.push(L('L’unione vale anche per lo storico ed è definitiva.'));
      note.textContent=text.join(' ');
    }
    target.onchange=()=>update(join);
    update(join);
    target.focus({preventScroll:true});
  }
  function confirm(c,sub) {
    panel.parentId=sub?c.id:null;
    const restore=(sub || c).archived, name=sub?L('sottocategoria'):L('categoria');
    const note=restore?L('La voce tornerà tra le scelte disponibili')+(sub && c.archived?L(' quando ripristini la categoria'):'')+'.':
      L('La voce scompare dalle nuove selezioni. Storico, regole automatiche e budget restano validi. Puoi ripristinarla in seguito.');
    submit([heading(c,sub),el('p','note',note)],(restore?L('Ripristina '):L('Archivia '))+name,
      ()=>persist(Categories.archive(data,c.id,!restore,sub?.id),restore?L('Voce ripristinata'):L('Voce archiviata')),
      ()=>sub?edit(c,sub):details(c),'catalogConfirm');
  }
  function merge(c,sub) {
    panel.parentId=sub?c.id:null;
    const label=el('label','',L('Destinazione')), target=el('select');
    target.id='catalogTarget';
    if (sub) target.dataset.parent=c.id;
    label.append(target);
    const targets=sub?[{id:'',name:c.name+L(' · Nessuna sottocategoria')},...c.options]:all;
    const hasChildren=sub && c.options.some(o=>o.under===sub.id);
    for (const option of targets) if (!option.archived && option.id!==(sub || c).id && !(hasChildren && option.under)) {
      const item=el('option','',option.name);
      item.value=option.id;
      target.append(item);
    }
    const back=()=>sub?edit(c,sub):details(c);
    if (!target.children.length) {
      page(heading(c,sub),el('p','note',L('Crea o ripristina una categoria prima di procedere.')),
        control('catalogCancel',L('Indietro'),back));
      return;
    }
    const blank=el('option','',L('Scegli una destinazione'));
    blank.disabled=true;
    blank.value='?';
    target.prepend(blank);
    target.value='?';
    const note=sub?L('Movimenti, quote e regole passano alla destinazione scelta.'):
      L('Movimenti, quote e regole di tutte le sottocategorie passano alla destinazione senza sottocategoria. Anche i budget vengono trasferiti.');
    const fields=[heading(c,sub),label,el('p','note',note+L(' L’unione vale anche per lo storico ed è definitiva.'))];
    if(sub && !sub.archived)fields.splice(1,0,
      control('catalogMergeElsewhere',L('Unisci a un’altra categoria'),()=>moveSub(c,sub,true),'catalogLink catalogMove'));
    submit(fields,L('Unisci e rimuovi'),()=>{
        if (target.value==='?') throw Error(L('Scegli una destinazione.'));
        persist(Categories.merge(data,c.id,target.value,sub?.id),L('Voci unite'));
      },back,'catalogMergeConfirm');
  }
  const parent=all.find(c=>c.id===panel.parentId);
  if (parent) details(parent);
  else list(panel.archived);
}
