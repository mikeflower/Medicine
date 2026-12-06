'use strict';
/* =====================================================================
   Le mie medicine — azioni dei pulsanti, modalità semplice, avvio
   ===================================================================== */

// ---------------------------------------------------------------- modalità semplice con PIN
let unlockedUntil = 0;
const UNLOCK_MIN = 10;
const isLocked = () => !!(S.settings.simple && S.settings.pin && Date.now() > unlockedUntil);
// azioni che in modalità semplice chiedono il PIN
const PROTECTED = new Set(['settings', 'addMed', 'editMed', 'fixStock', 'formDelete', 'resetAll', 'loadDemo',
  'measureRemNew', 'measureRemEdit', 'mRemDelete', 'personAdd', 'personDelete']);
async function askPin() {
  const v = await textBox('🔒 Scrivi il <b>PIN</b> per fare modifiche', { secret: true, numeric: true, max: 8 });
  if (v == null) return false;
  if (v === S.settings.pin) { unlockedUntil = Date.now() + UNLOCK_MIN * 60000; render(); return true; }
  toast('PIN sbagliato');
  return false;
}
async function choosePin() {
  const a = await textBox('Scegli un <b>PIN</b> da 4 a 8 cifre.<br><small>Annotalo in un posto sicuro: serve per cambiare le medicine.</small>', { secret: true, numeric: true, max: 8 });
  if (a == null) return false;
  if (!/^\d{4,8}$/.test(a)) { toast('Il PIN deve avere da 4 a 8 cifre'); return false; }
  const b = await textBox('Scrivi di nuovo lo stesso PIN', { secret: true, numeric: true, max: 8 });
  if (b == null) return false;
  if (a !== b) { toast('I due PIN non sono uguali: riprova'); return false; }
  S.settings.pin = a; save();
  toast('✓ PIN salvato');
  return true;
}

// ---------------------------------------------------------------- utilità per le azioni
const ed = () => (curSheet && curSheet.edit) || { o: draft, meta: draftMeta };
const parseNum = (s) => { const n = parseFloat(String(s ?? '').replace(',', '.')); return isNaN(n) ? null : n; };
const normNre = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('✓ Testo copiato'); } catch (e) { toast('Non riesco a copiare'); }
}
const defPerson = () => (viewPerson !== 'all' && S.people.some((p) => p.id === viewPerson) ? viewPerson : S.people[0].id);
// valori fuori da questi limiti fanno chiedere "sei sicuro?"
const MRANGE = { sys: [70, 230], dia: [40, 140], hr: [35, 160], glicemia: [40, 400], peso: [25, 250], temperatura: [34, 42], saturazione: [80, 100] };

