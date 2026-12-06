'use strict';
/* Le mie medicine — banca dati AIFA, descrizione a parole, lettura foto (OCR) */

const AIFA_API = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/formadosaggio/ricerca';
const AIFA_SITE = 'https://medicinali.aifa.gov.it/it/#/it/risultati?query=';
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

// ---------------------------------------------------------------- AIFA (banca dati ufficiale dei farmaci)
async function aifaSearch(q) {
  const ctrl = new AbortController(), to = setTimeout(() => ctrl.abort(), 9000);
  try {
    const r = await fetch(`${AIFA_API}?query=${encodeURIComponent(q)}&spellingCorrection=true&page=0`, { signal: ctrl.signal });
    if (!r.ok) throw new Error('AIFA ' + r.status);
    const j = await r.json();
    return j?.data?.content || [];
  } finally { clearTimeout(to); }
}
const marketed = (f) => (f.confezioni || []).filter((c) => c.flagCommercio === 1);
function infoFrom(f, c) {
  const dos = f.descrizioneFormaDosaggio || '';
  const sm = dos.match(/\d+(?:[.,]\d+)?\s*(?:mg|g|mcg|µg|microgrammi|ui|%)(?:\s*\/\s*\d*\s*(?:ml|g|dose))?/i);
  const pack = c?.denominazionePackage || '';
  const pm = [...pack.matchAll(/(\d+)\s*(?:COMPRESS|CAPSUL|BUSTIN|CEROTT|FIAL|SUPPOST|PASTIGL|PERL)/gi)].pop();
  return {
    name: titleCase(f.medicinale?.denominazioneMedicinale || ''),
    strength: sm ? sm[0].replace(/microgrammi/i, 'mcg').replace(/\s+/g, ' ').toLowerCase() : '',
    unit: unitFromText((f.formaFarmaceutica || '') + ' ' + pack),
    form: f.formaFarmaceutica || '',
    packSize: pm ? +pm[1] : 0,
    aic: c?.aic || '',
    principio: (f.principiAttiviIt || []).join(', '),
    // serve la ricetta del medico?
    rx: String((c || (f.confezioni || [])[0] || {}).flagPrescrizione) === '1',
  };
}
async function aifaByAic(aic) {
  const list = await aifaSearch(aic);
  for (const f of list) for (const c of f.confezioni || []) if (c.aic === aic) return infoFrom(f, c);
  return null;
}
function uniqueInfos(list) {
  const seen = new Set(), out = [];
  for (const f of list) {
    const mk = marketed(f);
    const info = infoFrom(f, mk.length === 1 ? mk[0] : null);
    const key = (info.name + '|' + info.strength + '|' + info.form).toLowerCase();
    if (!info.name || seen.has(key)) continue;
    seen.add(key); out.push(info);
  }
  return out;
}
function applyInfo(d, info) {
  if (info.name) d.name = info.name;
  if (info.strength) d.strength = info.strength;
  if (info.unit) { d.unit = info.unit; d.trackStock = !['gocce', 'ml'].includes(info.unit); }
  if (info.packSize) { d.packSize = info.packSize; if (!d.stock) d.stock = info.packSize; }
  if (info.aic) d.aic = info.aic;
  d.form = info.form || d.form;
  d.principio = info.principio || d.principio;
  if (typeof info.rx === 'boolean') d.rx = info.rx;
}
function normAic(s) {
  const d = String(s || '').trim().toUpperCase().replace(/^A/, '').replace(/\D/g, '');
  return d.length === 9 ? d : null;
}
function aicCandidates(raw) {
  const s = String(raw || '').replace(/[^\dA-Za-z]/g, '');
  const direct = s.match(/^A?(0\d{8})$/i);
  if (direct) return [direct[1]];
  const out = new Set();
  for (let i = 0; i + 9 <= s.length; i++) { const sub = s.slice(i, i + 9); if (/^0\d{8}$/.test(sub)) out.add(sub); }
  return [...out].slice(0, 8);
}
async function resolveAic(cands) {
  for (const aic of cands) {
    try { const info = await aifaByAic(aic); if (info) return info; } catch (e) { /* prova il successivo */ }
  }
  return null;
}

