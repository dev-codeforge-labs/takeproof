# Guida utente di Takeproof

## Panoramica

Takeproof esegue le suite di test Playwright esistenti sul computer locale e trasforma i risultati in evidenze pronte per i ticket: screenshot, video MP4 H.264 compatti, diagnosi degli errori in linguaggio chiaro e riepiloghi HTML autonomi che si aprono direttamente da disco senza richieste di rete esterne.

Takeproof opera localmente dalla riga di comando o tramite un'interfaccia web locale in ascolto esclusivamente su `127.0.0.1`. Non modifica mai i file del progetto di destinazione durante la generazione delle evidenze, non richiede né memorizza mai password e non applica alcuna riparazione di selettore senza l'approvazione esplicita di una persona sulla modifica esatta.

## Installazione

Prerequisiti:

- Node.js `22.22.3+`, `24.15.0+` o `26+`.
- Un progetto Playwright esistente (`@playwright/test` `1.50.0` o successivo per evidenze e diagnosi; `1.60.0` o successivo con `locator.normalize()` per la riparazione dei selettori) con le proprie dipendenze e i browser installati.

Installare globalmente l'archivio pacchettizzato e verificare il comando:

```bash
npm install -g ./dist/takeproof-0.1.0.tgz
takeproof --version
takeproof --help
```

Takeproof dichiara `ffmpeg-static` come dipendenza opzionale per la compressione MP4 H.264. Dietro un proxy aziendale o in un ambiente offline, installare senza dipendenze opzionali e rendere disponibile un binario `ffmpeg` con supporto H.264 in `PATH`, tramite `--ffmpeg` oppure nelle Impostazioni:

```bash
npm install -g --omit=optional ./dist/takeproof-0.1.0.tgz
```

Se non è disponibile alcun binario `ffmpeg` con supporto H.264, Takeproof continua a funzionare normalmente e consegna i video registrati in formato `.webm` con l'avviso esplicito `webm-fallback`.

## Generazione delle evidenze

Takeproof cerca `playwright.config.*` risalendo da `--tests` (oppure utilizza `--config`) e risolve `@playwright/test` dal progetto di destinazione. Esegue i test con un file di configurazione temporaneo accanto all'originale, lo rimuove al termine o in caso di annullamento e mantiene la cartella di lavoro di Playwright separata sia dal progetto di destinazione sia dalla cartella di consegna.

Elencare i test corrispondenti senza avviare il browser, generare le evidenze per l'intera suite oppure filtrare per ticket e dimensione massima del video:

```bash
takeproof list --tests ./tests
takeproof generate --tests ./tests --output ./evidence
takeproof generate --tests ./tests --output ./evidence --ticket TMA-101 --max-size 10
```

Comportamento della cartella di consegna:

- Gli identificativi di ticket vengono estratti prima dai tag del test, altrimenti dal titolo completo tramite il pattern del ticket (`[A-Z][A-Z0-9]+-\d+` per impostazione predefinita). I test privi di ticket sono pubblicati in `no-ticket/`.
- Ogni cartella di ticket contiene `summary.html` e una sottocartella per ogni test superato con `evidence.json`, screenshot PNG ordinati (`01-...png`, `99-final.png`) e `video.mp4` (1280x720, 12 fotogrammi al secondo, H.264 CRF 30 per impostazione predefinita).
- I test falliti vengono collocati esclusivamente sotto `<ticket>/_failed/` e non vengono mai mescolati alle evidenze superate né inclusi nel file ZIP del ticket.
- Se un test che disponeva di evidenze superate fallisce in un'esecuzione successiva, le evidenze precedenti vengono spostate in `<ticket>/_previous/`.
- `takeproof generate` non ripara mai i selettori, non riprova con un altro selettore e non nasconde gli errori.

## Limiti di acquisizione e segnalazione trasparente

Takeproof riporta esclusivamente ciò che è stato osservato e dichiara in modo esplicito ogni limite:

- **Rilevamento degli screenshot:** Takeproof raccoglie lo screenshot finale automatico a pagina intera, le immagini allegate tramite `testInfo.attach(...)` e i file PNG scritti all'interno di `testInfo.outputPath(...)`. Le immagini salvate in percorsi arbitrari fuori dalla cartella di output del test non possono essere rilevate.
- **Contesti browser personalizzati:** Se un test crea un proprio contesto con `browser.newContext()`, Playwright non registra automaticamente il video per quel contesto. Takeproof lo segnala esplicitamente nella console e in `summary.html`.
- **Ritentativo e asserzioni:** I test superati solo dopo un ritentativo e i test privi di asserzioni registrate vengono indicati con avvisi espliciti nella console e in `summary.html`.
- **Test saltati e fallimento atteso:** I test con stato saltato e quelli contrassegnati come fallimento atteso sono conteggiati nel riepilogo e nella console e non producono cartelle di evidenze superate.
- **Diagnosi degli errori:** Ogni errore viene classificato (`not-found`, `ambiguous`, `not-visible`, `disabled`, `covered`, `unstable`, `assertion`, `navigation`, `session`, `timeout`, `browser`, `code` o `unknown`) con una spiegazione chiara, un prossimo passo suggerito e il messaggio originale di Playwright. Gli errori non riconosciuti vengono segnalati come `unknown` senza ipotizzare la causa.

## Sessioni autenticate

Takeproof non richiede, non legge e non memorizza mai password. L'utente effettua invece l'accesso manualmente in una finestra visibile del browser e Takeproof salva lo stato risultante (cookie, `localStorage`, `IndexedDB` e `sessionStorage`) in una sessione con nome:

