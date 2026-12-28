// Solo collegamenti locali. Le proposte non producono scritture fino alla conferma.
function linkActions(a,t,preferred) {
  const data=walletData;
  if (!data || !walletPort || !$('walletIssue').hidden) return [];
  const linked=Transfers.has(data,a.id,t);
  if (t.investment || t.valuation || (t.transfer==='matched' && !linked)) return [];
  if(linked && !Transfers.canUnlink(data,a.id,t))
    return [el('p','note',L('Riattiva il portafoglio archiviato per scollegare questo giroconto.'))];
  if(a.archived)return [];
  if (!linked && (!t.cents || !Number.isSafeInteger(t.cents) ||
      t.currency!=='EUR' || !t.date || !(a.manual?t.manualId:t.localId))) return [];

  const nodes=[];
  const stale=L('Il movimento collegato manca o non corrisponde più. Rimuovi il collegamento per verificare un altro abbinamento.');
  if (t.staleLink) nodes.push(el('p','note renew',stale));
  if(preferred && !linked){choose();return [];}
  const action=button('action secondaryAction',()=>linked?confirmLink():choose(),
    linked?L('Scollega giroconto'):L('Collega giroconto'));
  action.id=linked?'unlinkTransfer':'linkTransfer';
  action.disabled=privateMode;
  nodes.push(action);
  if (privateMode) nodes.push(el('p','note',L('Mostra gli importi per gestire i giroconti.')));
  return nodes;

  function entry(id,tx,onPick) {
    const desc=el('span'), value=el('span','cash');
    desc.append(el('strong','',txName(tx)),el('small','',labels[id]+' · '+day(tx.date)));
    money(value,tx,true);
    const row=onPick?button('tx',onPick):el('div','tx');
    row.append(badge(id),desc,value);
    return row;
  }

  // Una nuova sincronizzazione può cambiare entrambe le righe durante la scelta.
  function current(id,ref) {
    const account=accounts.find(x=>x.id===id);
    const key=account?.manual?'manualId':'localId';
    const tx=account?.transactions?.find(row=>row[key]===ref[key] &&
      ['date','title','cents','currency','transfer','peer','linked','staleLink'].every(k=>row[k]===ref[k]));
    if (!tx || !ref[key] || (!account.manual && !$('bankIssue').hidden)) throw Error();
    return tx;
  }

  function cancel() {
    const b=button('action secondaryAction',closeSheet,L('Annulla'));
    b.id='linkCancel';
    return b;
  }

  function choose() {
    if (privateMode || !walletPort || data!==walletData) return;
    const source=el('div','block'), list=el('div','block'), create=el('div');
    list.id='linkCandidates';
    create.id='linkCreate';
    source.append(entry(a.id,t));
    const choices=Transfers.candidates(data,accounts,a.id,t).filter(p=>!preferred || p.a.id===preferred);
    const body=[source];
    if(preferred)body.push(pair(t.cents<0?L('Verso'):L('Da'),labels[preferred]));
    if (choices.length) {
      body.push(el('h3','group',L('Movimenti compatibili')),list);
      for (const {a:peer,t:tx} of choices) {
        const b=entry(peer.id,tx,()=>confirmLink(peer.id,tx));
        b.dataset.peer=peer.id;
        list.append(b);
      }
    }
    if (!a.manual) {
      for (const id of Manual.ids(data)) {
        if (preferred && id!==preferred || !Transfers.canCreate(data,accounts,a.id,t,id)) continue;
        const b=button('action secondaryAction',()=>confirmLink(id),
          (t.cents<0?L('Crea entrata in '):L('Crea uscita da '))+labels[id]);
        b.dataset.wallet=id;
        create.append(b);
      }
      if (create.children.length) body.push(el('h3','group',L('Manca il movimento nel portafoglio?')),create);
    }
    if(!choices.length && !create.children.length)body.push(el('p','note',L('Nessun movimento opposto dello stesso importo entro 7 giorni.')));
    const panel=el('div','entryForm');
    panel.append(...body,cancel());
    openSheet(L('Collega giroconto'),panel);
  }

  function confirmLink(id,peer) {
    if (privateMode || !walletPort || data!==walletData) return;
    const rows=el('div','block'), error=el('div');
    error.id='entryError';
    error.setAttribute('role','alert');
    rows.append(entry(a.id,t));
    const body=[rows];
    if (linked) {
      if (t.staleLink) body.push(el('p','note renew',stale));
      else if (t.peer) body.push(pair(L('Conto collegato'),labels[t.peer]));
      body.push(el('p','note',L('Rimuovi solo il collegamento. Movimenti e saldi resteranno invariati.')));
    } else {
      rows.append(entry(id,peer || {title:L('Nuovo movimento manuale'),date:t.date,cents:-t.cents,currency:'EUR'}));
      if (!peer) body.push(el('p','note renew',L('Verrà registrato un nuovo movimento in ')+labels[id]+L('. Il saldo manuale ')+
        (t.cents<0?L('aumenterà'):L('diminuirà'))+L(' di ')+number.format(Math.abs(t.cents)/100)+L(' €. Il saldo bancario resterà invariato.')));
      body.push(pair(L('Totale netto del giroconto'),L('0,00 €')),
        el('p','note',L('Solo registrazione contabile. Nessun pagamento.')));
    }
    const save=button(linked?'action danger':'action',()=>{
      if (pendingWallet || privateMode || !walletPort) return;
      try {
        if (data!==walletData || !$('walletIssue').hidden) throw Error();
        const tx=current(a.id,t);
        const next=linked?Transfers.unlink(data,a.id,tx):
          peer?Transfers.link(data,accounts,a.id,tx,id,current(id,peer)):
          Transfers.counterpart(data,accounts,a.id,tx,id);
        persist(next,linked?L('Giroconto scollegato'):L('Giroconto collegato'));
      } catch {
        error.textContent=L('Verifica i movimenti aggiornati. Chiudi il pannello e riprova.');
      }
    },linked?L('Conferma scollegamento'):L('Conferma collegamento'));
    save.id=linked?'unlinkConfirm':'linkConfirm';
    openSheet(linked?L('Scollegare il giroconto?'):L('Conferma giroconto'),...body,error,save,cancel());
  }
}