// ---------------------------------------------------------------- azioni (tocchi sui pulsanti)
const A = {
  tab: (d) => setTab(d.arg),
  settings: () => pushSheet(sheetSettings),
  back: () => history.back(),
  setPerson: (d) => { viewPerson = d.arg; render(); },
  diarySeg: (d) => { diarySeg = d.arg; render(); },
  lockNow: () => { unlockedUntil = 0; closeSheets(); render(); toast('🔒 Modifiche protette'); },
  addMed: () => pushSheet(sheetAddChooser),
  addDescribe: () => { describeText = ''; pushSheet(sheetDescribe); },
  addPhoto: () => pickPhoto(analyzePhoto),
  addCode: () => pushSheet(sheetCode),
  addManual: () => { draft = newDraft(); draftMeta = {}; pushSheet(sheetForm); },
  loadDemo: () => {
    const pid = defPerson(), created = Date.now() - 8 * 86400000;
    const mk = (p) => ({ ...newDraft(), id: uid(), createdAt: created, personId: pid, ...p });
    const exp = dayKey(addDays(new Date(), 20)).slice(0, 7);
    S.meds.push(
      mk({ name: 'Cardioaspirin', strength: '100 mg', times: ['08:00'], notes: 'Dopo mangiato', stock: 24, packSize: 30, color: '#d32f2f' }),
      mk({ name: 'Eutirox', strength: '50 mcg', times: ['07:00'], notes: 'A stomaco vuoto', stock: 5, packSize: 50, color: '#1976d2', rx: true }),
      mk({ name: 'Ramipril', strength: '5 mg', unitsPerDose: 0.5, times: ['08:00', '20:00'], stock: 20, packSize: 28, color: '#388e3c', rx: true, expiry: exp }),
      mk({ name: 'Vitamina D', unit: 'gocce', unitsPerDose: 10, times: ['13:00'], days: [0], trackStock: false, color: '#f9a825' }),
    );
    S.measures.push({ id: uid(), type: 'pressione', times: ['09:00'], days: [], personId: pid, createdAt: created });
    // una settimana di diario e di misure di esempio
    for (let i = 7; i >= 1; i--) {
      const d = addDays(new Date(), -i), dk = dayKey(d);
      S.history[dk] = dosesOn(d).map((x) => snap({ ...x, rec: i === 3 && x.t === '20:00' ? undefined : { taken: slotDate(d, x.t).getTime() + ((i * 7) % 20 + 3) * 60000 } }));
      const at = slotDate(d, '09:00').getTime() + 5 * 60000;
      S.mlog.push({ id: uid(), type: 'pressione', personId: pid, at, v: { sys: [134, 138, 131, 142, 129, 133, 127][7 - i], dia: [84, 86, 82, 88, 80, 83, 79][7 - i], hr: 68 + (i % 4) } });
    }
    S.lastClosed = dayKey(addDays(new Date(), -1));
    save(); afterChange(); render();
    toast('Esempio caricato: puoi modificarlo o cancellarlo');
  },
  activate: async () => {
    audio();
    try {
      const p = await askNotifPermission();
      toast(p === 'granted' ? '✓ Avvisi attivati' : 'Avvisi non attivati');
    } catch (e) { /* */ }
    if (curSheet) renderSheet(true); else render();
  },

  // ---- oggi
  take: async (d) => {
    const x = findDose(d.dk, d.k);
    if (!x) return;
    if (doseStatus(x) === 'future' && !(await confirmBox(`Segnare <b>${esc(medName(x.m))}</b> come presa adesso?<br><small>Era prevista alle ${x.t}</small>`, 'Sì, presa', 'No'))) return;
    markTaken(d.dk, d.k);
    render();
    toast('✓ Bene! Segnata come presa');
  },
  undo: async (d) => {
    const x = findDose(d.dk, d.k);
    if (!x || !x.rec) return;
    const msg = x.rec.taken ? `Hai segnato <b>${esc(medName(x.m))}</b> come presa. Vuoi annullare?` : `Vuoi togliere "saltata" a <b>${esc(medName(x.m))}</b>?`;
    if (!(await confirmBox(msg, 'Sì, annulla', 'No'))) return;
    undoDose(d.dk, d.k);
    render();
  },
  zoom: (d) => {
    const m = medById(d.id);
    if (!m || !m.photo) return;
    const root = $('#dialog-root');
    root.innerHTML = `<div class="dialog-bg" id="zoom-bg"><div class="center"><img class="zoom-img" src="${esc(m.photo)}" alt="Foto di ${esc(m.name)}"><button class="btn primary">Chiudi</button></div></div>`;
    $('#zoom-bg').onclick = () => { root.innerHTML = ''; };
  },

  // ---- allarme
  alarmTaken: () => {
    if (alarm && !alarm.test) pendingInSlot(alarm.dk, alarm.t).forEach((x) => markTaken(x.dk, x.k));
    const wasTest = alarm?.test;
    closeAlarm(); render();
    toast(wasTest ? 'Prova finita' : '✓ Bravo! Segnato');
  },
  alarmSnooze: () => {
    if (alarm && !alarm.test) { S.snooze[snoozeKey(alarm.dk, alarm.t)] = Date.now() + SNOOZE_MIN * 60000; save(); }
    closeAlarm();
    toast(`Va bene, te lo ricordo alle ${hhmm(new Date(Date.now() + SNOOZE_MIN * 60000))}`);
  },
  alarmSkip: async () => {
    if (!alarm) return;
    stopRing();
    if (!(await confirmBox('Sei sicuro di <b>non prenderla</b> oggi?', 'Sì, salto', 'No'))) return;
    if (!alarm) return;
    if (!alarm.test) {
      const items = pendingInSlot(alarm.dk, alarm.t);
      items.forEach((x) => skipDose(x.dk, x.k));
      careSkipInfo(items, alarm.t);
    }
    closeAlarm(); render();
  },
  testAlarm: () => { audio(); closeSheets(); openAlarm({ dk: dayKey(), t: hhmm(new Date()) }, true); },
  voiceTest: () => {
    stopListen();
    const ok = listenCommand((cmd, heard) => toast(cmd === 'taken' ? '✓ Ho capito: PRESA' : cmd === 'snooze' ? '✓ Ho capito: DOPO' : `Non ho capito${heard ? ' («' + heard.split(' | ')[0] + '»)' : ''}: riprova`), true);
    toast(ok ? '🎤 Parla adesso: di\' «presa»' : 'Il microfono non è disponibile');
  },

  // ---- descrizione
  mic: () => {
    const btn = $('#mic-btn');
    if (!SR || !btn) return;
    if (recog) { recog.stop(); return; }
    const base = $('#desc').value.trim();
    recog = new SR();
    recog.lang = 'it-IT'; recog.interimResults = true; recog.continuous = false;
    recog.onresult = (e) => {
      let txt = '';
      for (const r of e.results) txt += r[0].transcript;
      const box = $('#desc');
      if (box) { box.value = (base ? base + ' ' : '') + txt; describeText = box.value; }
    };
    recog.onerror = (e) => { if (e.error === 'not-allowed') toast('Il microfono non è permesso'); };
    recog.onend = () => {
      recog = null;
      const b = $('#mic-btn');
      if (b) { b.classList.remove('listening'); b.textContent = '🎤 Tocca e parla'; }
    };
    try { recog.start(); } catch (e) { recog = null; return; }
    btn.classList.add('listening');
    btn.textContent = '🔴 Ti ascolto… tocca per finire';
  },
  describeNext: () => {
    const text = ($('#desc')?.value || '').trim();
    describeText = text;
    if (!text) { toast('Scrivi o di\' il nome della medicina'); return; }
    if (recog) recog.abort();
    const p = parseDescription(text);
    draft = newDraft({ ...p, times: p.times && p.times.length ? p.times : ['08:00'] });
    if (draft.packSize && !p.stock) draft.stock = draft.packSize;
    if (['gocce', 'ml'].includes(draft.unit)) draft.trackStock = false;
    draftMeta = { suggest: true, someDays: !!(p.days && p.days.length), note: 'Ho compilato i dati da quello che hai detto. <b>Controlla</b> e correggi se serve.' };
    pushSheet(sheetForm);
  },

  // ---- foto
  ocrSkip: () => {
    readToken++;
    draftMeta = { note: 'Scrivi il nome della medicina: ti aiuto io a trovarla.' };
    replaceSheet(sheetForm);
    setTimeout(() => $('#f-name')?.focus(), 50);
  },
  pickFound: (d) => {
    applyInfo(draft, photoResult.found[+d.i]);
    draftMeta = { note: 'Dati letti dalla foto. <b>Controlla</b> e scegli gli orari.', picked: draft.name };
    replaceSheet(sheetForm);
  },
  pickLine: (d) => {
    draft.name = titleCase(photoResult.lines[+d.i]);
    draftMeta = { suggest: true, note: 'Controlla il nome e scegli gli orari.' };
    replaceSheet(sheetForm);
  },

  // ---- codice
  scanStart: () => startScan(),
  codeSearch: async () => {
    const raw = $('#aic')?.value || '';
    const aic = normAic(raw);
    const msg = $('#code-msg');
    if (!aic) { toast('Il codice AIC ha 9 cifre'); $('#aic')?.focus(); return; }
    msg.innerHTML = '<p class="lead center">🔎 Cerco…</p>';
    try {
      const info = await aifaByAic(aic);
      if (info) {
        draft = newDraft(); applyInfo(draft, info);
        draftMeta = { note: 'Ho trovato la medicina dal codice. <b>Controlla</b> e scegli gli orari.', picked: draft.name };
        pushSheet(sheetForm);
        toast('✓ Trovata: ' + medName(draft));
      } else {
        msg.innerHTML = `<div class="banner warn"><span>⚠️</span><span>Non ho trovato il codice <b>${aic}</b>. Controlla le cifre, oppure continua e scrivi tu il nome.</span></div><button class="btn" data-act="codeManual" data-arg="${aic}">Continua e scrivo il nome</button>`;
      }
    } catch (e) {
      msg.innerHTML = `<div class="banner warn"><span>📶</span><span>Non riesco a collegarmi a internet per cercare il codice.</span></div><button class="btn" data-act="codeManual" data-arg="${aic}">Continua e scrivo il nome</button>`;
    }
  },
  codeManual: (d) => { draft = newDraft({ aic: d.arg }); draftMeta = {}; pushSheet(sheetForm); },

  // ---- orari, giorni e persona (modulo medicina e promemoria misure)
  addTime: (d) => {
    const o = ed().o;
    let t = d.arg;
    if (!t) { for (let h = 9; h < 24; h++) { const c = pad(h) + ':00'; if (!o.times.includes(c)) { t = c; break; } } }
    if (t && !o.times.includes(t)) o.times.push(t);
    o.times.sort();
    renderSheet(true);
  },
  rmTime: (d) => { ed().o.times.splice(+d.i, 1); renderSheet(true); },
  setTime: (d, el) => {
    if (!el.value) return;
    const o = ed().o;
    o.times[+d.i] = el.value;
    o.times = [...new Set(o.times)].sort();
    renderSheet(true);
  },
  allDays: () => { const e = ed(); e.o.days = []; e.meta.someDays = false; renderSheet(true); },
  someDays: () => { ed().meta.someDays = true; renderSheet(true); },
  toggleDay: (d) => {
    const o = ed().o, i = +d.i;
    o.days = o.days.includes(i) ? o.days.filter((x) => x !== i) : [...o.days, i];
    renderSheet(true);
  },
  editPerson: (d) => { ed().o.personId = d.arg; renderSheet(true); },

  // ---- modulo medicina
  step: (d) => {
    const f = d.f, dir = +d.d;
    let v = Number(draft[f]) || 0;
    let delta = 1;
    if (f === 'unitsPerDose' && COUNTABLE.has(draft.unit) && (dir < 0 ? v <= 2 : v < 2)) delta = 0.5;
    const min = f === 'unitsPerDose' ? 0.5 : f === 'alertDays' ? 1 : 0;
    v = Math.max(min, round2(v + dir * delta));
    draft[f] = v;
    const inp = $('#f-' + f);
    if (inp) inp.value = v;
  },
  setUnit: (d, el) => { draft.unit = el.value; if (['gocce', 'ml'].includes(el.value)) draft.trackStock = false; renderSheet(true); },
  untilNone: () => { draft.until = ''; draftMeta.untilOpen = false; renderSheet(true); },
  untilSet: () => { draftMeta.untilOpen = true; renderSheet(true); },
  noteChip: (d) => {
    const cur = (draft.notes || '').trim();
    if (!cur.toLowerCase().includes(d.arg.toLowerCase())) draft.notes = cur ? cur + ', ' + d.arg.toLowerCase() : d.arg;
    const inp = $('#f-notes');
    if (inp) inp.value = draft.notes;
  },
  setColor: (d) => { draft.color = d.arg; renderSheet(true); },
  toggleStock: () => { draft.trackStock = !draft.trackStock; renderSheet(true); },
  toggleRx: () => { draft.rx = !draft.rx; renderSheet(true); },
  stockAddPack: () => { draft.stock = round2((Number(draft.stock) || 0) + (Number(draft.packSize) || 0)); const i = $('#f-stock'); if (i) i.value = draft.stock; },
  formPhoto: () => pickPhoto(async (file) => {
    const img = await loadImg(file);
    draft.photo = toCanvas(img, 480).toDataURL('image/jpeg', 0.72);
    renderSheet(true);
  }),
  formPhotoRemove: () => { draft.photo = ''; renderSheet(true); },
  pickSugg: (d) => {
    const info = suggInfos[+d.i];
    if (!info) return;
    applyInfo(draft, info);
    draftMeta.picked = draft.name;
    renderSheet(true);
    toast('✓ ' + medName(draft));
  },
  formSave: () => {
    document.querySelectorAll('#sheet-root [data-bind]').forEach(bindInput);
    const d = draft;
    d.name = (d.name || '').trim();
    if (!d.name) { toast('Scrivi il nome della medicina'); $('#f-name')?.focus(); return; }
    d.times = [...new Set(d.times)].sort();
    if (!d.times.length) { toast('Scegli almeno un orario'); return; }
    if (draftMeta.someDays && !d.days.length) { toast('Scegli almeno un giorno'); return; }
    d.unitsPerDose = Math.max(0.25, Number(d.unitsPerDose) || 1);
    d.stock = Math.max(0, Number(d.stock) || 0);
    d.packSize = Math.max(0, Number(d.packSize) || 0);
    d.alertDays = Math.max(1, Number(d.alertDays) || 7);
    d.aic = String(d.aic || '').replace(/\D/g, '');
    d.nre = d.rx ? normNre(d.nre) : '';
    if (!/^\d{4}-\d{2}$/.test(d.expiry || '')) d.expiry = '';
    if (d.id) {
      const i = S.meds.findIndex((m) => m.id === d.id);
      if (S.meds[i].expiry !== d.expiry) delete S.expNotified[d.id];
      S.meds[i] = { ...S.meds[i], ...d };
      delete S.stockNotified[d.id]; delete S.stockNotified['rx-' + d.id];
    } else {
      d.id = uid(); d.createdAt = Date.now();
      S.meds.push(d);
    }
    save(); afterChange();
    closeSheets();
    toast('✓ Medicina salvata');
  },
  formDelete: async () => {
    if (!(await confirmBox(`Vuoi eliminare <b>${esc(draft.name)}</b>?`, 'Sì, elimina', 'No'))) return;
    S.meds = S.meds.filter((m) => m.id !== draft.id);
    save(); afterChange();
    closeSheets();
    toast('Medicina eliminata');
  },
  editMed: (d) => {
    const m = medById(d.id);
    if (!m) return;
    draft = { ...newDraft(), ...JSON.parse(JSON.stringify(m)) };
    draftMeta = { someDays: !!(m.days && m.days.length), untilOpen: !!m.until, picked: m.name };
    pushSheet(sheetForm);
  },

  // ---- scorte e ricette
  restock: async (d) => {
    const m = medById(d.id);
    if (!m) return;
    let add = m.packSize;
    if (!add) { add = await numberBox(`Quante <b>${esc(m.unit)}</b> hai comprato?`, 30); if (add == null) return; }
    m.stock = round2((m.stock || 0) + add);
    delete S.stockNotified[m.id]; delete S.stockNotified['rx-' + m.id];
    if (m.nre && (await confirmBox(`Per comprarla hai usato la ricetta <b>${esc(fmtNre(m.nre))}</b>?`, 'Sì, usata', 'No'))) m.nre = '';
    save(); render();
    toast(`✓ Aggiunte ${fmtNum(add)} ${m.unit}`);
  },
  fixStock: async (d) => {
    const m = medById(d.id);
    if (!m) return;
    const v = await numberBox(`Quante <b>${esc(m.unit)}</b> di ${esc(medName(m))} hai in casa adesso?`, m.stock || 0);
    if (v == null) return;
    m.stock = v;
    save(); render();
  },
  setNre: async (d) => {
    const m = medById(d.id);
    if (!m) return;
    const v = await textBox(`Codice della ricetta (NRE) per <b>${esc(medName(m))}</b>.<br><small>È il codice di 15 caratteri sul promemoria della ricetta, o nel messaggio del medico.</small>`, {
      value: fmtNre(m.nre), placeholder: 'Es. 1200A 12345 67890', max: 24,
      extra: m.nre ? '<button class="btn link" id="nre-clear">Togli la ricetta (già usata)</button>' : '',
      wire: (close) => { const b = $('#nre-clear'); if (b) b.onclick = () => close(''); },
    });
    if (v == null) return;
    const n = normNre(v);
    if (n && n.length !== 15 && !(await confirmBox(`Il codice NRE di solito ha 15 caratteri, questo ne ha ${n.length}. Lo salvo lo stesso?`, 'Sì, salva', 'No'))) return;
    m.nre = n;
    if (n) m.rx = true;
    save(); render();
    toast(n ? '✓ Ricetta salvata' : 'Ricetta tolta');
  },
  shareOrder: () => openSend('Lista da ordinare', orderText(), S.settings.phone),
  shareRx: () => openSend('Chiedi la ricetta', rxText(), S.settings.doctorPhone),
  nativeShare: async () => { try { await navigator.share({ title: sendData.title, text: sendData.text }); } catch (e) { /* annullato */ } },
  copySend: () => copyText(sendData.text),

  // ---- diario e resoconto
  report: () => pushSheet(sheetReport),
  printReport: () => {
    $('#print-root').innerHTML = reportHTML();
    setTimeout(() => window.print(), 50);
  },
  shareReport: () => openSend('Resoconto per il medico', reportText(), S.settings.doctorPhone),

  // ---- misure
  measureNew: () => { mEntry = { type: 'pressione', personId: defPerson(), fixed: false }; pushSheet(sheetMeasureEntry); },
  measureEnter: (d) => {
    const x = measuresOn().find((y) => y.k === d.k);
    if (!x) return;
    mEntry = { type: x.r.type, personId: x.personId, dk: d.dk, k: d.k, fixed: true };
    pushSheet(sheetMeasureEntry);
  },
  mEntryType: (d) => { mEntry.type = d.arg; renderSheet(true); },
  mEntryPerson: (d) => { mEntry.personId = d.arg; renderSheet(true); },
  measureSave: async () => {
    const T = MTYPES[mEntry.type], v = {};
    for (const [f, label, opt] of T.fields) {
      const n = parseNum($('#m-' + f)?.value);
      if (n == null || n <= 0) {
        if (opt) continue;
        toast(`Scrivi: ${label.toLowerCase()}`); $('#m-' + f)?.focus(); return;
      }
      v[f] = round2(n);
    }
    const odd = Object.entries(v).some(([f, n]) => { const r = MRANGE[f === 'val' ? mEntry.type : f]; return r && (n < r[0] || n > r[1]); })
      || (v.sys && v.dia && v.dia >= v.sys);
    if (odd && !(await confirmBox(`Il valore <b>${esc(mFmt(mEntry.type, v))}</b> sembra strano. È giusto?`, 'Sì, è giusto', 'Correggo'))) return;
    addMeasureValue(mEntry.type, mEntry.personId, v);
    if (mEntry.k) markMeasure(mEntry.dk, mEntry.k, { taken: Date.now(), id: S.mlog[S.mlog.length - 1].id });
    closeSheets();
    toast(`✓ Salvata: ${mFmt(mEntry.type, v)}`);
  },
  measureSkip: () => {
    if (mEntry.k) markMeasure(mEntry.dk, mEntry.k, { skipped: Date.now() });
    closeSheets();
  },
  measureUndo: async (d) => {
    const rec = S.mdone[d.dk]?.[d.k];
    if (!rec) return;
    if (!(await confirmBox(rec.taken ? 'Vuoi annullare questa misura? Il valore scritto verrà cancellato.' : 'Vuoi togliere "saltata"?', 'Sì, annulla', 'No'))) return;
    if (rec.id) S.mlog = S.mlog.filter((x) => x.id !== rec.id);
    delete S.mdone[d.dk][d.k];
    save(); render();
  },
  measureDel: async (d) => {
    const x = S.mlog.find((y) => y.id === d.id);
    if (!x) return;
    if (!(await confirmBox(`Cancellare il valore <b>${esc(mFmt(x.type, x.v))}</b> di ${fmtWhen(x.at)}?`, 'Sì, cancella', 'No'))) return;
    S.mlog = S.mlog.filter((y) => y.id !== d.id);
    save(); render();
  },
  measureRemNew: () => {
    mDraft = { id: null, type: 'pressione', times: ['08:00'], days: [], personId: defPerson() };
    mMeta = {};
    pushSheet(sheetMeasureRem);
  },
  measureRemEdit: (d) => {
    const r = S.measures.find((x) => x.id === d.id);
    if (!r) return;
    mDraft = JSON.parse(JSON.stringify(r));
    mMeta = { someDays: !!(r.days && r.days.length) };
    pushSheet(sheetMeasureRem);
  },
  mRemType: (d) => { mDraft.type = d.arg; renderSheet(true); },
  mRemSave: () => {
    const r = mDraft;
    r.times = [...new Set(r.times)].sort();
    if (!r.times.length) { toast('Scegli almeno un orario'); return; }
    if (mMeta.someDays && !r.days.length) { toast('Scegli almeno un giorno'); return; }
    if (r.id) { const i = S.measures.findIndex((x) => x.id === r.id); S.measures[i] = r; }
    else { r.id = uid(); r.createdAt = Date.now(); S.measures.push(r); }
    save(); afterChange();
    closeSheets();
    toast('✓ Promemoria salvato');
  },
  mRemDelete: async () => {
    if (!(await confirmBox('Vuoi eliminare questo promemoria?', 'Sì, elimina', 'No'))) return;
    S.measures = S.measures.filter((x) => x.id !== mDraft.id);
    save(); afterChange();
    closeSheets();
  },

  // ---- impostazioni
  setSize: (d) => { S.settings.size = d.arg; save(); render(); renderSheet(true); },
  toggleSetting: async (d) => {
    const k = d.key, st = S.settings;
    if (k === 'simple' && !st.simple) {
      if (!st.pin && !(await choosePin())) return;
      st.simple = true; unlockedUntil = Date.now() + UNLOCK_MIN * 60000;
      toast(`✓ Attiva. Le modifiche restano aperte ancora ${UNLOCK_MIN} minuti`);
    } else st[k] = !st[k];
    save();
    if (k === 'wake') applyWake();
    if (k === 'voiceConfirm' && st.voiceConfirm) A.voiceTest();
    renderSheet(true);
  },
  changePin: async () => { if (await choosePin()) renderSheet(true); },
  personAdd: () => {
    S.people.push({ id: 'p' + uid(), name: '', color: PERSON_COLORS[S.people.length % PERSON_COLORS.length] });
    save(); renderSheet(true);
    setTimeout(() => { const l = document.querySelectorAll('[data-person]'); l[l.length - 1]?.focus(); }, 60);
  },
  personDelete: async (d) => {
    const p = personById(d.id), n = S.meds.filter((m) => m.personId === p.id).length;
    const name = esc(p.name || 'questa persona');
    const msg = n ? `<b>${name}</b> ha ${n === 1 ? '1 medicina' : n + ' medicine'}. Togliendo la persona verranno cancellate anche le sue medicine e misure. Vuoi continuare?` : `Vuoi togliere <b>${name}</b>?`;
    if (!(await confirmBox(msg, 'Sì, togli', 'No'))) return;
    const keep = (x) => x.personId !== p.id;
    S.meds = S.meds.filter(keep); S.measures = S.measures.filter(keep); S.mlog = S.mlog.filter(keep);
    S.people = S.people.filter((x) => x.id !== p.id);
    if (viewPerson === p.id || !multi()) viewPerson = 'all';
    save(); afterChange(); renderSheet(true);
  },
  toggleCare: async () => {
    const c = S.settings.care;
    if (!c.on) {
      if (!c.topic) c.topic = newTopic();
      c.on = true; save();
      renderSheet(true);
      careSync(true);
      toast('✓ Attivo: ora manda le istruzioni al familiare');
    } else {
      if (!(await confirmBox('Spegnere gli avvisi al familiare?', 'Sì, spegni', 'No'))) return;
      c.on = false; save();
      renderSheet(true);
      careOff();
    }
  },
  careShare: () => openSend('Istruzioni per il familiare', careInstructions(), S.settings.phone),
  careTest: async () => {
    toast('Mando l\'avviso di prova…');
    toast((await careTest()) ? '✓ Avviso di prova mandato' : '⚠️ Non riesco a mandarlo: controlla internet');
  },
  careDelay: (d) => { S.settings.care.delay = +d.arg; save(); renderSheet(true); careSync(true); },
  careNamesToggle: () => { const c = S.settings.care; c.names = !c.names; save(); renderSheet(true); careSync(true); },
  exportData: async () => {
    const json = JSON.stringify(S);
    if (NATIVE) {   // nell'app Android non si possono scaricare file: la copia va negli appunti
      try { await navigator.clipboard.writeText(json); toast('✓ Copia messa negli appunti: incollala in una nota o in una email per conservarla'); }
      catch (e) { toast('Non riesco a copiare'); }
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `le-mie-medicine-${dayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('✓ Copia salvata nei Download');
  },
  importData: async () => {
    const restore = async (text) => {
      let d;
      try { d = JSON.parse(String(text).trim()); if (!d || !Array.isArray(d.meds)) throw new Error('formato'); }
      catch (e) { toast('Copia non valida'); return; }
      if (!(await confirmBox('Sostituire i dati attuali con quelli della copia?', 'Sì, ripristina', 'No'))) return;
      S = migrate(d); viewPerson = 'all';
      save(); afterChange(); closeSheets();
      toast('✓ Dati ripristinati');
    };
    // nell'app Android la copia di sicurezza è un testo negli appunti: si può incollare
    if (NATIVE && (await confirmBox('Da dove prendo la copia di sicurezza?', '📋 Incollo il testo', '📂 Da un file'))) {
      const text = await dialog(`<p>Incolla qui il testo della copia di sicurezza</p>
        <textarea class="big" id="imp-txt" rows="5" autocomplete="off"></textarea>
        <div class="row2 mt"><button class="btn" id="dlg-no">Annulla</button><button class="btn primary" id="dlg-yes">Ripristina</button></div>`, (close) => {
        $('#dlg-no').onclick = () => close(null);
        $('#dlg-yes').onclick = () => close($('#imp-txt').value);
      });
      if (text) await restore(text);
      return;
    }
    const inp = $('#file-json');
    inp.value = '';
    inp.onchange = async () => { try { await restore(await inp.files[0].text()); } catch (e) { toast('File non valido'); } };
    inp.click();
  },
  resetAll: async () => {
    if (!(await confirmBox('Cancellare <b>tutte</b> le medicine, le misure e il diario? Non si può tornare indietro.', 'Sì, cancella tutto', 'No'))) return;
    if (S.settings.care.on) careOff();
    S = defaults(); viewPerson = 'all'; unlockedUntil = 0;
    save(); syncNative(); closeSheets();
    toast('Dati cancellati');
  },
};

function bindInput(el) {
  if (el.dataset.person) {
    const p = S.people.find((x) => x.id === el.dataset.person);
    if (p) { p.name = el.value.trim(); save(); }
    return;
  }
  const path = el.dataset.bind;
  if (!path) return;
  let v = el.value;
  if (el.type === 'number') v = parseNum(v) ?? 0;
  if (path.startsWith('settings.')) { S.settings[path.slice(9)] = v; save(); return; }
  const o = ed().o;
  if (!o) return;
  o[path] = v;
  if (path === 'name' && o === draft) suggestNames(v);
}

// ---------------------------------------------------------------- schermo sempre acceso
let wakeLock = null;
async function applyWake() {
  try {
    if (S.settings.wake && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      if (!wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    } else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { /* non supportato */ }
}

// ---------------------------------------------------------------- tocchi sulle notifiche
function handleNotif(d) {
  if (!d || d.type !== 'notif') return;
  if (d.stock) { closeSheets(); setTab('scorte'); return; }
  if (!d.dk || !d.t || d.dk !== dayKey()) return;
  if (d.action === 'taken') {
    pendingInSlot(d.dk, d.t).forEach((x) => markTaken(x.dk, x.k));
    if (alarm && alarm.t === d.t) closeAlarm();
    render(); toast('✓ Segnato come preso');
  } else if (d.action === 'snooze') {
    S.snooze[snoozeKey(d.dk, d.t)] = Date.now() + SNOOZE_MIN * 60000; save();
    if (alarm && alarm.t === d.t) closeAlarm();
    syncNative();
  }
}

// ---------------------------------------------------------------- avvio
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'A') return;
  const name = el.dataset.act, fn = A[name];
  if (!fn) return;
  e.preventDefault();
  if (isLocked() && (PROTECTED.has(name) || (name === 'tab' && el.dataset.arg === 'farmaci')) && !(await askPin())) return;
  fn(el.dataset, el, e);
});
document.addEventListener('input', (e) => { const el = e.target.closest('[data-bind],[data-person]'); if (el) bindInput(el); });
document.addEventListener('change', (e) => { const el = e.target.closest('[data-change]'); if (el && A[el.dataset.change]) A[el.dataset.change](el.dataset, el, e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'aic') A.codeSearch(); });
document.addEventListener('pointerdown', () => audio(), { passive: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { applyWake(); tick(); careSync(false); } });
if ('speechSynthesis' in window) speechSynthesis.getVoices();

(async function boot() {
  closeDays();
  render(); updateClock();
  if (!NATIVE && 'serviceWorker' in navigator && location.protocol !== 'file:') {
    try { swReg = await navigator.serviceWorker.register('sw.js'); } catch (e) { /* */ }
    navigator.serviceWorker.addEventListener('message', (e) => handleNotif(e.data));
  }
  const q = new URLSearchParams(location.search);
  if (q.get('notif')) {
    handleNotif({ type: 'notif', action: q.get('notif'), dk: q.get('dk'), t: q.get('t'), stock: q.get('stock') });
    history.replaceState(null, '', location.pathname);
  }
  await initNative();
  syncNative();
  render();
  applyWake();
  careSync(true);
  tick();
  setInterval(tick, 10000);
})();
