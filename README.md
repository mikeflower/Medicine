# Le mie medicine

App per il cellulare, semplice e a caratteri grandi, che aiuta le persone anziane a:

- **prendere le medicine all'orario giusto**: allarme a schermo intero con suono, voce che legge il nome della medicina, vibrazione e notifica; pulsanti "L'ho presa", "Ricordamelo tra 10 minuti", "Oggi non la prendo". Nella web app si può anche **rispondere a voce** ("presa" oppure "dopo");
- **inserire una medicina in 3 modi**:
  - **a voce o scrivendo**: es. *"Ramipril 5 mg mezza compressa mattina e sera, ne ho 28"*; l'app capisce da sola nome, dose, orari, giorni, note e scorte;
  - **foto della scatola**: legge le scritte e il codice AIC e propone la medicina giusta;
  - **codice AIC** (9 cifre sulla scatola) o **codice a barre** inquadrato con la fotocamera;

  In tutti i casi controlla il nome nella **banca dati ufficiale AIFA** (dosaggio, forma, numero di compresse nella confezione, se serve la ricetta);
- **gestire le scorte**: tiene il conto delle compresse rimaste (scala da sola a ogni "presa"), calcola per quanti giorni bastano e avvisa **"Da ordinare"** quando ne restano per meno di 7 giorni (valore modificabile). La lista si manda con un tocco via WhatsApp o SMS a un familiare o alla farmacia.

## Altre funzioni

- **App Android (APK)** con **allarmi veri**: suonano anche ad app chiusa e a telefono bloccato.
- **Avviso al familiare**: se una medicina non viene segnata come presa entro 15, 30, 60 o 120 minuti, il familiare riceve un avviso sul suo telefono tramite l'app gratuita **ntfy**. Gli avvisi sono programmati in anticipo, quindi arrivano anche se il telefono dell'anziano è spento. Arriva un avviso anche se l'app non viene aperta per più di un giorno.
- **Modalità semplice con PIN**: l'anziano vede solo "Oggi", "Scorte" e "Diario". Per aggiungere, cambiare o cancellare le medicine serve il PIN del familiare (dopo, le modifiche restano aperte 10 minuti).
- **Diario**: per ogni giorno, quali medicine sono state prese e a che ora, con la percentuale degli ultimi 7 e 30 giorni. Il **resoconto per il medico** si stampa, si salva in PDF o si manda via WhatsApp.
- **Ricette e scadenze**: l'app sa quali medicine richiedono la ricetta e ricorda di chiederla al medico qualche giorno prima che finiscano (il messaggio al medico è già pronto). Il codice **NRE** della ricetta si salva sulla medicina. Avvisa anche quando una confezione sta per scadere.
- **Più persone sullo stesso telefono** (es. nonno e nonna): ogni medicina ha il nome e il colore della persona, e l'allarme dice per chi è.
- **Misure**: pressione, glicemia, peso, temperatura e ossigeno, con promemoria all'orario scelto, grafico dell'andamento ed elenco dei valori (anche nel resoconto per il medico).

E poi: testo "Grande" o "Molto grande", foto della scatola per riconoscerla, colore della pillola, giorni della settimana, terapie a tempo ("fino al…"), link al foglietto illustrativo AIFA, copia di sicurezza dei dati, schermo sempre acceso (per tenerlo sul comodino).

I dati restano **solo sul telefono**. Serve internet solo per cercare le medicine nella banca dati AIFA, per leggere le foto e, se attivo, per l'avviso al familiare.

> L'app è un promemoria e non sostituisce il medico o il farmacista.

## Installare l'app Android (consigliato)

L'APK viene creato da solo da GitHub a ogni modifica del progetto. Questo link scarica sempre l'ultima versione:
**https://github.com/mikeflower/Medicine/releases/latest/download/LeMieMedicine.apk**

