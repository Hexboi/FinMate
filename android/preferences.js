// Solo icone locali. I due simboli specifici delle impostazioni usano il tratto del tema.
function preferenceGroup(id,title,symbol) {
  const section=el('section','prefGroup'), heading=el('h3','prefHeading');
  section.id=id;
  heading.id=id+'Title';
  section.setAttribute('aria-labelledby',heading.id);
  const path={
    theme:'M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10ZM17 3v5m-2.5-2.5h5',
    lock:'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 4v3'
  }[symbol];
  if (path) {
    const svg=svgNode('svg'), line=svgNode('path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    line.setAttribute('d',path);
    svg.append(line);
    heading.append(svg);
  } else heading.append(icon(symbol,21));
  heading.append(title);
  section.append(heading);
  return section;
}

// Le preferenze riguardano solo la presentazione. Il modulo non cambia conti né movimenti.
const Preferences = (() => {
  'use strict';
  const choices={
    theme:{system:L('Come il dispositivo'),light:L('Chiaro'),dark:L('Scuro')},
    accent:{green:L('Verde'),blue:L('Blu'),plum:L('Prugna'),orange:L('Arancione')},
    density:{normal:L('Normale'),compact:L('Compatta')}
  };
  // Conserviamo i campi legacy nel backup. Dalla 2.4 l’ordine riguarda solo le banche.
  const defaults=data=>({theme:'system',accent:'green',density:'normal',privateStart:false,
    wallet:Manual.defaultWallet(data),
    order:Manual.bankIds(),sections:['accounts','wallets','shortcuts','ledger'],hidden:[]});
  const check=ok=>{ if (!ok) throw Error(L('Preferenze non valide.')); };

  function validate(value,data) {
    if (value===undefined) return;
    const base=defaults(data), keys=Object.keys(base);
    check(value && typeof value==='object' && !Array.isArray(value) &&
      Object.keys(value).length===keys.length && keys.every(k=>Object.prototype.hasOwnProperty.call(value,k)));
    check(typeof value.privateStart==='boolean' && Manual.ids(data).includes(value.wallet));
    for (const [k,values] of Object.entries(choices)) check(Object.keys(values).includes(value[k]));
    // Un backup può precedere il collegamento, o citare conti assenti dal telefono attuale.
    const order=value.order;
    check(Array.isArray(order) && new Set(order).size===order.length && Array.from(order).every(Manual.isBank));
    for (const k of ['sections','hidden']) {
      const ids=value[k], allowed=base.sections;
      check(Array.isArray(ids) && (k==='hidden' || ids.length===allowed.length) &&
        new Set(ids).size===ids.length && Array.from(ids).every(id=>allowed.includes(id)));
    }
  }

  function get(data) {
    const p=data?.preferences;
    if (p===undefined) return defaults(data);
    validate(p,data);
    const ids=Manual.bankIds(), available=new Set(ids), saved=new Set(p.order);
    const order=[...p.order.filter(id=>available.has(id)),...ids.filter(id=>!saved.has(id))];
    return {...p,order,sections:[...p.sections],hidden:[...p.hidden]};
  }

  function show() {
    const data=walletData, form=el('form','entryForm'), error=el('div');
    form.id='settingsPanel';
    form.noValidate=true;
    form.autocomplete='off';
    error.id='entryError';
    error.setAttribute('role','alert');
    const controls={}, names=Manual.names(data);
    let draft;
    function select(group,key,id,name,options=Object.entries(choices[key])) {
      const label=el('label','',name), input=el('select');
      input.id=id;
      for (const [value,text] of options) {
        const option=el('option','',text);
        option.value=value;
        input.append(option);
      }
      label.append(input);
      group.append(label);
      controls[key]=input;
    }

    const appearance=preferenceGroup('prefAppearance',L('Aspetto'),'theme');
    const language=el('select'), languageLabel=el('label','',L('Lingua'));
    language.id='prefLanguage';
    for (const [value,name] of Object.entries({system:L('Come il dispositivo'),it:'Italiano',en:'English',fr:'Français',es:'Español'})) {
      const option=el('option','',name);
      option.value=value;
      language.append(option);
    }
    languageLabel.append(language);
    appearance.append(languageLabel);
    select(appearance,'theme','prefTheme',L('Tema'));
    select(appearance,'accent','prefAccent',L('Colore principale'));
    select(appearance,'density','prefDensity',L('Spaziatura'));
    const accent=controls.accent;
    accent.onchange=()=>{accent.dataset.color=accent.value;};

    const wallets=preferenceGroup('prefWallets',L('Portafogli'),'wallet');
    select(wallets,'wallet','prefWallet',L('Portafoglio per i nuovi movimenti'),
      Manual.wallets(data).map(w=>[w.id,w.name]));
    const order=el('div');
    order.id='prefOrder';
    order.setAttribute('role','list');
    order.setAttribute('aria-label',L('Ordine dei conti bancari'));
    const demo=typeof Mobile!=='undefined' && Mobile.demo?.();
    if(!demo && Manual.bankIds().length>1)wallets.append(el('p','prefCaption',L('Ordine dei conti bancari')),order);

    const privacy=preferenceGroup('prefPrivacy',L('Privacy'),'hidden');
    const mask=el('label','remember'), privateStart=el('input');
    privateStart.id='prefPrivate';
    privateStart.type='checkbox';
    privateStart.setAttribute('role','switch');
    mask.append(L('Nascondi gli importi all’avvio'),privateStart);
    privacy.append(mask);
    form.append(appearance,wallets,privacy);

    function renderOrder() {
      const ids=draft.order;
      order.replaceChildren();
      ids.forEach((id,i)=>{
        const row=el('div','spread prefRow'), actions=el('div','row');
        row.id='prefRow-'+id;
        row.setAttribute('role','listitem');
        row.append(el('span','',names[id]));
        for (const step of [-1,1]) {
          const j=i+step, up=step<0;
          const move=button('round',()=>{
            if (pendingWallet || j<0 || j>=ids.length) return;
            [ids[i],ids[j]]=[ids[j],ids[i]];
            renderOrder();
            const next=$(move.id);
            (next?.disabled?$(up?'prefDown-'+id:'prefUp-'+id):next)?.focus({preventScroll:true});
          },icon('down',21));
          move.type='button';
          move.id=(up?'prefUp-':'prefDown-')+id;
          move.setAttribute('aria-label',L('Sposta ')+names[id]+(up?L(' in alto'):L(' in basso')));
          move.disabled=j<0 || j>=ids.length;
          actions.append(move);
        }
        row.append(actions);
        order.append(row);
      });
    }
    function fill(prefs) {
      draft=prefs;
      language.value=window.FINMATE_LOCALE?.language || 'system';
      for (const k of Object.keys(controls)) controls[k].value=draft[k];
      accent.onchange();
      privateStart.checked=draft.privateStart;
      renderOrder();
    }
    const feedback=el('p','prefHint');
    feedback.id='prefHint';
    feedback.setAttribute('role','status');
    const save=el('button','action',L('Salva impostazioni'));
    save.id='prefSave';
    save.type='submit';
    const reset=button('action secondaryAction',()=>{
      if (pendingWallet) return;
      fill(defaults(data));
      language.value='system';
      error.textContent='';
      feedback.textContent=L('Preferenze iniziali selezionate. Salva per confermare.');
    },L('Ripristina preferenze'));
    reset.id='prefReset';
    reset.type='button';
    form.append(error,feedback,save,reset);
    if (typeof window.securitySettings==='function') form.append(window.securitySettings());
    form.onsubmit=e=>{
      e.preventDefault();
      if (pendingWallet) return;
      feedback.textContent='';
      if (!data || !walletPort || data!==walletData || !$('walletIssue').hidden) {
        error.textContent=L('Archivio non disponibile o modificato. Riapri le impostazioni e riprova.');
        return;
      }
      for (const k of Object.keys(controls)) draft[k]=controls[k].value;
      draft.privateStart=privateStart.checked;

      try {
        if(demo)draft.order=data.preferences?.order || [];
        validate(draft,data);
        persist({...data,preferences:draft},L('Impostazioni salvate'),language.value);
      } catch {error.textContent=L('Controlla le preferenze e riprova.');}
    };
    fill(get(data));
    openSheet(L('Impostazioni'),form);
  }
  return {get,validate,show};
})();