```bash
takeproof session login --tests ./tests --name admin --url https://app.example.com/login
takeproof session list
takeproof session check admin --tests ./tests
takeproof generate --tests ./tests --output ./evidence --session admin
takeproof session delete admin
```

Regole essenziali di sicurezza e ciclo di vita:

- I file di sessione sono archiviati fuori da qualsiasi progetto di destinazione con permessi di sistema riservati al solo utente corrente e scadono automaticamente (12 ore per impostazione predefinita).
- Chiunque disponga dell'accesso a un file di sessione può operare con quell'account autenticato fino alla scadenza o alla revoca della sessione. Eliminare le sessioni al termine dell'uso e non copiarle mai in un repository.
- `session list` visualizza esclusivamente i metadati (nome, progetto, origine, data di creazione e scadenza) e non espone mai token o cookie.
- Quando si esegue con `--session`, Takeproof verifica la sessione prima dell'avvio, controlla che l'origine della sessione corrisponda all'origine di destinazione, salta i progetti di dipendenza di accesso di Playwright e diagnostica i reindirizzamenti all'URL di accesso come `session`.

## Interfaccia web locale

Avviare l'interfaccia web locale per selezionare progetti, gestire sessioni, filtrare ed eseguire test, consultare gallerie di evidenze e video, esaminare la diagnosi degli errori, valutare proposte di riparazione e modificare le impostazioni dal browser:

```bash
takeproof web
takeproof web --port 4300 --no-open
```

Note di sicurezza e funzionamento:

- Il server rimane in ascolto solo su `127.0.0.1` e stampa nel terminale un URL con token monouso. L'apertura di tale URL scambia il token una sola volta con un cookie `HttpOnly` e `SameSite=Strict`.
- L'interfaccia non effettua richieste di rete al di fuori di `127.0.0.1`.
- È consentita una sola esecuzione o riparazione attiva alla volta. Ricaricare la pagina ripristina l'avanzamento in tempo reale e l'annullamento arresta l'esecuzione senza pubblicare evidenze parziali.
- L'archivio ZIP scaricabile contiene esclusivamente evidenze superate e `summary.html`, escludendo `_failed` e `_previous`.

## Riparazione dei selettori

La riparazione dei selettori è strettamente facoltativa e separata da `generate`. Per salvare le impronte degli elementi dai test superati al primo tentativo, eseguire con `--learn`. Quando i selettori falliscono in seguito con `not-found` o `ambiguous`, eseguire `repair` per ispezionare i candidati, provarli in memoria ed esaminare le proposte:

```bash
takeproof generate --tests ./tests --output ./evidence --learn
takeproof repair --tests ./tests --ticket TMA-101
takeproof repair --list
takeproof repair --apply <proposal-id>
takeproof repair --discard <proposal-id>
```

Regole di sicurezza applicate da `repair`:

- I candidati sono provati in memoria senza modificare alcun file e devono superare 3 esecuzioni complete consecutive del test.
- I nomi di candidati che indicano azioni critiche (come eliminare, pagare, inviare, firmare o annullare) e i candidati con bassa affidabilità richiedono una conferma esplicita prima della prova.
- La riparazione modifica esclusivamente un'espressione di localizzatore letterale su radice di pagina; non modifica mai asserzioni, dati di test, tempi di attesa o ordine dei passaggi e mostra un avviso evidente quando lo stesso localizzatore è usato anche in un'asserzione.
- Ogni proposta viene approvata singolarmente; non esiste alcun pulsante per accettare tutte le proposte. Dopo l'applicazione di una proposta, Takeproof esegue tutti i test interessati e ripristina automaticamente il file originale se uno di essi fallisce.
- Se non viene trovato alcun elemento corrispondente, Takeproof segnala che ciò può indicare una modifica reale o un difetto nell'applicazione.

## Lingue e impostazioni

Takeproof supporta sei lingue nella riga di comando, nell'interfaccia web e nei riepiloghi delle evidenze: inglese (`en`), spagnolo (`es`), francese (`fr`), tedesco (`de`), italiano (`it`) e portoghese europeo (`pt`).

La lingua viene scelta in questo ordine: `--lang`, Impostazioni salvate, lingua del sistema operativo o del browser e infine `en`. Utilizzare `--evidence-lang` per scegliere separatamente la lingua di `summary.html`. I nomi delle opzioni, l'output `--json`, i codici di uscita (`0` superati, `1` fallimento del test o riparazione non disponibile, `2` errore di utilizzo, configurazione o sessione, `3` errore interno, `130` annullata) e i messaggi originali di Playwright non vengono tradotti:

```bash
takeproof generate --tests ./tests --output ./evidence --lang en --evidence-lang en
takeproof generate --tests ./tests --output ./evidence --ffmpeg /path/to/ffmpeg --json
```

Le Impostazioni salvate (modificabili nell'interfaccia web o nel file delle impostazioni utente) includono la lingua dell'interfaccia, la lingua del riepilogo evidenze, il pattern del ticket, il rallentamento (`300` ms predefiniti), le dimensioni della viewport (`1280x720`), il CRF video (`30`), la dimensione massima del video, il percorso personalizzato di `ffmpeg`, il canale browser predefinito, la porta del server locale (`4300`, attiva dal riavvio successivo) e la durata della sessione (`12` ore). Le opzioni da riga di comando hanno sempre precedenza sulle Impostazioni salvate per quella esecuzione.