// ---------------------------------------------------------------- capire una descrizione a parole
const NUMW = { mezza: 0.5, mezzo: 0.5, un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, quindici: 15, venti: 20, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, novanta: 90, cento: 100 };
const NUM = '(\\d+(?:\\.\\d+)?|' + Object.keys(NUMW).sort((a, b) => b.length - a.length).join('|') + ')';
const UNIT = "(compress\\w*|pastigli\\w*|pillol\\w*|capsul\\w*|bustin\\w*|gocc\\w*|ml|millilitri|cucchiain\\w*|cerott\\w*|fial\\w*|suppost\\w*|spruzz\\w*|puff|unit[àa]|iniezion\\w*)";
const HOURW = { una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19, venti: 20, ventuno: 21, ventidue: 22, ventitre: 23, 'ventitré': 23 };
const HOUR = '(\\d{1,2}|' + Object.keys(HOURW).sort((a, b) => b.length - a.length).join('|') + ')';
const WEEKDAYS = { domenic: 0, luned: 1, marted: 2, mercoled: 3, gioved: 4, venerd: 5, sabat: 6 };
const numVal = (s) => NUMW[s] ?? parseFloat(String(s).replace(',', '.'));
const STOPWORDS = new Set(['alle', 'ore', 'la', 'il', 'lo', 'al', 'allo', 'alla', 'ogni', 'volte', 'volta', 'dopo', 'prima', 'durante', 'a', 'ne', 'ho', 'e', 'di', 'da', 'per', 'mattina', 'mattino', 'sera', 'pomeriggio', 'notte', 'tutti', 'tutte', 'giorno', 'giorni', 'con', 'in', 'quando', 'mezza', 'mezzo', 'tranne', 'colazione', 'pranzo', 'cena', 'una', 'un', 'uno', 'due', 'tre', 'stomaco', 'digiuno', 'fino', 'lontano', 'sotto', 'che', 'mi', 'devo', 'prendo', 'prenderla', 'prenderlo']);

