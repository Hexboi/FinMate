![FinMate · Conti, spese e budget](docs/images/banner.svg)

<p align="center">
  <a href="https://github.com/Hexboi/FinMate/releases/latest/download/FinMate.apk"><img src="docs/images/scarica-apk.svg" width="336" alt="Scarica l’APK di FinMate per Android"></a>
  <br>
  <strong>Android 8 o successivo</strong> · Uso personale gratuito · Collegamento bancario facoltativo
  <br>
  <a href="https://github.com/Hexboi/FinMate/releases">Versioni e impronte SHA-256</a> · <a href="docs/guida.md">Guida</a> · <a href="registration/privacy.txt">Privacy</a> · <a href="#licenza-e-attribuzione">Licenza</a>
</p>

**Quanto hai speso questo mese e quanto resta del budget?** Con FinMate puoi tenere insieme contanti, carte e conti correnti, dividere una spesa tra più categorie e confrontare mesi diversi. I dati restano sul tuo telefono. Puoi registrare i movimenti a mano anche offline oppure collegare i tuoi conti in sola lettura.

<p align="center">
  <a href="docs/finmate-demo.mp4"><img src="docs/finmate-demo.gif" width="320" alt="Dalla panoramica dei conti alla ricerca nei movimenti, ai budget e all’analisi delle spese"></a>
  <br>
  <a href="docs/finmate-demo.mp4?raw=true"><strong>Guarda la demo</strong></a> · MP4 · 22 secondi · Senza audio
</p>

## Da dove iniziare

1. Scarica **FinMate.apk** dalla [pagina delle versioni](https://github.com/Hexboi/FinMate/releases). Puoi confrontarne l’impronta con il valore in `SHA256SUMS.txt`. Apri l’APK sul telefono e segui le indicazioni di Android.
2. Scegli la **demo** per esplorare l’app con conti simulati. Se preferisci iniziare subito, crea il tuo primo movimento nel portafoglio **Contanti**, che parte da zero.
3. Per aggiungere una banca, apri **Sincronizzazione → Collega la tua banca**. Segui la [guida alla configurazione personale](docs/guida.md#configurazione-personale). Per la registrazione e l’autorizzazione serve una connessione a Internet.

FinMate è disponibile in italiano, inglese, spagnolo e francese. Per aggiornare l’app, installa la nuova versione sopra quella in uso. **Disinstallare l’app cancella l’archivio locale e la chiave di accesso bancario.**

## I tuoi conti, a colpo d’occhio

<p align="center">
  <a href="docs/images/home.png"><img src="docs/images/home.png" width="23%" alt="Riepilogo del saldo e scorciatoie"></a>
  <a href="docs/images/portafogli.png"><img src="docs/images/portafogli.png" width="23%" alt="Conti collegati e portafogli manuali"></a>
  <a href="docs/images/movimenti.png"><img src="docs/images/movimenti.png" width="23%" alt="Ricerca, filtri e movimenti divisi per data"></a>
  <a href="docs/images/analisi.png"><img src="docs/images/analisi.png" width="23%" alt="Confronto fra entrate e uscite annuali e mensili"></a>
</p>

Le schermate e il video mostrano l’interfaccia in una WebView simulata con dati di esempio. Tocca una schermata per ingrandirla.

| Se vuoi… | Puoi farlo così |
| --- | --- |
| Tenere separati i soldi per un viaggio | Crea un portafoglio manuale e trascinalo nella posizione che preferisci. |
| Dividere lo scontrino del supermercato | Assegna una quota alla spesa alimentare e un’altra ai prodotti per la casa. |
| Riordinare le categorie | Trascina la maniglia, oppure toccala e usa le frecce. Puoi anche spostare o unire le sottocategorie. |
| Controllare le spese del mese | Imposta un budget e confronta le uscite con i mesi precedenti in **Analisi**. |
| Riconoscere i trasferimenti | Controlla i possibili doppioni e collega i due movimenti di un giroconto fra i tuoi conti. |
| Aggiornare Investimenti TR | Imposta il capitale iniziale e registra il valore di mercato dei titoli. I nuovi giroconti confermati aggiornano la stima anche nello stesso giorno. |

## Banche, privacy e backup

- Ogni persona usa **la propria registrazione Enable Banking** e autorizza i propri conti presso la banca. Il telefono genera la chiave privata in Android Keystore. Per la registrazione si copia il solo certificato pubblico.
- FinMate cerca banche italiane con servizio di lettura per clienti privati. La disponibilità di conti e carte dipende dall’istituto. L’app legge saldi e movimenti contabilizzati in euro. Non dispone pagamenti, bonifici o ordini di investimento.
- Puoi sospendere la sincronizzazione sul dispositivo. Per revocare un’autorizzazione usa il [portale dei consensi](https://enablebanking.com/data-sharing-consents/).
- L’archivio è cifrato sul telefono. Il backup `.finmate` protetto da password conserva registrazioni manuali e impostazioni. **Non include chiavi, sessioni o l’intero storico bancario.** Su un nuovo telefono dovrai configurare un altro certificato e autorizzare nuovamente i conti.

Leggi l’[informativa sulla privacy](registration/privacy.txt), le [condizioni di utilizzo](registration/terms.txt) e la [guida ai collegamenti e ai giroconti](docs/guida.md).

## Compilazione e test

Servono Windows, PowerShell 7, JDK 21, Node.js 24 e Android SDK con Platform 36, Build Tools 35.0.0 e Platform Tools. Imposta `JAVA_HOME` e `ANDROID_HOME`. In alternativa puoi passare il percorso dell’SDK a ciascuno script con `-Sdk`.

```powershell
node --test
.\build-android.ps1 -CheckOnly
.\build-android.ps1
```

La prima compilazione firmata crea una chiave locale in `%LOCALAPPDATA%\FinMate\android-signing` e protegge la password con Windows DPAPI. Conserva la chiave per gli aggiornamenti. L’APK generato nella cartella principale contiene anche `LICENSE` e `NOTICE`. Una copia compilata con una chiave diversa va provata su un emulatore o un dispositivo separato.

### Prova su Android

Per la suite integrata installa anche Android Emulator e l’immagine di sistema Android 36 **default x86_64**. Attiva l’accelerazione hardware. Dalla radice del progetto esegui i due comandi in sequenza.

```powershell
.\tests\start-emulator.ps1
.\tests\run-android.ps1
```

La suite usa il pacchetto di test `it.finmate.checks` e tre istituti simulati. Controlla il primo avvio, i rinnovi, la demo, i movimenti, le categorie e la persistenza dopo il riavvio. Alla fine arresta l’emulatore con il comando indicato dallo script e rimuovi solo la cartella temporanea che ha creato.

## Licenza e attribuzione

FinMate è distribuita con la [PolyForm Noncommercial License 1.0.0](LICENSE). Puoi usarla gratuitamente a titolo personale e modificare il codice per scopi non commerciali. Il testo della licenza descrive gli usi consentiti.

Se ridistribuisci il software, anche in parte, includi il [testo della licenza](LICENSE) o il relativo [URL ufficiale](https://polyformproject.org/licenses/noncommercial/1.0.0) e conserva l’attribuzione indicata in [NOTICE](NOTICE).

```text
Required Notice: FinMate (it.finmate.app)
```

### Preparare una nuova versione

Allega alla release l’APK firmato come `FinMate.apk`, una copia con il numero di versione, lo ZIP dei sorgenti e `SHA256SUMS.txt`. Il pulsante di download punta all’ultima release stabile pubblicata.
