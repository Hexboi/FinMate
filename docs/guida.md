# Guida a FinMate per Android

[Torna alla panoramica](../README.md)

## Configurazione personale

1. Apri **Sincronizzazione → Collega la tua banca**. L'app genera la chiave privata in Android Keystore quando richiedi il certificato pubblico. La chiave privata non lascia il telefono.
2. In Android, nelle impostazioni di apertura dei link di FinMate, seleziona `finmate.invalid`. Serve per il ritorno dal consenso e per consultare i documenti locali.
3. Nel [pannello Enable Banking](https://enablebanking.com/cp/applications) scegli **Production** e l’importazione di un certificato pubblico generato sul telefono. Inserisci il nome FinMate, una descrizione dell’uso individuale di sola lettura e il tuo recapito. Incolla il certificato da **Copia certificato pubblico**. Usa l'indirizzo di ritorno esatto `https://finmate.invalid/auth_redirect`.
4. L’[informativa](../registration/privacy.txt) e le [condizioni](../registration/terms.txt) sono incluse nell’APK. I due link locali `https://finmate.invalid/privacy` e `https://finmate.invalid/terms` aprono i documenti su Android se associati a FinMate. Sono riservati all’uso personale su questo dispositivo e non sono siti web pubblici. Nel primo passaggio della configurazione puoi leggere e copiare i link. La modalità limitata ai propri conti è descritta nelle [FAQ di Enable Banking](https://enablebanking.com/docs/faq/).
5. Seleziona **Activate by linking accounts** nel pannello, scegli paese, banca e profilo personale. Autorizza solo i tuoi rapporti. Per le banche successive usa **Link accounts** sulla stessa registrazione. Il [collegamento nel portale](https://enablebanking.com/docs/api/linked-accounts/) abilita i conti utilizzabili con questa specifica registrazione.
6. In FinMate tocca **Ho creato l’applicazione**, incolla l’ID che trovi nel portale e seleziona **Verifica applicazione**. Se desideri usare un PC per trasferire il certificato pubblico e l'ID, segui la [procedura USB facoltativa](../registration/README.md).
7. Tocca **Mostra banche italiane**, cerca la banca, concedi la lettura di saldi e movimenti sul sito del fornitore e della banca, poi scegli il conto e **Conferma selezione**. In caso di pagina non raggiungibile, copia l’intero indirizzo finale e usa **Incolla link di ritorno** soltanto nell’app entro 15 minuti. Non condividere il link con nessuno.
8. Confronta saldo e movimenti contabilizzati con la banca. Usa **Collega un’altra banca o un conto** per ogni altro istituto. Se compaiono più carte, scegli quella corretta tramite le cifre mascherate. Non sommare due volte lo stesso rapporto.

La banca può richiedere nuovamente l’autenticazione tra i passaggi 5 e 7. Presso alcuni istituti un nuovo consenso può invalidarne uno precedente. Per ulteriori dettagli consulta le [specificità italiane](https://enablebanking.com/docs/markets/it/).

## Portafogli e categorie

In **Gestione portafogli**, trascina la maniglia accanto a una riga oppure toccala e usa le frecce. Tocca il nome per aprire i dettagli. I conti collegati, i portafogli manuali attivi e quelli archiviati mantengono ordini separati. La scelta viene salvata al rilascio, anche nel backup delle impostazioni.

In **Categorie** trascina la maniglia a sei punti per riordinare le categorie nella scheda **Attive** o **Archiviate**. Puoi anche toccare la maniglia e usare le frecce. Tocca il nome di una categoria per riordinare le sue sottocategorie. Le voci di terzo livello seguono la sottocategoria a cui appartengono e puoi riordinarle al suo interno.

FinMate salva l’ordine sul dispositivo e lo include nel backup cifrato. Ritrovi lo stesso ordine quando assegni una categoria ai movimenti. Il trascinamento mantiene invariati i collegamenti tra le voci.

Per cambiare categoria, apri la sottocategoria e tocca **Sposta in un’altra categoria**. Scegli la destinazione e controlla il percorso in anteprima prima di confermare.

- **Sposta** conserva la sottocategoria e le eventuali sottovoci. Se scegli una singola voce di terzo livello, diventa una sottocategoria diretta della destinazione.
- **Unisci** elimina la sottocategoria e assegna i suoi movimenti alla categoria principale scelta. Le eventuali sottovoci diventano sottocategorie dirette. L’unione è definitiva e vale anche per lo storico.

Le assegnazioni di movimenti e quote, le regole e i filtri salvati seguono le voci spostate. I limiti dei budget restano associati alle categorie principali. Se esiste già una voce omonima nello stesso percorso, rinominala prima di spostarla.

FinMate include 9 categorie principali, 22 sottocategorie e 16 voci di terzo livello. Ristorante è una categoria principale. Le modifiche successive restano sul singolo dispositivo. Salva un backup per ritrovarle quando cambi telefono.

Per aggiornare FinMate, installa la nuova versione sopra quella in uso. Il catalogo iniziale si applica solo ai nuovi archivi. Le categorie che hai personalizzato mantengono il loro ordine.

## Giroconti tra Trade Republic e Investimenti TR

In **Gestione portafogli → Investimenti TR**, rendi visibili gli importi. Puoi creare il portafoglio a zero oppure impostare il **capitale iniziale**. Inserisci il valore che avevi già investito prima dei movimenti che registri in FinMate. Escludi la liquidità del conto Trade Republic e i versamenti che l’app conteggia già.

- Un **versamento** confermato o riconosciuto da una regola mensile aumenta il portafoglio titoli. Un **disinvestimento** lo riduce. L’app usa il saldo del conto ricevuto dalla banca. Un addebito ancora da verificare resta fuori dai titoli finché non lo confermi.
- Con **Aggiorna valore di mercato** inserisci il valore complessivo dei soli titoli, anche se è diminuito. Per oggi, la valutazione comprende i movimenti già presenti nel portafoglio quando apri la schermata. I nuovi giroconti dello stesso giorno si aggiungono o si sottraggono una sola volta. Se il valore che leggi in banca include già una rata, confermala in FinMate prima di salvare la valutazione.
- Una valutazione sostituisce la stima di quella data. La rettifica cambia il patrimonio e lascia invariati entrate, uscite e budget. Per una data passata si usa la chiusura della giornata. Le valutazioni salvate prima di questo aggiornamento restano valutazioni di fine giornata, anche se le hai registrate oggi. Se hai già corretto la stima, mantieni il valore salvato.
- Quando esiste una valutazione, cambiare il capitale iniziale aggiorna lo storico precedente alla prima valutazione. Per correggere il saldo di oggi, usa il valore di mercato.

Per esempio, parti da 100 € di capitale. I titoli salgono a 110 € e registri questo valore. Un giroconto di 10 € porta la stima a 120 €. Se il mercato scende a 115 €, inserisci 115 €. Alla sincronizzazione successiva il medesimo giroconto non verrà sommato di nuovo.

In **Movimenti → Tutti i conti** ciascun giroconto confermato tra il conto Trade Republic e il suo portafoglio titoli compare una volta, con la direzione indicata dalla freccia e l’importo senza segno. Apri la riga per vedere il movimento bancario originale. Filtrando per un conto vedi l’importo con il segno relativo a quel conto.

Per i versamenti e disinvestimenti FinMate usa il riferimento della singola operazione. Per i giroconti collegati manualmente usa i due riferimenti salvati e mostra la data bancaria nella lista generale. La ricerca considera entrambe le descrizioni. Operazioni distinte dello stesso importo, valutazioni e collegamenti da verificare restano separati. La modifica riguarda la visualizzazione e si applica anche allo storico.

## Funzionamento

- Il catalogo è quello delle banche italiane con servizio AIS per clienti privati. La compatibilità di ogni conto e carta dipende dai formati restituiti dall’istituto. La lettura riguarda importi in euro e movimenti contabilizzati in una finestra di 30 giorni. Lo storico letto viene mantenuto nell’archivio cifrato.
- La sincronizzazione automatica si attiva con la prima selezione di un conto reale. I controlli periodici seguono le disponibilità di Android e i limiti dell’istituto. L’aggiornamento giornaliero parte dal primo controllo utile dopo le 08:00 locali. Non occorre il PC.
- **Sospendi** ferma la lettura sul telefono e conserva lo storico. **Rinnova** permette di ricollegare il rapporto. Per revocare i consensi remoti usa il [portale dei consensi](https://enablebanking.com/data-sharing-consents/).
- I backup cifrati `.finmate` contengono impostazioni e registrazioni manuali. Non trasferiscono le chiavi, le sessioni né l’intero registro bancario. Dopo una disinstallazione o cambio di telefono occorrono un nuovo certificato e nuove autorizzazioni.