function parseDescription(src) {
  const r = { times: [], days: [] };
  const low = ' ' + src.toLowerCase().replace(/[’`]/g, "'") + ' ';
  let t = low.replace(/(\d),(\d)/g, '$1.$2').replace(/[,;!?()"«»]/g, ' ').replace(/\s+/g, ' ');
  t = ' ' + t.trim() + ' ';
  const B = '(?:^|\\s)';
  const take = (re) => { const m = t.match(re); if (m) t = t.replace(m[0], ' '); return m; };
  const add = (x) => { if (!r.times.includes(x)) r.times.push(x); };
  let m;

  // confezione e scorte
  if ((m = take(new RegExp(`${B}(?:scatol\\w*|confezion\\w*|pacc\\w*|blister)\\s+da\\s+${NUM}`)))) r.packSize = numVal(m[1]);
  if ((m = take(new RegExp(`${B}ne\\s+(?:ho|abbiamo|restano|rimangono)\\s+(?:ancora\\s+)?${NUM}(?:\\s+${UNIT})?`))
    || take(new RegExp(`${B}(?:ho|restano|rimangono|ci sono)\\s+(?:ancora\\s+)?${NUM}\\s+${UNIT}(?:\\s+in casa)?`)))) r.stock = numVal(m[1]);
  // dosaggio (es. 100 mg)
  if ((m = take(/(\d+(?:\.\d+)?)\s*(mg|milligrammi|mcg|microgrammi|µg|ug|grammi|g|ui)(?=\s|\/)/))) {
    r.strength = m[1].replace('.', ',') + ' ' + ({ milligrammi: 'mg', microgrammi: 'mcg', 'µg': 'mcg', ug: 'mcg', grammi: 'g', ui: 'UI' }[m[2]] || m[2]);
  }
  // quanto ne prende (es. una compressa, 10 gocce, una compressa e mezza)
  if ((m = take(new RegExp(`${B}${NUM}\\s+${UNIT}(\\s+e\\s+mezz[ao])?`)))) {
    r.unitsPerDose = numVal(m[1]) + (m[3] ? 0.5 : 0);
    r.unit = unitFromText(m[2]) || 'compresse';
  } else if ((m = t.match(new RegExp(`${B}${UNIT}`)))) {
    r.unit = unitFromText(m[1]) || undefined;
  }
  // orari espliciti (alle 8, alle 20:30, alle otto e mezza, alle 9 di sera)
  const timeRe = new RegExp(`${B}(?:alle|all'|ore|verso le|h)\\s*${HOUR}(?:\\s*[:.]\\s*(\\d{2})|\\s+e\\s+(mezza|mezzo|un quarto|quarto|trenta|quindici|quarantacinque|\\d{1,2}))?(?:\\s+(?:di|del|della)\\s+(mattina|mattino|sera|pomeriggio|notte))?`, 'g');
  for (const mm of [...t.matchAll(timeRe)]) {
    let h = HOURW[mm[1]] ?? parseInt(mm[1], 10);
    const min = mm[2] ? parseInt(mm[2], 10) : mm[3] ? ({ mezza: 30, mezzo: 30, 'un quarto': 15, quarto: 15, trenta: 30, quindici: 15, quarantacinque: 45 }[mm[3]] ?? parseInt(mm[3], 10)) : 0;
    if (/sera|pomeriggio/.test(mm[4] || '') && h < 12) h += 12;
    if (mm[4] === 'notte' && h >= 8 && h < 12) h += 12;
    if (isNaN(h) || h > 23 || min > 59) continue;
    add(`${pad(h)}:${pad(min)}`);
  }
  t = t.replace(timeRe, ' ');
  // momenti della giornata
  const KW = [[/mattin|colazion|svegli/, '08:00'], [/mezzogiorno/, '12:00'], [/pranzo/, '13:00'], [/pomeriggio|merenda/, '17:00'], [/sera|cena/, '20:00'], [/notte|dormire|letto|coricar|addormentar/, '22:00']];
  for (const [re, tt] of KW) {
    if (re.test(t) && !r.times.some((x) => period(x).label === period(tt).label)) add(tt);
  }
  // frequenza (due volte al giorno, ogni 8 ore)
  if (!r.times.length) {
    if ((m = t.match(new RegExp(`${B}${NUM}\\s+volt[ae]\\s+al\\s+giorno`)))) {
      ({ 1: ['08:00'], 2: ['08:00', '20:00'], 3: ['08:00', '14:00', '20:00'], 4: ['08:00', '12:00', '16:00', '20:00'] }[numVal(m[1])] || []).forEach(add);
    } else if ((m = t.match(/ogni\s+(\d+|sei|otto|dodici|ventiquattro)\s+ore/))) {
      const n = { sei: 6, otto: 8, dodici: 12, ventiquattro: 24 }[m[1]] ?? +m[1];
      ({ 4: ['08:00', '12:00', '16:00', '20:00'], 6: ['06:00', '12:00', '18:00', '00:00'], 8: ['06:00', '14:00', '22:00'], 12: ['08:00', '20:00'], 24: ['08:00'] }[n] || []).forEach(add);
    }
  }
  r.times.sort();
  // giorni della settimana
  const found = Object.entries(WEEKDAYS).filter(([k]) => t.includes(k)).map(([, i]) => i);
  if (found.length) r.days = /tranne|escluso|eccetto/.test(t) ? [0, 1, 2, 3, 4, 5, 6].filter((i) => !found.includes(i)) : found;
  else if (/settiman/.test(t)) r.days = [1];
  // note utili
  const NOTE_RES = [
    /(?:dopo|prima d[ei]\w*|durante|lontano da\w*)\s+(?:i |il |la |l')?(?:pasti|pasto|mangiare|mangiato|colazione|pranzo|cena)/,
    /a stomaco (?:vuoto|pieno)/, /a digiuno/, /con (?:un bicchiere d'|dell'|molta )?acqua/,
    /sciolt[ao] in (?:acqua|bocca)/, /sotto la lingua/, /da masticare|masticat[ao]/,
  ];
  r.notes = NOTE_RES.map((re) => low.match(re)?.[0]).filter(Boolean).map(cap).join(', ');
  // nome: le prime parole prima di numeri e parole "di servizio"
  let n = t.trim();
  for (let i = 0; i < 4; i++) {
    n = n.replace(/^(?:io|allora|ok|ecco|poi|prendo|devo prendere|sto prendendo|prendere|aggiungi|aggiungere|inserisci|il medico mi ha (?:dato|prescritto|detto di prendere)|mi hanno (?:dato|prescritto)|la medicina|il farmaco|medicina|farmaco|antibiotico|integratore|si chiama|il|la|lo|l'|le|i|gli)\s+/, '');
  }
  const out = [];
  for (const raw of n.split(/\s+/)) {
    const w = raw.replace(/[.:]+$/, '');
    if (!w) continue;
    if (STOPWORDS.has(w) || Object.keys(WEEKDAYS).some((k) => w.startsWith(k))) break;
    if (/^\d/.test(w) && !out.length) break;
    out.push(w);
    if (out.length >= 4) break;
  }
  r.name = titleCase(out.join(' '));
  Object.keys(r).forEach((k) => (r[k] === undefined || r[k] === '') && delete r[k]);
  return r;
}

// ---------------------------------------------------------------- foto e lettura scritte (OCR)
function loadImg(file) {
  return new Promise((res, rej) => { const img = new Image(); img.onload = () => res(img); img.onerror = rej; img.src = URL.createObjectURL(file); });
}
function toCanvas(img, max) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function pickPhoto(cb) {
  const inp = $('#file-photo');
  inp.value = '';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) cb(f); };
  inp.click();
}
function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('script'));
    document.head.appendChild(s);
  });
}
async function ocr(canvas, onP) {
  await loadScript(TESSERACT_URL);
  const worker = await Tesseract.createWorker('ita', 1, { logger: (m) => { if (m.status === 'recognizing text') onP(m.progress); } });
  try { return (await worker.recognize(canvas)).data; } finally { worker.terminate(); }
}
async function detectBarcodes(source) {
  if (!('BarcodeDetector' in window)) return [];
  try {
    const fmts = await BarcodeDetector.getSupportedFormats();
    const want = ['code_39', 'code_128', 'data_matrix', 'ean_13', 'qr_code'].filter((f) => fmts.includes(f));
    if (!want.length) return [];
    const det = new BarcodeDetector({ formats: want });
    return (await det.detect(source)).map((c) => c.rawValue);
  } catch (e) { return []; }
}
const OCR_STOP = new Set(['compresse', 'compressa', 'rivestite', 'film', 'capsule', 'rigide', 'molli', 'orale', 'medicinale', 'confezione', 'scadenza', 'lotto', 'prescrizione', 'medica', 'gastroresistenti', 'rilascio', 'prolungato', 'modificato', 'bustine', 'granulato', 'soluzione', 'gocce', 'flacone', 'blister', 'divisibili', 'effervescenti', 'orodispersibili', 'sospensione', 'polvere', 'iniettabile', 'fiale', 'leggere', 'foglio', 'illustrativo', 'attentamente', 'tenere', 'portata', 'bambini', 'conservare', 'temperatura', 'generico', 'equivalente', 'italia', 'pharma', 'farmaceutici', 'laboratori', 'acido', 'sodio', 'potassio', 'calcio', 'magnesio', 'idrocloruro', 'cloridrato', 'sale', 'base']);
function ocrLines(data) {
  let lines = data.lines;
  if ((!lines || !lines.length) && data.blocks) lines = data.blocks.flatMap((b) => (b.paragraphs || []).flatMap((p) => p.lines || []));
  if (!lines || !lines.length) lines = (data.text || '').split('\n').map((text) => ({ text, confidence: 60, bbox: { y0: 0, y1: 10 } }));
  const out = [], seen = new Set();
  for (const l of lines) {
    const txt = (l.text || '').replace(/[^A-Za-zÀ-ÿ0-9 .,\-/%]/g, ' ').replace(/\s+/g, ' ').trim();
    const letters = (txt.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    if (letters < 3 || (l.confidence ?? 60) < 40 || seen.has(txt.toLowerCase())) continue;
    seen.add(txt.toLowerCase());
    out.push({ txt, h: (l.bbox?.y1 ?? 10) - (l.bbox?.y0 ?? 0) });
  }
  return out.sort((a, b) => b.h - a.h).slice(0, 6).map((x) => x.txt);
}
// Cerca nel prontuario AIFA le parole lette sulla scatola e dà un punteggio ai risultati:
// conta di più la scritta più grande (il nome), il dosaggio e il principio attivo presenti nella foto.
async function verifyNames(lines, fullText) {
  const words = [];
  lines.forEach((l, li) => {
    for (const w of l.toLowerCase().split(/[^a-zà-ÿ]+/)) {
      if (w.length >= 4 && !OCR_STOP.has(w) && !words.some((x) => x.w === w)) words.push({ w, li });
    }
  });
  const text = (fullText || lines.join(' ')).toLowerCase().replace(/\s+/g, ' ');
  const res = await Promise.allSettled(words.slice(0, 6).map((x) => aifaSearch(x.w).then((list) => ({ ...x, list }))));
  const scored = new Map();
  for (const r of res) {
    if (r.status !== 'fulfilled') continue;
    const { w, li, list } = r.value;
    for (const info of uniqueInfos(list.slice(0, 10))) {
      const nm = info.name.toLowerCase();
      if (!nm.includes(w)) continue;
      let score = (li === 0 ? 3 : li === 1 ? 2 : 1) + (nm.startsWith(w) ? 1 : 0);
      const num = (info.strength.match(/\d+(?:[.,]\d+)?/) || [])[0];
      if (num && new RegExp(`(^|\\D)${num.replace(/[.,]/, '[.,]')}\\s*(mg|mcg|g|ui|%|microgrammi)`).test(text)) score += 2;
      const pa = (info.principio.split(/[ ,]+/).find((x) => x.length >= 5) || '').toLowerCase();
      if (pa && text.includes(pa)) score += 1;
      const k = (info.name + info.strength + info.form).toLowerCase();
      if (!scored.has(k) || scored.get(k).score < score) scored.set(k, { info, score });
    }
  }
  const all = [...scored.values()].sort((a, b) => b.score - a.score);
  const best = all[0]?.score || 0;
  return all.filter((x) => x.score >= best - 1).slice(0, 5).map((x) => x.info);
}

