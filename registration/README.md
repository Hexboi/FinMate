# FinMate · Registrazione personale

Alla prima apertura FinMate non ha conti collegati. Puoi usarla con i portafogli manuali o configurare l’accesso in sola lettura ai tuoi conti. La configurazione e gli aggiornamenti bancari funzionano dal telefono. Il PC è facoltativo.

## Dal telefono

1. Apri **Sincronizzazione → Collega la tua banca** in FinMate. Usa **Copia certificato pubblico**. La chiave privata rimane sul telefono.
2. Entra nel [pannello Enable Banking](https://enablebanking.com/cp/applications) con il tuo account personale. Registra la tua applicazione in **Production** per il servizio di lettura **AIS**. Usa il certificato pubblico di questa installazione e l’indirizzo di ritorno `https://finmate.invalid/auth_redirect`.
3. Scegli **Activate by linking accounts** per collegare almeno un tuo conto nel pannello. Per aggiungere altri conti usa **Link accounts**.
4. Copia l’**Application ID** in FinMate e verifica l’applicazione. Scegli l’istituto, autorizza la lettura presso la banca e conferma i conti da visualizzare. Questa autorizzazione è separata dall’attivazione nel pannello.

Se il browser non torna in FinMate, segui la procedura di ritorno indicata nell’app. Incolla il link completo solo in FinMate entro 15 minuti. Non inserirlo nelle pagine USB e non condividerlo.

## Dal PC, se preferisci

Per i comandi seguenti usa Node.js 24 da questa cartella. Per il trasferimento USB servono anche Android Platform Tools e un telefono collegato e autorizzato. Avvia un comando alla volta. Puoi interromperlo con Ctrl+C.

### Consultare i documenti locali

```powershell
node local.mjs
```

Durante l’esecuzione, [informativa](http://127.0.0.1:48973/privacy) e [condizioni](http://127.0.0.1:48973/terms) sono consultabili sul PC. Sono indirizzi locali, accessibili solo sul dispositivo che esegue il comando. I testi sono disponibili anche come [privacy.txt](privacy.txt) e [terms.txt](terms.txt).

### Trasferire il certificato pubblico dal telefono al PC

```powershell
node local.mjs "percorso-ad-adb.exe" "seriale-USB"
```

Incolla nel modulo sul telefono solo il certificato pubblico generato dalla tua installazione di FinMate. Apri sul PC l’indirizzo monouso indicato nel terminale e copia il certificato nel pannello Enable Banking. Il programma conserva il certificato in memoria fino al primo prelievo o alla chiusura.

### Trasferire l’ID applicazione dal PC al telefono

```powershell
node local.mjs "percorso-ad-adb.exe" "seriale-USB" "ID-applicazione"
```

Sostituisci l’ultimo argomento con l’Application ID in formato UUID. Sul telefono si apre una pagina di sola lettura per copiarlo. Non inserire password, chiavi private o codici di accesso nei comandi o nei moduli.

Dopo l’avvio aspetta la conferma che il browser abbia richiesto la pagina. Se sul telefono non compare il modulo, sblocca il dispositivo e controlla il browser. Se hai Firefox per Android, puoi interrompere il comando con Ctrl+C e ripeterlo aggiungendo `--firefox` in fondo. Il PC conferma la consegna della pagina, mentre la copia dell'ID avviene solo premendo il pulsante sul telefono.

Le due modalità USB usano la porta locale 48973 su entrambi i dispositivi. Si chiudono dopo 15 minuti o, per il certificato, un minuto dopo il prelievo. Se il collegamento è interrotto bruscamente, controlla con `adb -s "seriale-USB" reverse --list`. Rimuovi soltanto l’eventuale inoltro creato per questa sessione con `adb -s "seriale-USB" reverse --remove tcp:48973`.

## Cambio di telefono

Il backup protetto da password `.finmate` conserva i dati manuali e le impostazioni. Non trasferisce chiave privata, sessioni o storico bancario completo. Sul nuovo telefono configura il certificato della nuova installazione e autorizza nuovamente i conti.
