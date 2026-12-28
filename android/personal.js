// La registrazione e i consensi restano sul dispositivo. La vista riceve solo dati
// destinati alla visualizzazione e rimanda al codice nativo la scelta per indice.
const Mobile=(()=>{
  let model={mode:'phone',accounts:[]}, loaded=false, sending='', wake, walletRead;
  let welcome=false, welcomed=false, resumeConsent=false;
  const t=(it,en)=>typeof appLocale==='undefined' || appLocale==='it'?it:en;
  const list=()=>model.accounts || [];
  const find=id=>list().find(a=>a.id===id);
  function accountKind(a){
    return a.kind==='card' || a.kind==='CARD'?t('Carta','Card'):t('Conto','Account');
  }
  function displayName(a){
    const name=a.name || a.bank || accountKind(a);
    const prefix=a.bank+' · ';
    return a.bank && name.startsWith(prefix)?prefix+name.slice(prefix.length).replace(/^(Carta|Conto)(?= )/,accountKind(a)):name;
  }
  const title=a=>labels[a.id] && labels[a.id]!==a.name?labels[a.id]:displayName(a);
  const selecting=()=>Array.isArray(model.candidates);
  const authorizing=()=>!!model.pending || selecting();
  const busy=()=>!!(sending || model.busy || !walletPort);
  const waiting=()=>sending || model.busy?L('Operazione in corso…'):model.message || '';
  function onReady(){
    if(!welcome && !resumeConsent)return;
    if(typeof walletData==='undefined' || !walletData || !walletPort || !bankLoaded || pendingWallet)return;
    if($('mobilePanel')){welcomed=true;welcome=resumeConsent=false;return;}
    if(!$('backdrop')?.hidden)return;
    welcomed=true;
    welcome=resumeConsent=false;
    showSync();
  }
  window.mobileState=next=>{
    if(!next || next.mode!=='phone')return;
    const pending=authorizing(), hadChoices=selecting(), action=sending;
    if(Array.isArray(next.accounts)){
      loaded=true;
      model=next;
      if(next.first && !welcomed && !next.configured)welcome=true;
      if(next.configured || action==='skip')welcome=false;
      resumeConsent=authorizing() && (!pending || selecting()!==hadChoices || resumeConsent);
    }else{
      // Un errore del bridge non deve azzerare le schede o la selezione.
      model={...model,busy:false,message:next.message};
    }
    sending='';
    scheduleWake();
    if(walletRead && !model.busy){
      const a=find(walletRead);
      walletRead=null;
      if(a && !$('mobilePanel') && typeof toast==='function')toast(model.message || title(a)+' · '+readInfo(a).text);
    }
    $('mobilePanel')?.update(action);
    window.onMobileMode?.('phone');
    onReady();
  };
  window.mobileReading=()=>{
    model={...model,busy:true,message:L('Verifica del consenso e lettura in corso…')};
    $('mobilePanel')?.update();
    window.onMobileMode?.('phone');
  };
  function send(action,params={}){
    if(busy() || (authorizing() && !['return','links','cancel','status','select'].includes(action)))return false;
    sending=action;
    $('mobilePanel')?.lock();
    try {walletPort.postMessage('mobile:'+JSON.stringify({action,...params}));}
    catch {
      window.mobileState({mode:'phone',message:L('Richiesta non inviata. Riapri Sincronizzazione.')});
      return false;
    }
    return true;
  }
  // stamp mostra solo i minuti. La soglia visibile non deve anticipare il permesso.
  function threshold(value){
    const ms=Date.parse(value);
    return stamp(ms%60000?new Date(Math.ceil(ms/60000)*60000).toISOString():value);
  }
  const retry=a=>['waiting','error','limited'].includes(state(a));
  const validation=a=>a.phase==='validation' && a.reason==='data';
  // Solo Android può autorizzare il nuovo tentativo manuale sulla singola carta.
  const retryNow=a=>model.mode==='phone' && a.id==='tasca' && a.retryValidation===true &&
    validation(a) && ['waiting','error'].includes(state(a));
  const pause=a=>retryNow(a)?0:Math.max(Date.parse(a.manualAt)||0,Date.parse(a.retryAt)||0);
  const readLabel=(a,normal)=>retryNow(a)?L('Riprova ora'):retry(a)?L('Riprova'):normal;
  const reasons=new Map([
    ['rate',L('Limite di richieste raggiunto')],
    ['network',L('Connessione interrotta')],
    ['headers',L('La banca richiede altri dati per la lettura manuale')],
    ['action',L('Controlla le richieste nell’app della banca')],
    ['application',L('Verifica la configurazione di Enable Banking')],
    ['service',L('Servizio non disponibile')],
    ['data',L('Dati non verificati · Storico invariato')],
    ['unknown',L('Pausa precedente. Motivo non disponibile')]
  ]);
  const phases=new Map([
    ['application',L('Verifica dell’applicazione')],['balance',L('Lettura del saldo')],
    ['transactions',L('Lettura dei movimenti')],['validation',L('Controllo dei dati')]
  ]);
  const details=new Map([
    ['balance',L('Saldo non verificato')],['transactions',L('Movimenti non verificati')],
    ['history',L('Letture non coerenti')],['identity',L('Conto non verificato')],
    ['ambiguous',L('Corrispondenza incerta')],['missing',L('Dati mancanti')],['format',L('Formato inatteso')]
  ]);
  function readInfo(a,now=Date.now()){
    if(a.status==='unlinked')return {code:'unlinked',text:t('Collegamento sospeso','Connection paused')};
    const code=state(a);
    if(!retry(a))return {code,text:statusText[code]};
    if((code==='limited' || a.reason==='rate') && !(Date.parse(a.retryAt)>now))
      return {code:'waiting',text:pause(a)>now?L('Pausa della banca terminata'):L('Puoi riprovare ora')};
    if(a.id==='tasca' && code==='waiting' && !a.verified){
      if(validation(a))return {code,text:L('Consenso rinnovato. Prima lettura in attesa.')};
      if(!a.reason || a.reason==='unknown')return {code,first:true,text:L('Consenso ricevuto. Prima lettura da verificare.')};
    }
    if(validation(a))
      return {code,text:(details.get(a.detail) || L('Dati non verificati'))+L(' · Storico invariato')};
    const reason=reasons.get(code==='limited'?'rate':a.reason) || statusText[code];
    return {code,text:phases.has(a.phase)?phases.get(a.phase)+' · '+reason:reason};
  }
  function reading(id){
    const a=model.mode==='phone' && model.accounts?.find(x=>x.id===id);
    return a?readInfo(a):null;
  }

  // La pausa bancaria e il blocco del pulsante possono finire in momenti diversi.
  // Aggiorna soltanto le viste, anche se non è aperta Sincronizzazione.
  function scheduleWake(){
    if(wake)clearTimeout(wake);
    const now=Date.now();
    const next=Math.min(...(model.accounts || []).flatMap(a=>retryNow(a)?[]:[Date.parse(a.retryAt),pause(a)]).filter(t=>t>now));
    if(Number.isFinite(next) && typeof setTimeout==='function')wake=setTimeout(()=>{
      $('mobilePanel')?.update();
      window.onMobileMode?.(model.mode);
      scheduleWake();
    },Math.min(next-now+50,2147483647));
  }
  function readable(a){
    return a && !authorizing() && (state(a)==='ok' || retry(a));
  }
  function readBank(id){
    const a=find(id);
    if(!readable(a) || busy() || pause(a)>Date.now())return false;
    walletRead=id;
    const ok=send('refresh',{id});
    window.onMobileMode?.('phone');
    return ok;
  }
  window.retryValidationNow=()=>{
    if(busy() || authorizing() || (typeof pendingWallet!=='undefined' && pendingWallet))return false;
    const matches=list().filter(a=>a.id==='tasca' || a.retryValidation===true);
    if(matches.length!==1)return false;
    const a=matches[0];
    if(!a || !retryNow(a) || ![a.validUntil,a.manualAt,a.retryAt].every(x=>Date.parse(x)>Date.now()))return false;
    return readBank(a.id);
  };
  window.bankReadButton=id=>{
    const a=find(id);
    if(!a)return null;
    const until=pause(a), blocked=until>Date.now(), allowed=readable(a);
    const label=authorizing()?L('Completa autorizzazione'):!allowed?
      (a.status==='unlinked'?t('Ricollega','Reconnect'):L('Rinnova')):
      walletRead===id?L('Aggiornamento…'):blocked?
      (retry(a)?L('Riprova dal '):L('Aggiorna dal '))+threshold(until===Date.parse(a.retryAt)?a.retryAt:a.manualAt):
      readLabel(a,L('Aggiorna ora'));
    const b=button('walletRead',()=>allowed?readBank(id):showSync(),label);
    b.type='button';
    b.setAttribute('aria-label',label+' · '+title(a));
    b.disabled=busy() || (allowed && blocked);
    return b;
  };
  function panel(){
    const box=el('section'), status=el('p'), content=el('div','mobileBody');
    box.id='mobilePanel';
    box.dataset.mode='phone';
    box.setAttribute('aria-label',L('Sincronizzazione dei conti'));
    status.id='mobileStatus';
    status.setAttribute('role','status');
    box.append(status,content);
    let step=0, appId='', adding=false, search='', confirm='', candidateKey='';
    const choices=new Set();
    function control(id,text,action,cls='action'){
      const b=button(cls,()=>{if(box.isConnected && !b.disabled && !busy())action();},text);
      b.id='mobile'+id;
      b.type='button';
      return b;
    }
    const note=(it,en)=>el('p','',t(it,en));
    const secondary='action secondaryAction', link='mobileLink';
    const portal=()=>control('Portal',t('Apri Enable Banking','Open Enable Banking'),()=>send('portal'),secondary);
    const cancel=()=>control('Cancel',L('Annulla richiesta'),()=>send('cancel'),link);
    const links=()=>control('Links',L('Configura ritorno dal browser'),()=>send('links'),link);
    function card(kicker,name){
      const section=el('section','mobileCard');
      if(kicker)section.append(el('span','mobileKicker',kicker));
      section.append(el('h3','',name));
      return section;
    }
    function go(next){
      step=next;
      confirm='';
      box.update();
      const sheet=box.closest?.('.sheet');
      if(sheet)sheet.scrollTop=0;
    }
    function welcomeCard(){
      const section=card(t('FinMate personale','Personal FinMate'),t('Da dove vuoi iniziare?','Where would you like to start?'));
      section.classList.add('mobileWelcome');
      section.append(note('Usa il tuo account Enable Banking per leggere saldi e movimenti sul telefono. Collega solo conti tuoi. Puoi iniziare anche con un solo conto.','Use your own Enable Banking account to read balances and transactions on this phone. Link only your own accounts. One account is enough.'),
        control('Start',t('Collega la tua banca','Connect your bank'),()=>go(1)),
        control('Demo',t('Prova con dati di esempio','Try sample data'),()=>send('demo'),secondary),
        control('Skip',t('Continua senza banca','Continue without a bank'),()=>{
          welcomed=true;welcome=false;
          if(send('skip'))closeSheet();
        },link),
        note('Puoi configurare la banca più avanti da Sincronizzazione.','You can set up your bank later from Sync.'));
      return section;
    }
    function setup(){
      const section=card(t('Passaggio ','Step ')+step+' / 3',step===1?t('Registra FinMate a tuo nome','Register FinMate in your name'):t('Attiva il primo conto','Activate your first account'));
      section.id='mobileSetup';
      if(step===1){
        const valid=/^https:\/\/[\w.-]+\/[\w./-]+$/.test(model.redirect);
        const redirect=el('code','',valid?model.redirect:L('Non disponibile'));
        redirect.id='mobileRedirect';
        const copyRedirect=control('CopyRedirect',t('Copia indirizzo di ritorno','Copy redirect URL'),()=>send('redirect'),link);
        copyRedirect.disabled=!valid;
        section.append(
          note('Accedi o registrati nel portale Enable Banking. In Applications crea una nuova applicazione in Production per la sola lettura dei conti (AIS).','Sign in or register with Enable Banking. In Applications, create a Production application for read-only access to account information (AIS).'),
          portal(),
          note('Compila i campi del portale, inclusi descrizione, email e indirizzi delle pagine su privacy e termini di utilizzo.','Complete the portal form, including the description, email and URLs for the privacy policy and terms of use.'),
          note('Scegli di usare il tuo certificato e incolla quello generato qui. La chiave privata rimane su questo telefono.','Choose to use your own certificate and paste the one generated here. The private key stays on this phone.'),
          note('Per uso personale puoi consultare i documenti qui e copiarne i link locali. Si aprono su questo telefono con FinMate abilitata ad aprire i link supportati.','For personal use, read the documents here and copy their local links. They open on this phone with supported links enabled for FinMate.'),
          control('Privacy',t('Informativa sulla privacy','Privacy notice'),()=>send('privacy'),link),
          control('Terms',t('Condizioni di utilizzo','Terms of use'),()=>send('terms'),link),
          control('Certificate',L('Copia certificato pubblico'),()=>send('certificate'),secondary),
          note('Copia anche questo indirizzo nel campo Redirect URLs del portale.','Also copy this address into Redirect URLs in the portal.'),
          redirect,copyRedirect,
          note('Se cambi telefono o cancelli i dati dell’app, dovrai registrare il nuovo certificato e autorizzare di nuovo i conti.','If you change phones or clear app data, you will need to register a new certificate and authorize your accounts again.'),
          control('Continue',t('Ho creato l’applicazione','I created the application'),()=>go(2)));
      }else{
        const label=el('label','mobileField',L('ID applicazione Enable Banking')), app=el('input'), error=el('p');
        app.id='mobileAppId';
        app.value=appId;
        app.autocomplete='off';
        app.spellcheck=false;
        app.placeholder=L('UUID con i trattini');
        app.setAttribute('autocapitalize','none');
        app.setAttribute('aria-describedby','mobileError');
        error.id='mobileError';
        error.setAttribute('role','alert');
        app.oninput=()=>{appId=app.value;error.textContent='';app.removeAttribute('aria-invalid');};
        label.append(app);
        function verify(){
          appId=app.value.trim().toLowerCase();
          if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(appId)){
            error.textContent=L('Inserisci l’ID completo, con i trattini.');
            app.setAttribute('aria-invalid','true');
            app.focus();
            return;
          }
          send('configure',{appId});
        }
        section.append(
          note('Nel portale scegli “Activate by linking accounts”. Collega almeno un conto personale. Per aggiungerne altri usa “Link accounts”.','In the portal choose “Activate by linking accounts”. Link at least one of your own accounts. Use “Link accounts” to add others.'),
          portal(),
          note('Quando l’applicazione è attiva, incolla qui il suo Application ID. FinMate non chiede la password della banca né la chiave privata.','Once active, paste the Application ID here. FinMate never asks for your banking password or private key.'),
          label,error,control('Save',L('Verifica applicazione'),verify));
      }
      section.append(control('Back',L('Indietro'),()=>go(step-1),link));
      return section;
    }
    function pendingCard(){
      const section=card(t('Consenso','Consent'),t('Conferma con la tua banca','Confirm with your bank'));
      section.id='mobilePending';
      if(!model.demo)section.append(
        note('Completa l’accesso nel browser o nell’app della banca e torna qui. Se Android non apre FinMate, abilita il collegamento nelle impostazioni.','Finish signing in through your browser or banking app and come back here. If Android does not open FinMate, enable the link in settings.'),
        links(),
        note('Se compare una pagina non disponibile, copia l’intero indirizzo di ritorno e incollalo solo qui entro 15 minuti. Non condividerlo.','If the page cannot be reached, copy the full return URL and paste it here only, within 15 minutes. Keep it private.'),
        control('Return',L('Incolla link di ritorno'),()=>send('return'),secondary));
      section.append(cancel());
      return section;
    }
    function accountsToLink(){
      const rows=model.candidates;
      const key=JSON.stringify(rows);
      if(key!==candidateKey){choices.clear();candidateKey=key;}
      const section=card(t('Conti autorizzati','Authorized accounts'),t('Quali conti vuoi vedere?','Which accounts do you want to see?'));
      section.id='mobileCandidates';
      if(!rows.length){
        section.append(note('Nessun conto disponibile. Verifica di averlo collegato nel portale, poi ripeti l’autorizzazione.','No accounts available. Check the linked accounts in the portal and try authorizing again.'),cancel());
        return section;
      }
      const submit=control('Select',t('Conferma selezione','Confirm selection'),()=>{
        const indices=rows.filter(c=>choices.has(c.index)).map(c=>c.index);
        if(indices.length)send('select',{indices});
      });
      submit.disabled=!choices.size;
      section.append(note('Scegli uno o più conti. Conferma entro 15 minuti. Per i conti già presenti il consenso verrà rinnovato.','Select one or more accounts. Confirm within 15 minutes. Consent will be renewed for existing accounts.'));
      for(const row of rows){
        const label=el('label','mobileCandidate'), check=el('input'), name=el('span');
        check.type='checkbox';
        check.id='mobileChoice-'+row.index;
        check.checked=choices.has(row.index);
        check.onchange=()=>{
          if(check.checked)choices.add(row.index);
          else choices.delete(row.index);
          submit.disabled=!choices.size || busy();
        };
        name.append(el('b','',displayName(row)),
          el('small','',[row.bank && !row.name?.startsWith(row.bank)?row.bank:'',accountKind(row),row.existing?t('Già collegato','Already linked'):''].filter(Boolean).join(' · ')));
        label.append(check,name);
        section.append(label);
      }
      section.append(submit,cancel());
      if(!model.demo)section.append(note('Manca un conto? Verifica che sia in euro e collegato nel portale. Poi annulla e ripeti l’autorizzazione.','Missing an account? Check that it is in euros and linked in the portal. Then cancel and authorize again.'));
      return section;
    }
    function bankPicker(){
      const section=card(model.demo?t('Demo locale','Local demo'):t('Passaggio 3 / 3','Step 3 / 3'),t('Scegli una banca','Choose a bank'));
      section.id='mobileBanks';
      if(!model.demo){
        section.append(note('Usa “Link accounts” nel portale per ogni nuovo conto. Autorizza poi la lettura qui, anche se hai già confermato nel portale.','Use “Link accounts” in the portal for each new account. Then authorize access here, even if you already confirmed in the portal.'),portal());
        if(!['selected','verified'].includes(model.linkState)){
          section.append(note('Per tornare qui dopo il consenso, abilita l’apertura dei link supportati in Android e seleziona questo indirizzo.','To return here after authorization, enable opening supported links in Android and select this address.'),el('code','mobileDomain',/^https:\/\/([\w.-]+)\//.exec(model.redirect)?.[1] || L('Non disponibile')),links());
        }
      }
      if(!model.banks?.length){
        if(Array.isArray(model.banks))section.append(note('Nessuna banca disponibile per l’Italia. Riprova più tardi.','No banks available in Italy. Try again later.'));
        section.append(control('LoadBanks',t('Mostra banche italiane','Show Italian banks'),()=>send('banks')));
      }else{
        const searchField=el('label','mobileField',t('Cerca in Italia','Search in Italy')), input=el('input');
        input.id='mobileSearch';
        input.type='search';
        input.autocomplete='off';
        input.placeholder=t('Nome della banca','Bank name');
        input.value=search;
        searchField.append(input);
        const results=el('div','mobileResults');
        results.id='mobileResults';
        const clean=s=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
        function drawBanks(){
          search=input.value;
          const words=clean(search).split(/\s+/);
          const matches=model.banks.filter(name=>words.every(w=>clean(name).includes(w)));
          if(!matches.length){
            results.replaceChildren(note('Nessun istituto trovato. Prova il nome completo o verifica la copertura con Enable Banking.','No banks found. Try the full name or check coverage with Enable Banking.'));
            return;
          }
          results.replaceChildren(...matches.map((bank,i)=>{
            const b=control('Bank-'+i,bank,()=>send('auth',{bank}),'mobileBank');
            b.setAttribute('aria-label',L('Autorizza')+' · '+bank);
            return b;
          }));
        }
        input.oninput=drawBanks;
        drawBanks();
        section.append(searchField,results,control('Reload',t('Aggiorna elenco','Refresh list'),()=>send('banks'),link));
      }
      if(list().length)section.append(control('Back',t('Torna ai conti','Back to accounts'),()=>{adding=false;go(0);},link));
      return section;
    }
    function account(a){
      const row=el('section','mobileAccount'), info=el('div'), id=a.id;
      const actions=el('div','mobileActions'), {code,text}=readInfo(a);
      row.dataset.id=id;
      row.dataset.state=code;
      const name=el('b','',title(a));
      name.id='mobileName-'+id;
      info.id='mobileInfo-'+id;
      row.setAttribute('aria-labelledby',name.id);
      info.append(name);
      if(a.bank && !title(a).startsWith(a.bank))info.append(el('small','mobileState',a.bank+' · '+accountKind(a)));
      info.append(el('span','mobileState',text));
      row.append(badge(id),info);
      const dates=el('small','mobileDates');
      function line(key,label,value,warn=false){
        const item=el('span','mobile'+key+(warn?' mobileWait':''));
        item.id='mobile'+key+'-'+id;
        item.append(el('span','',label),el('b','',value));
        dates.append(item);
      }
      if(a.updatedAt)line('Last',L('Ultima lettura'),stamp(a.updatedAt));
      if(code!=='unlinked'){
        if(model.auto && code!=='expired' && a.nextAt){
          const renew=a.validUntil && when(a.nextAt)>=when(a.validUntil);
          line('Next',L('Tentativo automatico'),renew?L('Dopo il rinnovo'):threshold(a.nextAt));
        }
        if(a.validUntil)line('Expiry',L('Scadenza consenso'),stamp(a.validUntil),code==='expired' || !!renewal(a));
      }
      const until=pause(a);
      if(readable(a)){
        const read=control('Read-'+id,readLabel(a,L('Aggiorna')),()=>readBank(id),'mobileLink mobileRead');
        read.setAttribute('aria-label',read.textContent+' '+title(a));
        read.disabled=until>Date.now();
        read.setAttribute('aria-describedby',info.id);
        if(read.disabled){
          line('Wait',retry(a)?L('Riprova dal'):L('Aggiorna dal'),threshold(until===Date.parse(a.retryAt)?a.retryAt:a.manualAt),true);
          read.setAttribute('aria-describedby',info.id+' mobileWait-'+id);
        }
        actions.append(read);
      }
      const auth=control('Auth-'+id,code==='unlinked'?t('Ricollega','Reconnect'):L('Rinnova'),()=>send('auth',{id}),link);
      auth.setAttribute('aria-label',auth.textContent+' '+title(a));
      actions.append(auth);
      if(code!=='unlinked'){
        const off=control('Disconnect-'+id,t('Sospendi','Pause'),()=>{confirm=id;box.update();},link);
        off.setAttribute('aria-label',off.textContent+' · '+title(a));
        actions.append(off);
      }
      row.append(dates,actions);
      if(confirm===id){
        const check=el('div','mobileConfirm');
        check.append(note('Sospendere le letture di questo conto sul telefono? Lo storico resta disponibile.','Pause updates for this account on this phone? Its history will remain available.'));
        if(!model.demo)check.append(note('Il consenso in banca rimane attivo. Per revocarlo apri “Gestisci consensi” in fondo alla pagina.','Bank consent remains active. To revoke it, open “Manage consents” at the bottom of the page.'));
        check.append(control('ConfirmDisconnect-'+id,t('Sospendi le letture','Pause account updates'),()=>send('disconnect',{id}),'action danger'),
          control('CancelDisconnect-'+id,L('Annulla'),()=>{confirm='';box.update();},link));
        row.append(check);
      }
      return row;
    }
    function dashboard(){
      const section=el('section'), rows=el('div');
      rows.id='mobileAccounts';
      section.append(control('Add',t('Collega un’altra banca o un conto','Link another bank or account'),()=>{
        adding=true;search='';go(0);
        if(!model.banks?.length)send('banks');
      }));
      for(const row of list())rows.append(account(row));
      section.append(rows);
      if(!model.demo){
        const controls=card(t('Su questo telefono','On this phone'),t('Aggiornamenti automatici','Automatic updates'));
        controls.append(note('La frequenza delle letture dipende dalla banca e dalle impostazioni di Android.','Update frequency depends on your bank and Android settings.'),
          control('Schedule',model.auto?t('Disattiva aggiornamenti automatici','Turn off automatic updates'):L('Riattiva l’aggiornamento automatico'),()=>send('schedule',{enabled:!model.auto}),secondary),
          note('Per revocare il consenso presso la banca apri il portale di Enable Banking.','Open the Enable Banking portal to revoke consent with the bank.'),
          control('Consents',t('Gestisci consensi','Manage consents'),()=>send('portalConsents'),link));
        section.append(controls);
      }
      return section;
    }
    function demoBar(){
      const section=el('section','mobileDemo');
      section.append(el('b','',t('Demo con dati inventati','Demo with sample data')));
      if(confirm==='demo'){
        section.append(note('Uscire dalla demo? Le banche di prova saranno rimosse. I dati manuali resteranno sul telefono.','Exit demo? Sample banks will be removed. Manual data will stay on this phone.'),
          control('ConfirmExit',t('Esci e rimuovi le banche di prova','Exit and remove sample banks'),()=>send('exitDemo'),'action danger'),
          control('CancelExit',L('Annulla'),()=>{confirm='';box.update();},link));
      }else{
        section.append(note('Nessuna connessione alla banca.','No network connection to your bank.'));
        if(!authorizing())section.append(control('Exit',t('Esci dalla demo','Exit demo'),()=>{confirm='demo';box.update();},link));
      }
      return section;
    }
    box.lock=()=>{
      box.setAttribute('aria-busy','true');
      status.textContent=waiting();
      for(const tag of ['button','input'])for(const field of box.querySelectorAll(tag))field.disabled=true;
    };
    box.update=action=>{
      if(model.configured){step=0;appId='';}
      if(action==='exitDemo' || action==='select' && !selecting()){adding=false;step=0;search='';}
      if(action==='select' || action==='cancel' || action==='disconnect' || action==='exitDemo')confirm='';
      if(!selecting()){
        if(candidateKey && list().length)adding=false;
        choices.clear();candidateKey='';
      }
      status.textContent=waiting();
      box.setAttribute('aria-busy',String(busy()));
      content.replaceChildren();
      if(model.demo)content.append(demoBar());
      if(!loaded){
        if(!status.textContent)status.textContent=L('Verifica in corso…');
        content.append(control('Retry',L('Riprova'),()=>send('status'),secondary));
      }
      else if(selecting())content.append(accountsToLink());
      else if(model.pending)content.append(pendingCard());
      else if(!model.configured && !model.demo)content.append(step?setup():welcomeCard());
      else if(!list().length || adding)content.append(bankPicker());
      else content.append(dashboard());
      if(busy())box.lock();
      if(action && ['banks','auth','select','cancel','configure','demo','exitDemo'].includes(action)){
        const sheet=box.closest?.('.sheet');
        if(sheet)sheet.scrollTop=0;
      }
    };
    box.update();
    if(!loaded)queueMicrotask(()=>{if(!loaded && box.isConnected)send('status');});
    return box;
  }
  return {panel,reading,onReady,mode:()=>'phone',demo:()=>!!model.demo};
})();
