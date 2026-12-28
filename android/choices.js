// Il select resta l’unica fonte del valore. Nessuna copia dei campi nei moduli.
const Choices = (() => {
  let dismiss;
  function back() {
    if (!dismiss) return false;
    dismiss();
    return true;
  }
  if (typeof HTMLDialogElement==='undefined' || !HTMLDialogElement.prototype.showModal) return {back};

  const month=node=>node instanceof HTMLInputElement && node.type==='month';
  const single=node=>month(node) || node instanceof HTMLSelectElement && !node.multiple && node.size<=1;
  const usable=node=>single(node) && node.isConnected && !node.matches(':disabled') &&
    !node.closest('[hidden],[inert]') && node.getClientRects().length;
  function fieldName(field) {
    const label=field.labels?.[0];
    const text=label && [...label.childNodes].filter(n=>n.nodeType===3).map(n=>n.textContent).join(' ').trim();
    return field.getAttribute('aria-label') || text || L('Scegli un’opzione');
  }

  function show(field) {
    if (dismiss || !usable(field)) return;
    const dialog=el('dialog','pickerDialog'), head=el('div','pickerHead'), title=el('h2'), list=el('div');
    const cancel=button('pickerClose',back,icon('x',21));
    dialog.id='choiceDialog';
    title.id='choiceTitle';
    cancel.id='choiceClose';
    cancel.type='button';
    cancel.setAttribute('aria-label',L('Chiudi senza modificare'));
    list.id=month(field)?'monthList':'choiceList';
    list.tabIndex=0;
    if(!month(field))list.setAttribute('role','listbox');
    for (const n of [dialog,list]) n.setAttribute('aria-labelledby',title.id);
    head.append(title,cancel);
    dialog.append(head,list);

    let active, selected, rows, prefix='', typed=0;
    function highlight(row) {
      if (active) active.classList.remove('choiceActive');
      active=row;
      if (!row) return list.removeAttribute('aria-activedescendant');
      row.classList.add('choiceActive');
      list.setAttribute('aria-activedescendant',row.id);
      if (dialog.open) row.scrollIntoView({block:'nearest'});
    }
    function choose(row) {
      if (!row || !dialog.open || !usable(field)) return;
      const option=row.option;
      // Una lista ricostruita durante un aggiornamento non deve selezionare un’altra voce.
      if (field.options[row.dataset.index]!==option || field.selectedIndex!==selected) return render();
      if (option.matches(':disabled') || option.closest('[hidden]')) return;
      back();
      if (field.selectedIndex===option.index) return;
      field.selectedIndex=option.index;
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
    }
    function render() {
      title.textContent=fieldName(field);
      if(month(field))return monthOptions(field,list,back);
      const decorate=categoryChoices(field);
      selected=field.selectedIndex;
      rows=[];
      list.replaceChildren();
      for (const option of field.options) {
        if (option.closest('[hidden]')) continue;
        const row=el('div','choiceOption');
        row.option=option;
        row.id='choiceOption-'+option.index;
        row.dataset.index=option.index;
        row.setAttribute('role','option');
        row.setAttribute('aria-selected',String(option.selected));
        if (decorate) decorate(row,option.value);
        row.append(el('span','',option.label || '—'));
        if (option.selected) row.append(icon('check',21));
        if (option.matches(':disabled')) row.setAttribute('aria-disabled','true');
        else {
          rows.push(row);
          row.onclick=()=>choose(row);
        }
        list.append(row);
      }
      if (!list.childElementCount) list.append(el('p','choiceEmpty',L('Nessuna opzione disponibile')));
      highlight(rows.find(r=>r.option.selected) || rows[0]);
    }

    dialog.onclick=e=>{if (e.target===dialog) back();};
    dialog.oncancel=e=>{e.preventDefault();back();};
    dialog.onkeydown=e=>{
      if (e.key==='Escape') {
        e.preventDefault();
        e.stopPropagation();
        back();
      }
    };
    list.onkeydown=e=>{
      if (month(field) || e.ctrlKey || e.metaKey || e.altKey || !rows.length) return;
      const index=rows.indexOf(active);
      if (e.key==='Enter' || e.key===' ') choose(active);
      else if (e.key==='ArrowDown') highlight(rows[Math.min(rows.length-1,index+1)]);
      else if (e.key==='ArrowUp') highlight(rows[Math.max(0,index-1)]);
      else if (e.key==='Home') highlight(rows[0]);
      else if (e.key==='End') highlight(rows[rows.length-1]);
      else if (e.key.length===1) {
        const now=Date.now();
        prefix=(now-typed<700?prefix:'')+e.key.toLowerCase();
        typed=now;
        const match=rows.find(r=>r.option.label.toLowerCase().replace(/^[^\p{L}\p{N}]+/u,'').startsWith(prefix));
        if (match) highlight(match);
      } else return;
      e.preventDefault();
    };

    // Osserva solo finché il pannello è aperto, anche se il modulo viene rimosso da Android.
    const watch=new MutationObserver(changes=>{
      if (!usable(field)) return back();
      if (changes.some(c=>field.contains(c.target))) render();
    });
    dismiss=()=>{
      dismiss=null;
      watch.disconnect();
      field.removeEventListener('change',render);
      dialog.close();
      dialog.remove();
      if (usable(field)) field.focus({preventScroll:true});
    };
    render();
    field.focus({preventScroll:true});
    document.body.append(dialog);
    dialog.showModal();
    (list.querySelector('[aria-pressed=true]') || list).focus({preventScroll:true});
    active?.scrollIntoView({block:'nearest'});
    field.addEventListener('change',render);
    watch.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,
      attributeFilter:['hidden','disabled','selected','label','multiple','size','open','inert','style','class']});
  }

  // Blocca il menu di sistema alla pressione. Apri al clic, dopo un eventuale gesto di scorrimento.
  for (const event of ['pointerdown','mousedown','click']) document.addEventListener(event,e=>{
    const field=e.target instanceof HTMLLabelElement?e.target.control:e.target;
    if (e.button!==0 || !single(field)) return;
    e.preventDefault();
    if (event==='click') show(field);
  },true);
  document.addEventListener('keydown',e=>{
    if (!single(e.target) || e.ctrlKey || e.metaKey || e.isComposing) return;
    if (!['Enter',' ','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown','F4'].includes(e.key)
        && e.key.length!==1) return;
    e.preventDefault();
    show(e.target);
  },true);
  return {back};
})();
