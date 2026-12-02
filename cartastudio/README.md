# CartaStudio — editor PDF e documenti locale

CartaStudio è una web app locale per aprire PDF, convertire documenti Word in PDF sul computer, aggiungere testi/campi su righe/celle tabellari ed esportare una nuova copia PDF. Il progetto conserva separatamente i byte originali e le annotazioni aggiunte.

## Requisiti

- Node.js 22 o superiore e npm.
- LibreOffice installato per importare file Word (`.doc`, `.docx`, `.docm`, `.dot`, `.dotx`, `.odt`, `.rtf`). I PDF funzionano senza LibreOffice. Su Windows l'app prova i percorsi standard `Program Files\LibreOffice`; se l'installazione è altrove, imposta la variabile `LIBREOFFICE_PATH` al percorso completo di `soffice.exe`.
- Un browser moderno con IndexedDB abilitato.

## Avvio rapido — Windows

1. Estrai la cartella `cartastudio`.
2. Apri `start-windows.bat`.
3. Al primo avvio lo script installa le dipendenze; poi avvia il server locale e Vite.
4. Apri l'indirizzo mostrato nel terminale, normalmente `http://127.0.0.1:5173`.

In alternativa, da un terminale nella cartella del progetto:

```bash
npm install
npm run dev
```

Il server di conversione ascolta solo su `127.0.0.1:3001`. La web app di sviluppo è su `127.0.0.1:5173`.

## Build di produzione

```bash
npm install
npm run build
npm start
```

Dopo la build, l'app viene servita da `http://127.0.0.1:3001`.

## Funzioni presenti

- Importazione PDF fino a 50 MB.
- Importazione locale di DOC, DOCX, DOCM, DOT, DOTX, ODT e RTF tramite conversione headless di LibreOffice.
- Rendering delle pagine PDF con PDF.js.
- Analisi di base: numero pagine, caratteri testuali estraibili, campi modulo PDF rilevati e metadati disponibili.
- Compilazione diretta dei campi PDF standard AcroForm: testo, checkbox, dropdown/option list e radio group, con salvataggio dei valori in esportazione.
- Livelli aggiuntivi cliccabili: testo libero, campo su riga e cella tabellare.
- Proprietà modificabili: contenuto, famiglia font (Helvetica/Times Roman/Courier), dimensione, colore, allineamento e coordinate/dimensioni relative della pagina.
- Riduzione automatica del testo nei campi a riga/cella per rientrare nella larghezza impostata durante l'esportazione.
- Salvataggio automatico locale tramite IndexedDB.
- Esportazione di una nuova copia PDF e download separato dell'originale.
- Backup JSON delle annotazioni aggiunte.

## Limiti tecnici dichiarati

1. Le modifiche sono livelli PDF sovrapposti. Il testo già stampato nel PDF non viene riscritto o cancellato; per correggere contenuto preesistente serve un motore di editing strutturale e di ricostruzione del layout.
2. Le tabelle vengono compilate aggiungendo testo nella posizione della cella. In questa versione non vengono riconosciute come strutture tabellari semantiche né ridimensionate automaticamente.
3. I campi standard AcroForm (testo, checkbox, selezioni e radio group) sono compilabili quando PDF.js li espone come widget standard. XFA, firme digitali e alcuni widget proprietari non sono gestiti.
4. DOC/DOCX sono convertiti in PDF sul dispositivo. L'esportazione modificata è PDF: non viene ricostruito un DOCX modificato. La conversione LibreOffice può differire da Microsoft Word in font non installati, macro, campi proprietari, grafici complessi e impaginazioni particolari.
5. I PDF scansionati sono visualizzati come immagini, ma non viene eseguito OCR automatico in questa versione. Per riconoscere testo in scansioni serve aggiungere Tesseract/OCRmyPDF.
6. La resa dipende dal PDF di origine, dai font incorporati e dalle impostazioni di esportazione. Una promessa di identità assoluta con qualsiasi file Word/PDF non sarebbe tecnicamente corretta.
7. I file e i progetti sono salvati nel profilo del browser tramite IndexedDB. Esportare anche gli originali e i backup, soprattutto prima di cancellare i dati del browser o cambiare dispositivo.

## Privacy e sicurezza

I file vengono letti nel browser e, per la conversione Word, inviati soltanto al server HTTP locale avviato sullo stesso computer (`127.0.0.1`). Non è previsto alcun caricamento su un servizio cloud. Il font stack è locale e non richiede richieste a Google Fonts.

## Licenze delle dipendenze principali

- PDF.js (`pdfjs-dist`): Apache-2.0.
- pdf-lib: MIT.
- React: MIT.
- Express: MIT.
- LibreOffice: licenza MPL 2.0 / componenti aggiuntivi secondo la distribuzione.
