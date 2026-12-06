# Le mie medicine

App per il cellulare, semplice e a caratteri grandi, che aiuta le persone anziane a:

- **prendere le medicine all'orario giusto**: allarme a schermo intero con suono, voce che legge il nome della medicina, vibrazione e notifica; pulsanti "L'ho presa", "Ricordamelo tra 10 minuti", "Oggi non la prendo";
- **inserire una medicina in 3 modi**:
  - **a voce o scrivendo**: es. *"Ramipril 5 mg mezza compressa mattina e sera, ne ho 28"*; l'app capisce da sola nome, dose, orari, giorni, note e scorte;
  - **foto della scatola**: legge le scritte e il codice AIC e propone la medicina giusta;
  - **codice AIC** (9 cifre sulla scatola) o **codice a barre** inquadrato con la fotocamera;
  
  In tutti i casi controlla il nome nella **banca dati ufficiale AIFA** (dosaggio, forma, numero di compresse nella confezione);
- **gestire le scorte**: tiene il conto delle compresse rimaste (scala da sola a ogni "presa"), calcola per quanti giorni bastano e avvisa **"Da ordinare"** quando ne restano per meno di 7 giorni (valore modificabile). La lista si manda con un tocco via WhatsApp o SMS a un familiare o alla farmacia.

Altre funzioni: testo "Grande" o "Molto grande", foto della scatola per riconoscerla, colore della pillola, giorni della settimana, terapie a tempo ("fino al…"), link al foglietto illustrativo AIFA, copia di sicurezza dei dati, schermo sempre acceso (per tenerlo sul comodino).

I dati restano **solo sul telefono**. Serve internet solo per cercare le medicine nella banca dati AIFA e per leggere le foto.

> L'app è un promemoria e non sostituisce il medico o il farmacista.

## File

| File | Cosa contiene |
|---|---|
| `index.html` | la pagina dell'app |
| `styles.css` | grafica ad alta leggibilità |
| `app.js` | tutta la logica (orari, allarmi, inserimento, scorte) |
| `sw.js` | funzionamento senza internet e clic sulle notifiche |
| `manifest.webmanifest`, `icons/` | nome e icona per installarla sul telefono |

## Provarla sul computer

```powershell
python -m http.server 8765
```

Poi apri `http://localhost:8765` (meglio in modalità "cellulare" degli strumenti per sviluppatori).

## Metterla sul telefono

Fotocamera, notifiche e installazione funzionano solo se l'app è pubblicata su un indirizzo **https**. Il modo più semplice e gratuito:

1. vai su **app.netlify.com/drop** (oppure usa GitHub Pages);
2. trascina **questa cartella**: ti dà un indirizzo tipo `https://nome.netlify.app`;
3. sul telefono apri l'indirizzo con **Chrome** (Android) o **Safari** (iPhone);
4. menu **⋮ → "Aggiungi a schermata Home"** (su iPhone: pulsante Condividi → "Aggiungi alla schermata Home");
5. apri l'app dall'icona e tocca **"Attiva gli avvisi"**.

## Limite importante degli allarmi

Una web app **non può far suonare l'allarme quando è completamente chiusa**: suona quando è aperta o in sottofondo, e se sono attive le notifiche manda anche quelle. Per un uso affidabile:

- tenere il telefono in carica con l'app aperta e l'opzione **"Schermo sempre acceso"**, oppure
- trasformarla in **app Android installabile (APK)**. Il codice è già pronto: se gira dentro *Capacitor* usa da solo gli **allarmi nativi** (`LocalNotifications`), che suonano anche ad app chiusa e a telefono bloccato.

Su iPhone le notifiche web funzionano solo dopo averla aggiunta alla schermata Home (iOS 16.4 o successivo). Il codice a barre dal vivo funziona su Chrome per Android. Sugli altri telefoni si scrive il codice a mano oppure si usa la foto.
