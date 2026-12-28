// Stesso dialogo dei menu. Il campo originale resta responsabile di valore ed eventi.
function monthOptions(field,list,close){
  const current=todayISO().slice(0,7);
  const min=field.min || '0001-01', max=field.max || '9999-12';
  let year=Number((field.value || current).slice(0,4));
  const controls=el('div','spread'), title=el('b'), grid=el('div','monthGrid');
  title.setAttribute('aria-live','polite');
  const prev=button('round',()=>render(year-1),icon('right'));
  const next=button('round',()=>render(year+1),icon('right'));
  prev.setAttribute('aria-label',L('Anno precedente'));
  next.setAttribute('aria-label',L('Anno successivo'));
  controls.append(prev,title,next);
  const names=Array.from({length:12},(_,i)=>new Date(2024,i,1).toLocaleDateString(appLocale,{month:'long'})).map(n=>n[0].toUpperCase()+n.slice(1));
  function choose(value){
    if (!field.isConnected || field.disabled || value<min || value>max)return;
    close();
    if (value===field.value)return;
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
    field.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function render(y){
    year=y;
    title.textContent=String(year).padStart(4,'0');
    prev.disabled=year<=Number(min.slice(0,4));
    next.disabled=year>=Number(max.slice(0,4));
    grid.replaceChildren();
    names.forEach((name,i)=>{
      const value=title.textContent+'-'+String(i+1).padStart(2,'0');
      const b=button('',()=>choose(value),name);
      b.dataset.month=value;
      b.disabled=value<min || value>max;
      b.setAttribute('aria-label',name+' '+year);
      b.setAttribute('aria-pressed',String(field.value===value));
      grid.append(b);
    });
  }
  list.replaceChildren(controls,grid);
  if(current>=min && current<=max)list.append(button('monthNow',()=>choose(current),L('Mese corrente')));
  render(year);
}
