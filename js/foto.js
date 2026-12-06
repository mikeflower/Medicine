'use strict';
/* Le mie medicine — foto della scatola e codice a barre dal vivo */

let readToken = 0, photoResult = { lines: [], found: [] };
function setReading(msg, pct) {
  const m = $('#ocr-msg'), b = $('#ocr-bar');
  if (m) m.textContent = msg;
  if (b) b.style.width = Math.max(3, Math.min(100, Math.round(pct))) + '%';
}
async function analyzePhoto(file) {
  const my = ++readToken;
  const img = await loadImg(file);
  draft = newDraft({ photo: toCanvas(img, 480).toDataURL('image/jpeg', 0.72), times: ['08:00'] });
  draftMeta = {};
  pushSheet(sheetReading);
  const big = toCanvas(img, 1600);
  const alive = () => my === readToken && curSheet && curSheet.reading;
  try {
    setReading('Cerco il codice a barre…', 5);
    const codes = await detectBarcodes(big);
    let info = codes.length ? await resolveAic(codes.flatMap(aicCandidates)) : null;
    if (!alive()) return;
    if (!info) {
      setReading('Leggo le scritte sulla scatola…', 10);
      const data = await ocr(big, (p) => alive() && setReading('Leggo le scritte sulla scatola…', 10 + p * 70));
      if (!alive()) return;
      const text = data.text || '';
      const aicM = text.match(/A\.?\s?I\.?\s?C\.?[^0-9]{0,15}(\d[\d\s]{8,11})/i);
      const cands = [];
      if (aicM) cands.push(aicM[1].replace(/\s/g, '').slice(0, 9));
      (text.match(/\b0\d{8}\b/g) || []).forEach((c) => cands.push(c));
      if (cands.length) { setReading('Ho trovato un codice, lo controllo…', 82); info = await resolveAic([...new Set(cands)]); }
      if (!alive()) return;
      if (!info) {
        const lines = ocrLines(data);
        setReading('Controllo il nome nel prontuario…', 88);
        let found = [];
        try { found = await verifyNames(lines, text); } catch (e) { /* senza internet */ }
        if (!alive()) return;
        photoResult = { lines, found };
        replaceSheet(sheetPickName);
        return;
      }
    }
    applyInfo(draft, info);
    draftMeta = { note: 'Ho letto la scatola. <b>Controlla</b> i dati e scegli gli orari.' };
    replaceSheet(sheetForm);
    toast('✓ Trovata: ' + medName(draft));
  } catch (e) {
    if (!alive()) return;
    console.warn(e);
    draftMeta = { note: 'Non sono riuscito a leggere la scatola. Scrivi tu il nome.' };
    replaceSheet(sheetForm);
  }
}

// ---------------------------------------------------------------- scanner codice a barre dal vivo
let scanStream = null, scanTimer = null;
function stopScan() {
  clearTimeout(scanTimer); scanTimer = null;
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
}
function sheetScan() {
  return {
    title: 'Inquadra il codice',
    body: `<div class="scan-wrap"><video id="scan-video" playsinline muted autoplay></video><div class="scan-frame"></div></div>
      <p class="lead center" id="scan-msg">Tieni ferma la scatola e inquadra il <b>codice a barre</b> (di solito sul bollino o sul lato).</p>`,
    onClose: stopScan,
  };
}
async function startScan() {
  pushSheet(sheetScan);
  try {
    const fmts = await BarcodeDetector.getSupportedFormats();
    const det = new BarcodeDetector({ formats: ['code_39', 'code_128', 'data_matrix', 'ean_13', 'qr_code'].filter((f) => fmts.includes(f)) });
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const v = $('#scan-video');
    v.srcObject = scanStream; await v.play();
    const tried = new Set();
    const loop = async () => {
      if (!scanStream) return;
      try {
        for (const c of await det.detect(v)) {
          const cands = aicCandidates(c.rawValue).filter((x) => !tried.has(x));
          if (!cands.length) continue;
          cands.forEach((x) => tried.add(x));
          $('#scan-msg').textContent = 'Codice letto, controllo…';
          const info = await resolveAic(cands);
          if (info && scanStream) {
            stopScan(); vibrate(150);
            draft = newDraft(); applyInfo(draft, info);
            draftMeta = { note: 'Ho riconosciuto il codice. <b>Controlla</b> i dati e scegli gli orari.' };
            replaceSheet(sheetForm);
            toast('✓ Trovata: ' + medName(draft));
            return;
          }
          if (scanStream) $('#scan-msg').textContent = 'Codice non riconosciuto. Prova il codice a barre sul bollino.';
        }
      } catch (e) { /* riprova */ }
      scanTimer = setTimeout(loop, 300);
    };
    loop();
  } catch (e) {
    stopScan();
    history.back();
    toast('Non riesco ad aprire la fotocamera');
  }
}

