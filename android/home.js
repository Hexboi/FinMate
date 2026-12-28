// La home è fissa. Le vecchie preferenze sulla visibilità non devono nascondere le pagine.
function configureHome(start) {
  const p=Preferences.get(walletData);
  const root=document.documentElement;
  root.dataset.theme=p.theme;
  if(typeof walletPort!=='undefined' && walletPort && window.FINMATE_LOCALE)walletPort.postMessage('appearance:'+p.theme);
  root.dataset.accent=p.accent;
  root.dataset.density=p.density;
  if (start || p.privateStart) privateMode=p.privateStart;

}
$('settings').onclick=Preferences.show;

// Il blocco è una preferenza del dispositivo. Solo Android ne conferma lo stato.
let lockStatus='checking', lockNote='', lockPending=false;
window.lockState=state=>{
  lockPending=false;
  if(['on','off','unavailable'].includes(state)){
    lockStatus=state;
    lockNote='';
  }else{
    lockNote=state==='cancelled'?L('Verifica annullata.'):L('Verifica non riuscita. Riprova.');
  }
  if($('security'))updateLock();
};
function updateLock(){
  const toggle=$('lockToggle'), enabled=lockStatus==='on';
  const states={on:L('Attivo'),off:L('Disattivato'),unavailable:L('Non disponibile'),checking:L('Verifica…')};
  const lines={on:L('Android ti chiede di confermare la tua identità quando rientri nell’app.'),
    off:L('Proteggi l’accesso con l’impronta, il volto o il blocco schermo di Android.'),
    unavailable:L('Configura un blocco schermo sicuro nelle impostazioni di Android.'),
    checking:L('Controllo dei metodi di sblocco disponibili.')};
  const label=$('lockLabel'), badge=$('lockBadge');
  badge.dataset.state=label.dataset.state=lockStatus;
  badge.textContent=states[lockStatus];
  label.textContent=[lines[lockStatus],lockNote].filter(Boolean).join(' ');
  toggle.textContent=lockPending?L('Verifica in corso…'):enabled?L('Disattiva blocco'):lockStatus==='checking'?L('Verifica disponibilità'):L('Attiva blocco');
  toggle.disabled=lockPending || lockStatus==='unavailable';
}
window.securitySettings=()=>{
  const section=preferenceGroup('security',L('Blocco dell’app'),'lock'), label=el('p');
  const badge=el('span');
  badge.id='lockBadge';
  section.firstElementChild.append(badge);
  label.id='lockLabel';
  label.setAttribute('role','status');
  const toggle=button('',()=>{
    if(lockPending || pendingWallet)return;
    const cmd=lockStatus==='on'?'disable':lockStatus==='off'?'enable':'status';
    lockPending=true;
    updateLock();
    try {walletPort.postMessage('lock:'+cmd);} catch {window.lockState('error');}
  });
  toggle.type='button';
  toggle.id='lockToggle';
  toggle.setAttribute('aria-describedby','lockLabel lockInfo');
  const info=el('p');
  info.id='lockInfo';
  info.textContent=L('Il blocco vale solo su questo dispositivo.');
  section.append(label,toggle,info);
  queueMicrotask(()=>{
    if(!section.isConnected)return;
    updateLock();
    if(!lockPending)try {walletPort.postMessage('lock:status');} catch {window.lockState('error');}
  });
  return section;
};