1. Sul telefono Android apri il link qui sopra con **Chrome**: il download parte subito.
2. Quando il download è finito tocca **Apri**. Se il telefono lo chiede, tocca **Impostazioni** e attiva **"Consenti da questa fonte"** (installa app sconosciute), poi torna indietro.
3. Tocca **Installa**. Se compare Play Protect, tocca **Installa comunque**: succede con tutte le app che non arrivano dal Play Store.
4. Apri **Le mie medicine** e tocca **"Attiva gli avvisi"**. Accetta le notifiche (e gli allarmi, se richiesto).
5. Molto importante, per allarmi sicuri: Impostazioni del telefono → **App** → **Le mie medicine** → **Batteria** → **"Senza restrizioni"** (su alcuni telefoni si chiama "Non ottimizzare").
6. Prova: ⚙️ Impostazioni → **"Prova l'allarme"**.

Per aggiornarla basta scaricare e installare di nuovo l'APK più recente: medicine e dati restano.

> Le versioni 1.1 e 1.2 erano firmate in modo diverso dalle successive: se ne hai installata una, prima **disinstallala** (una volta sola), poi installa la nuova. Per non perdere i dati: nella vecchia versione ⚙️ → **"Salva copia"** (la copia va negli appunti), poi nella nuova ⚙️ → **"Ripristina"** → **"Incollo il testo"**.

## Usarla come web app (anche iPhone)

Fotocamera, notifiche e installazione funzionano solo se l'app è pubblicata su un indirizzo **https**, per esempio con **GitHub Pages** (Settings → Pages → ramo `main`) oppure con **app.netlify.com/drop**.

1. Sul telefono apri l'indirizzo con **Chrome** (Android) o **Safari** (iPhone).
2. Menu **⋮ → "Aggiungi a schermata Home"** (su iPhone: pulsante Condividi → "Aggiungi alla schermata Home").
3. Apri l'app dall'icona e tocca **"Attiva gli avvisi"**.

**Limite della web app**: l'allarme suona quando l'app è aperta o in sottofondo, non quando è completamente chiusa. Se la usi così, tieni il telefono in carica con l'app aperta e l'opzione **"Schermo sempre acceso"**. Con l'app Android questo limite non c'è.

Su iPhone le notifiche web funzionano solo dopo averla aggiunta alla schermata Home (iOS 16.4 o successivo). Il codice a barre dal vivo funziona su Chrome per Android. Sugli altri telefoni si scrive il codice a mano oppure si usa la foto.

## Avviso al familiare: come si attiva

1. Sul telefono dell'anziano: ⚙️ Impostazioni → **Avviso al familiare** → **SÌ**.
2. Tocca **"Manda le istruzioni al familiare"**: parte un messaggio WhatsApp o SMS con un codice.
3. Il familiare installa l'app gratuita **ntfy** (Play Store o App Store), tocca **＋** e scrive il codice.
4. Con **"Manda un avviso di prova"** si controlla che funzioni.

Gli avvisi passano dal servizio gratuito ntfy.sh: chi conosce il codice può leggerli. Per questo, di base, l'avviso non contiene i nomi delle medicine (si possono aggiungere dalle impostazioni).

## File

| File | Cosa contiene |
|---|---|
| `index.html` | la pagina dell'app |
| `styles.css` | grafica ad alta leggibilità (e stampa del resoconto) |
| `js/base.js` | dati, calendario delle dosi, scorte, ricette, diario, misure |
| `js/aifa.js` | ricerca nella banca dati AIFA, lettura della descrizione e delle foto |
| `js/foto.js`, `js/inserimento.js` | schermate per aggiungere una medicina |
| `js/allarmi.js` | allarme, voce, notifiche (web e Android), avviso al familiare |
| `js/viste.js` | schermate Oggi, Medicine, Scorte, Diario, Impostazioni |
| `js/azioni.js` | pulsanti, modalità semplice con PIN, avvio |
| `sw.js` | funzionamento senza internet e clic sulle notifiche |
| `manifest.webmanifest`, `icons/` | nome e icona per installarla sul telefono |
| `package.json`, `capacitor.config.json`, `android-ci/`, `.github/workflows/apk.yml` | creazione automatica dell'APK Android |

## Provarla sul computer

```powershell
python -m http.server 8765
```

Poi apri `http://localhost:8765` (meglio in modalità "cellulare" degli strumenti per sviluppatori). Nella schermata iniziale c'è **"Prova con un esempio"**.
