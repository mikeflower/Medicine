'use strict';
/* =====================================================================
   Le mie medicine — promemoria semplice per prendere le medicine
   - allarme all'orario (suono, voce, vibrazione, notifica)
   - inserimento da descrizione (anche a voce), foto della scatola, codice AIC
   - magazzino scorte con avviso "da ordinare"
   Tutti i dati restano sul telefono (localStorage).
   ===================================================================== */

// ---------------------------------------------------------------- costanti
const AIFA_API = 'https://api.aifa.gov.it/aifa-bdf-eif-be/1.0.0/formadosaggio/ricerca';
const AIFA_SITE = 'https://medicinali.aifa.gov.it/it/#/it/risultati?query=';
const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
const KEY = 'lemiemedicine.v1';
const LATE_LIMIT = 120;   // minuti: oltre questo la dose risulta "non presa" e l'allarme smette
const SNOOZE_MIN = 10;    // "ricordamelo tra…"
const RE_RING_MIN = 5;    // se l'allarme resta aperto, risuona ogni 5 minuti
const RING_SECONDS = 45;  // durata di ogni squillo

const PRESETS = [
  { t: '08:00', label: 'Mattina', icon: '🌅' },
  { t: '13:00', label: 'Pranzo', icon: '☀️' },
  { t: '17:00', label: 'Pomeriggio', icon: '🌤️' },
  { t: '20:00', label: 'Sera', icon: '🌙' },
  { t: '22:00', label: 'Notte', icon: '🛏️' },
];
// plurale -> singolare
const UNITS = {
  compresse: 'compressa', capsule: 'capsula', bustine: 'bustina', gocce: 'goccia', ml: 'ml',
  cucchiaini: 'cucchiaino', cerotti: 'cerotto', fiale: 'fiala', supposte: 'supposta',
  spruzzi: 'spruzzo', 'unità': 'unità', iniezioni: 'iniezione',
};
const FEMININE = new Set(['compresse', 'capsule', 'bustine', 'gocce', 'fiale', 'supposte', 'unità', 'iniezioni']);
const COUNTABLE = new Set(['compresse', 'capsule', 'bustine', 'cerotti', 'fiale', 'supposte']);
const COLORS = ['#d32f2f', '#1976d2', '#388e3c', '#f9a825', '#7b1fa2', '#ef6c00', '#5d4037', '#455a64'];
const DAYS = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const NOTE_CHIPS = ['Dopo mangiato', 'Prima di mangiare', 'A stomaco vuoto', "Con un bicchiere d'acqua"];

// ---------------------------------------------------------------- utilità
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const round2 = (n) => Math.round(n * 100) / 100;
const fmtNum = (n) => String(round2(Number(n) || 0)).replace('.', ',');
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s\-/(])([a-zà-ù])/g, (m, a, b) => a + b.toUpperCase());
const fmtDate = (k) => new Date(k + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtDay = (d) => d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });

function period(t) {
  const h = Math.floor(toMin(t) / 60);
  if (h >= 5 && h < 11) return PRESETS[0];
  if (h >= 11 && h < 15) return PRESETS[1];
  if (h >= 15 && h < 19) return PRESETS[2];
  if (h >= 19 && h < 22) return PRESETS[3];
  return PRESETS[4];
}
function fmtDuration(min) {
  if (min < 1) return 'meno di un minuto';
  const h = Math.floor(min / 60), m = min % 60, p = [];
  if (h) p.push(h === 1 ? '1 ora' : `${h} ore`);
  if (m) p.push(m === 1 ? '1 minuto' : `${m} minuti`);
  return p.join(' e ');
}
function unitFromText(s) {
  s = (s || '').toLowerCase();
  if (/compress|pastigl|pillol|confett/.test(s)) return 'compresse';
  if (/capsul|perl/.test(s)) return 'capsule';
  if (/bustin|granulat|polvere/.test(s)) return 'bustine';
  if (/gocc/.test(s)) return 'gocce';
  if (/cerott/.test(s)) return 'cerotti';
  if (/suppost/.test(s)) return 'supposte';
  if (/fial|iniett|siring/.test(s)) return 'fiale';
  if (/spray|spruzz|puff|nebuliz|inalat/.test(s)) return 'spruzzi';
  if (/cucchiai/.test(s)) return 'cucchiaini';
  if (/(^|\s)ml(\s|$)|millilitr|sciropp|sospension|soluzion/.test(s)) return 'ml';
  if (/unità|(^|\s)ui(\s|$)/.test(s)) return 'unità';
  return '';
}
const unitLabel = (m, n) => (Number(n) === 1 ? UNITS[m.unit] || m.unit : m.unit);
const medName = (m) => [m.name, m.strength].filter(Boolean).join(' ');
function doseText(m) {
  const n = Number(m.unitsPerDose) || 1, one = UNITS[m.unit] || m.unit;
  if (n === 0.5) return `mezza ${one}`;
  if (n === 1) return `1 ${one}`;
  return `${fmtNum(n)} ${m.unit}`;
}
function speakDose(m) {
  const n = Number(m.unitsPerDose) || 1, one = UNITS[m.unit] || m.unit;
  if (n === 0.5) return `mezza ${one}`;
  if (n === 1) return `${FEMININE.has(m.unit) ? 'una' : 'un'} ${one}`;
  return `${fmtNum(n)} ${m.unit}`;
}
function speakTime(t) {
  const [h, m] = t.split(':').map(Number);
  const hh = h === 0 ? 'mezzanotte' : h === 1 ? "l'una" : `le ${h}`;
  return m ? `${hh} e ${m}` : hh;
}

// ---------------------------------------------------------------- stato
function defaults() {
  return {
    meds: [], log: {}, snooze: {}, stockNotified: {},
    settings: { size: 'grande', sound: true, voice: true, wake: false, phone: '', contactName: '' },
  };
}
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (!d) return defaults();
    const base = defaults();
    return { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
  } catch (e) { return defaults(); }
}
let S = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('⚠️ Memoria piena: togli qualche foto'); }
}
function pruneOld() {
  const keys = Object.keys(S.log).sort();
  while (keys.length > 90) delete S.log[keys.shift()];
  const today = dayKey();
  for (const k of Object.keys(S.snooze)) if (!k.startsWith(today)) delete S.snooze[k];
}
const medById = (id) => S.meds.find((m) => m.id === id);
function newDraft(p = {}) {
  return {
    id: null, name: '', strength: '', unitsPerDose: 1, unit: 'compresse', times: ['08:00'], days: [],
    until: '', notes: '', photo: '', color: COLORS[S.meds.length % COLORS.length], aic: '', form: '',
    principio: '', trackStock: true, stock: 0, packSize: 0, alertDays: 7, ...p,
  };
}

// ---------------------------------------------------------------- calendario
function isActiveOn(m, d) {
  if (m.until && dayKey(d) > m.until) return false;
  if (m.days && m.days.length && !m.days.includes(d.getDay())) return false;
  return true;
}
function dosesOn(d = new Date()) {
  const dk = dayKey(d), log = S.log[dk] || {}, out = [];
  for (const m of S.meds) {
    if (!isActiveOn(m, d)) continue;
    for (const t of m.times) {
      // se la medicina è stata aggiunta dopo quell'orario, oggi non conta
      const when = new Date(d); when.setHours(0, toMin(t), 0, 0);
      if (m.createdAt && m.createdAt > when.getTime()) continue;
      const k = m.id + '|' + t;
      out.push({ m, t, k, dk, rec: log[k] });
    }
  }
  return out.sort((a, b) => toMin(a.t) - toMin(b.t) || a.m.name.localeCompare(b.m.name));
}
function groupSlots(doses) {
  const map = new Map();
  for (const x of doses) { if (!map.has(x.t)) map.set(x.t, []); map.get(x.t).push(x); }
  return [...map.entries()].map(([t, items]) => ({ t, items }));
}
function doseStatus(x) {
  if (x.rec?.taken) return 'taken';
  if (x.rec?.skipped) return 'skipped';
  const diff = nowMin() - toMin(x.t);
  if (diff < 0) return 'future';
  return diff <= LATE_LIMIT ? 'due' : 'missed';
}
const findDose = (dk, k) => (dk === dayKey() ? dosesOn().find((x) => x.k === k) : null);

// ---------------------------------------------------------------- scorte
function perDay(m) {
  const days = m.days && m.days.length ? m.days.length : 7;
  return (Number(m.unitsPerDose) || 1) * m.times.length * days / 7;
}
function daysLeft(m) { const p = perDay(m); return p ? Math.floor((m.stock || 0) / p) : Infinity; }
function daysToEnd(m) {
  if (!m.until) return Infinity;
  return Math.max(0, Math.ceil((new Date(m.until + 'T23:59:00') - new Date()) / 86400000));
}
function needsOrder(m) {
  if (!m.trackStock || !m.times.length) return false;
  if (m.until && daysToEnd(m) <= 0) return false;
  const dl = daysLeft(m);
  if (dl >= daysToEnd(m)) return false;
  return dl <= (m.alertDays ?? 7);
}
function stockText(m) {
  if ((m.stock || 0) <= 0) return 'finita';
  const dl = daysLeft(m);
  return `restano ${fmtNum(m.stock)} ${unitLabel(m, m.stock)} (${dl === 1 ? '1 giorno' : dl + ' giorni'})`;
}

// ---------------------------------------------------------------- assunzioni
function markTaken(dk, k) {
  const m = medById(k.split('|')[0]);
  S.log[dk] = S.log[dk] || {};
  if (S.log[dk][k]?.taken) return;
  S.log[dk][k] = { taken: Date.now() };
  if (m && m.trackStock) m.stock = Math.max(0, round2((m.stock || 0) - (Number(m.unitsPerDose) || 1)));
  save();
}
function undoDose(dk, k) {
  const rec = S.log[dk]?.[k];
  if (!rec) return;
  const m = medById(k.split('|')[0]);
  if (rec.taken && m && m.trackStock) m.stock = round2((m.stock || 0) + (Number(m.unitsPerDose) || 1));
  delete S.log[dk][k];
  save();
}
function skipDose(dk, k) {
  S.log[dk] = S.log[dk] || {};
  if (S.log[dk][k]?.taken) return;
  S.log[dk][k] = { skipped: Date.now() };
  save();
}

// ---------------------------------------------------------------- suono, voce, vibrazione
let AC = null;
function audio() {
  if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return null; AC = new C(); }
  if (AC.state === 'suspended') AC.resume().catch(() => {});
  return AC;
}
function chime() {
  const ac = audio(); if (!ac) return;
  const t0 = ac.currentTime + 0.02;
  [[988, 0], [784, 0.32], [988, 0.64]].forEach(([f, dt]) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = 'triangle'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + dt);
    g.gain.exponentialRampToValueAtTime(0.8, t0 + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.6);
    o.connect(g).connect(ac.destination);
    o.start(t0 + dt); o.stop(t0 + dt + 0.65);
  });
}
function speak(text) {
  if (!S.settings.voice || !('speechSynthesis' in window)) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'it-IT'; u.rate = 0.9;
    const v = speechSynthesis.getVoices().find((x) => (x.lang || '').toLowerCase().startsWith('it'));
    if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) { /* voce non disponibile */ }
}
const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* */ } };

// ---------------------------------------------------------------- notifiche
let swReg = null;
async function notify(title, body, tag, data = {}, actions = []) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const opts = { body, tag, renotify: true, requireInteraction: true, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', vibrate: [400, 200, 400, 200, 400], data };
  try {
    if (swReg) await swReg.showNotification(title, { ...opts, actions });
    else new Notification(title, { body, tag, icon: opts.icon });
  } catch (e) {
    try { new Notification(title, { body, tag }); } catch (e2) { /* */ }
  }
}
async function closeNotif(tag) {
  try { if (swReg) (await swReg.getNotifications({ tag })).forEach((n) => n.close()); } catch (e) { /* */ }
}

// Se l'app gira dentro Capacitor (versione installabile Android/iOS) usa gli allarmi nativi,
// che suonano anche ad app chiusa.
async function syncNative() {
  const LN = window.Capacitor?.Plugins?.LocalNotifications;
  if (!LN) return;
  try {
    await LN.requestPermissions();
    const pend = await LN.getPending();
    if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map((n) => ({ id: n.id })) });
    const list = [];
    const times = [...new Set(S.meds.flatMap((m) => m.times))];
    for (const t of times) {
      const meds = S.meds.filter((m) => m.times.includes(t));
      const [h, mi] = t.split(':').map(Number);
      const everyDay = meds.some((m) => !m.days || !m.days.length);
      const days = everyDay ? [null] : [...new Set(meds.flatMap((m) => m.days))];
      for (const wd of days) {
        list.push({
          id: h * 1000 + mi * 10 + (wd === null ? 9 : wd) + 1,
          title: '💊 È ora delle medicine',
          body: meds.map((m) => `${medName(m)} – ${doseText(m)}`).join(', '),
          schedule: { on: wd === null ? { hour: h, minute: mi } : { weekday: wd + 1, hour: h, minute: mi }, allowWhileIdle: true },
        });
      }
    }
    if (list.length) await LN.schedule({ notifications: list });
  } catch (e) { console.warn('Allarmi nativi non impostati', e); }
}

// ---------------------------------------------------------------- allarme
let alarm = null;        // { dk, t, test, lastRing, count }
let ringTimers = [];
const snoozeKey = (dk, t) => dk + '|' + t;
function pendingInSlot(dk, t) { return dosesOn().filter((x) => x.dk === dk && x.t === t && !x.rec); }
function findDueSlot() {
  const dk = dayKey();
  const due = dosesOn().filter((x) => doseStatus(x) === 'due');
  for (const g of groupSlots(due)) {
    const until = S.snooze[snoozeKey(dk, g.t)];
    if (until && Date.now() < until) continue;
    return { dk, t: g.t };
  }
  return null;
}
function alarmMeds() {
  if (!alarm) return [];
  if (alarm.test) return S.meds.length ? [S.meds[0]] : [newDraft({ name: 'Medicina di prova' })];
  return pendingInSlot(alarm.dk, alarm.t).map((x) => x.m);
}
function renderAlarm() {
  const meds = alarmMeds(), many = meds.length > 1;
  alarm.count = meds.length;
  $('#alarm').innerHTML = `<div class="alarm-box">
    <div class="bell" aria-hidden="true">⏰</div>
    <h1>${many ? 'È ora delle medicine' : 'È ora della medicina'}</h1>
    <div class="alarm-time">${alarm.t}</div>
    <ul class="alarm-list">${meds.map((m) => `<li>${pillPic(m, 'big')}<div><b>${esc(medName(m))}</b><span>${doseText(m)}${m.notes ? ' · ' + esc(m.notes) : ''}</span></div></li>`).join('')}</ul>
    <button class="btn success huge" data-act="alarmTaken">✓ ${many ? 'Le ho prese tutte' : "L'ho presa"}</button>
    <button class="btn snooze big" data-act="alarmSnooze">⏰ Ricordamelo tra ${SNOOZE_MIN} minuti</button>
    <button class="btn link" data-act="alarmSkip">Oggi non ${many ? 'le prendo' : 'la prendo'}</button>
  </div>`;
}
function openAlarm(slot, test = false) {
  alarm = { ...slot, test, lastRing: 0, count: 0 };
  renderAlarm();
  $('#alarm').hidden = false;
  document.body.classList.add('alarm-on');
  ring();
  if (!test) notifySlot(slot);
}
function ring() {
  if (!alarm) return;
  alarm.lastRing = Date.now();
  stopRing();
  const meds = alarmMeds();
  const say = `Sono ${speakTime(alarm.t)}. È ora di prendere ${meds.map((m) => `${m.name}, ${speakDose(m)}`).join('; ')}.`;
  for (let ms = 0; ms < RING_SECONDS * 1000; ms += 15000) {
    [0, 2000, 4000].forEach((d) => ringTimers.push(setTimeout(() => {
      if (!alarm) return;
      if (S.settings.sound) chime();
      vibrate([500, 250, 500]);
    }, ms + d)));
    ringTimers.push(setTimeout(() => alarm && speak(say), ms + 6000));
  }
}
function stopRing() {
  ringTimers.forEach(clearTimeout); ringTimers = [];
  try { speechSynthesis.cancel(); } catch (e) { /* */ }
  vibrate(0);
}
function closeAlarm() {
  if (!alarm) return;
  const a = alarm;
  stopRing();
  alarm = null;
  $('#alarm').hidden = true;
  $('#alarm').innerHTML = '';
  document.body.classList.remove('alarm-on');
  if (!a.test) closeNotif('slot-' + a.dk + '-' + a.t);
}
function notifySlot(slot) {
  const meds = pendingInSlot(slot.dk, slot.t).map((x) => x.m);
  if (!meds.length) return;
  notify(`💊 Sono le ${slot.t}: è ora delle medicine`,
    meds.map((m) => `${medName(m)} – ${doseText(m)}`).join('\n'),
    'slot-' + slot.dk + '-' + slot.t, { dk: slot.dk, t: slot.t },
    [{ action: 'taken', title: '✓ Presa' }, { action: 'snooze', title: `⏰ Tra ${SNOOZE_MIN} minuti` }]);
}
function checkStockAlerts() {
  const today = dayKey(), h = new Date().getHours();
  if (h < 9 || h >= 21) return;  // niente avvisi di notte
  for (const m of S.meds) {
    if (!needsOrder(m) || S.stockNotified[m.id] === today) continue;
    S.stockNotified[m.id] = today;
    save();
    notify('🛒 Medicina da ordinare', `${medName(m)}: ${stockText(m)}.`, 'stock-' + m.id, { stock: m.id });
  }
}

// ---------------------------------------------------------------- orologio e ciclo
let lastMinute = -1;
function updateClock() {
  const d = new Date();
  $('#clock-time').textContent = hhmm(d);
  $('#clock-date').textContent = fmtDay(d);
}
function tick() {
  updateClock();
  if (alarm && !alarm.test) {
    const late = alarm.dk !== dayKey() || nowMin() - toMin(alarm.t) > LATE_LIMIT;
    const left = pendingInSlot(alarm.dk, alarm.t).length;
    if (late || !left) closeAlarm();
    else {
      if (left !== alarm.count) renderAlarm();
      if (Date.now() - alarm.lastRing > RE_RING_MIN * 60000) { ring(); notifySlot(alarm); }
    }
  }
  if (!alarm) { const s = findDueSlot(); if (s) openAlarm(s); }
  const m = nowMin();
  if (m !== lastMinute) {
    lastMinute = m;
    if (!sheetStack.length) render();
    checkStockAlerts();
  }
}

// ---------------------------------------------------------------- viste
let tab = 'oggi';
function pillPic(m, cls = '') {
  return m.photo
    ? `<img class="pill-img ${cls}" src="${esc(m.photo)}" alt="Foto di ${esc(m.name)}" data-act="zoom" data-id="${esc(m.id || '')}">`
    : `<span class="pill-ico ${cls}" style="--c:${esc(m.color || '#1976d2')}" aria-hidden="true"><i></i></span>`;
}
function activationCard() {
  if (!('Notification' in window) || Notification.permission !== 'default') return '';
  return `<button class="banner info" data-act="activate"><span>🔔</span><span><b>Attiva gli avvisi</b><br>Tocca qui per ricevere l'allarme anche quando usi altre app</span></button>`;
}
function doseRow(x) {
  const st = doseStatus(x), m = x.m, a = `data-dk="${x.dk}" data-k="${esc(x.k)}"`;
  const at = x.rec?.taken ? hhmm(new Date(x.rec.taken)) : '';
  const btn = {
    taken: `<button class="state taken" data-act="undo" ${a}>✓ Presa<small>alle ${at}</small></button>`,
    skipped: `<button class="state skipped" data-act="undo" ${a}>Saltata<small>annulla</small></button>`,
    due: `<button class="state due" data-act="take" ${a}>Prendi<small>adesso</small></button>`,
    missed: `<button class="state missed" data-act="take" ${a}>Non presa<small>tocca se presa</small></button>`,
    future: `<button class="state future" data-act="take" ${a}>Segna<small>presa</small></button>`,
  }[st];
  return `<div class="dose ${st}">${pillPic(m)}<div class="info"><div class="name">${esc(medName(m))}</div><div class="sub">${doseText(m)}${m.notes ? ' · ' + esc(m.notes) : ''}</div></div>${btn}</div>`;
}
function viewOggi() {
  if (!S.meds.length) {
    return `${activationCard()}<div class="card welcome">
      <h2>Benvenuto! 👋</h2>
      <p>Questa app ti ricorda <b>quando prendere le medicine</b> e ti avvisa <b>quando stanno per finire</b>.</p>
      <button class="btn primary huge" data-act="addMed">＋ Aggiungi la prima medicina</button>
      <button class="btn link" data-act="loadDemo">Prova con un esempio</button>
      <p class="disclaimer">L'app è solo un promemoria: non sostituisce il medico o il farmacista.</p>
    </div>`;
  }
  const doses = dosesOn(), groups = groupSlots(doses);
  const taken = doses.filter((x) => x.rec?.taken).length;
  const toOrder = S.meds.filter(needsOrder);
  let h = activationCard();
  if (toOrder.length) {
    h += `<button class="banner warn" data-act="tab" data-arg="scorte"><span>🛒</span><span><b>${toOrder.length === 1 ? '1 medicina sta finendo' : toOrder.length + ' medicine stanno finendo'}</b><br>Tocca qui per vedere cosa ordinare</span></button>`;
  }
  const now = groups.find((g) => g.items.some((x) => doseStatus(x) === 'due'));
  const next = groups.find((g) => toMin(g.t) > nowMin() && g.items.some((x) => !x.rec));
  if (now) {
    h += `<div class="card next now"><div class="next-label">⏰ Da prendere adesso</div><div class="next-time">${now.t}</div><div class="next-names">${now.items.filter((x) => doseStatus(x) === 'due').map((x) => esc(medName(x.m))).join(', ')}</div></div>`;
  } else if (next) {
    h += `<div class="card next"><div class="next-label">Prossima medicina</div><div class="next-time">alle ${next.t}</div><div class="next-in">tra ${fmtDuration(toMin(next.t) - nowMin())}</div><div class="next-names">${next.items.filter((x) => !x.rec).map((x) => esc(medName(x.m))).join(', ')}</div></div>`;
  } else if (doses.length && taken === doses.length) {
    h += `<div class="card next done">🎉 <b>Bravo!</b> Per oggi hai preso tutte le medicine.</div>`;
  } else if (!doses.length) {
    h += `<div class="card next done">Oggi non ci sono medicine da prendere. 😊</div>`;
  } else {
    const missed = doses.filter((x) => doseStatus(x) === 'missed').length;
    h += missed
      ? `<div class="card next now"><div class="next-label">⚠️ ${missed === 1 ? '1 medicina non risulta presa' : missed + ' medicine non risultano prese'} oggi.</div><div>Se le hai prese, toccale qui sotto.</div></div>`
      : `<div class="card next"><div class="next-label">Per oggi non ci sono altre medicine.</div></div>`;
  }
  if (doses.length) {
    h += `<div class="progress-line">Oggi: <b>${taken} su ${doses.length}</b> prese<div class="bar"><i style="width:${Math.round(taken / doses.length * 100)}%"></i></div></div>`;
  }
  for (const g of groups) {
    const p = period(g.t);
    h += `<h2 class="section">${p.icon} <span class="slot-time">${g.t}</span> <small>${p.label}</small></h2>`;
    h += g.items.map(doseRow).join('');
  }
  return h;
}
function daysText(m) {
  if (!m.days || !m.days.length) return 'tutti i giorni';
  return [...m.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join(', ');
}
function viewFarmaci() {
  let h = `<button class="btn primary huge" data-act="addMed">＋ Aggiungi medicina</button>`;
  if (!S.meds.length) return h + `<p class="empty">Non hai ancora inserito medicine.</p>`;
  h += `<h2 class="section">Le tue medicine (${S.meds.length})</h2>`;
  for (const m of [...S.meds].sort((a, b) => a.name.localeCompare(b.name))) {
    h += `<div class="card">
      <div class="med-top">${pillPic(m)}<div><div class="name">${esc(medName(m))}</div><div class="sub">${doseText(m)} · ${daysText(m)}</div></div></div>
      <div class="chips times">${m.times.map((t) => `<span class="tchip">${period(t).icon} ${t}</span>`).join('')}</div>
      ${m.notes ? `<div class="note">📝 ${esc(m.notes)}</div>` : ''}
      ${m.until ? `<div class="note">📅 Fino al ${fmtDate(m.until)}</div>` : ''}
      <div class="row2"><button class="btn" data-act="editMed" data-id="${m.id}">✏️ Modifica</button><a class="btn" href="${AIFA_SITE + encodeURIComponent(m.aic || m.name)}" target="_blank" rel="noopener">📄 Foglietto</a></div>
    </div>`;
  }
  return h;
}
function viewScorte() {
  if (!S.meds.length) return `<p class="empty">Aggiungi prima le medicine.</p><button class="btn primary huge" data-act="addMed">＋ Aggiungi medicina</button>`;
  const list = S.meds.filter((m) => m.trackStock).sort((a, b) => daysLeft(a) - daysLeft(b));
  const other = S.meds.filter((m) => !m.trackStock);
  const toOrder = list.filter(needsOrder);
  let h = '';
  if (toOrder.length) {
    h += `<div class="card order"><h2>🛒 Da ordinare</h2><ul>${toOrder.map((m) => `<li><b>${esc(medName(m))}</b>: ${stockText(m)}</li>`).join('')}</ul>
      <button class="btn primary big" data-act="shareOrder">📤 Manda la lista${S.settings.contactName ? ' a ' + esc(S.settings.contactName) : ''}</button>
      ${S.settings.phone ? `<a class="btn" href="tel:${esc(S.settings.phone)}">📞 Chiama ${esc(S.settings.contactName || S.settings.phone)}</a>` : ''}</div>`;
  } else if (list.length) {
    h += `<div class="card ok-card">✅ Tutto a posto: nessuna medicina sta per finire.</div>`;
  }
  for (const m of list) {
    const dl = daysLeft(m), st = (m.stock || 0) <= 0 ? 'empty' : needsOrder(m) ? 'low' : 'ok';
    const full = Math.max(m.packSize || 0, m.stock || 0, 1);
    const end = new Date(); end.setDate(end.getDate() + dl);
    h += `<div class="card stock ${st}">${pillPic(m)}<div>
      <div class="name">${esc(medName(m))}</div>
      <div class="big-num">Ne restano <b>${fmtNum(m.stock)}</b> ${unitLabel(m, m.stock)}</div>
      <div class="bar"><i style="width:${Math.min(100, Math.round((m.stock || 0) / full * 100))}%"></i></div>
      <div class="sub">${st === 'empty' ? '<span class="badge bad">FINITA</span>' : dl === Infinity ? '' : `Bastano per <b>${dl === 1 ? '1 giorno' : dl + ' giorni'}</b> (fino a ${fmtDay(end)})`} ${st === 'low' ? '<span class="badge bad">DA ORDINARE</span>' : ''}</div>
    </div>
    <div class="row2"><button class="btn success" data-act="restock" data-id="${m.id}">＋ Comprata${m.packSize ? ` (+${m.packSize})` : ''}</button><button class="btn" data-act="fixStock" data-id="${m.id}">✏️ Correggi</button></div>
    </div>`;
  }
  if (other.length) h += `<h2 class="section">Senza conteggio</h2><p class="sub">${other.map((m) => esc(medName(m))).join(', ')}</p>`;
  return h;
}
function render() {
  document.documentElement.classList.toggle('size-xl', S.settings.size === 'xl');
  $('#view').innerHTML = tab === 'oggi' ? viewOggi() : tab === 'farmaci' ? viewFarmaci() : viewScorte();
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.arg === tab));
  const n = S.meds.filter(needsOrder).length, badge = $('#scorte-badge');
  badge.hidden = !n; badge.textContent = n;
}
function setTab(t) { tab = t; render(); window.scrollTo(0, 0); }

// ---------------------------------------------------------------- pannelli (con tasto "indietro" del telefono)
let sheetStack = [], curSheet = null, ignorePop = false;
function renderSheet(keepScroll) {
  const root = $('#sheet-root');
  if (!sheetStack.length) { root.innerHTML = ''; curSheet = null; document.body.classList.remove('sheet-open'); render(); return; }
  const prev = keepScroll ? $('.sheet-body', root)?.scrollTop || 0 : 0;
  const s = sheetStack[sheetStack.length - 1]();
  curSheet = s;
  root.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(s.title)}">
    <header class="sheet-head"><button class="back" data-act="back">← Indietro</button><h1>${esc(s.title)}</h1></header>
    <div class="sheet-body">${s.body}</div>${s.foot ? `<footer class="sheet-foot">${s.foot}</footer>` : ''}</div>`;
  document.body.classList.add('sheet-open');
  if (keepScroll) $('.sheet-body', root).scrollTop = prev;
  s.onMount && s.onMount();
}
function pushSheet(fn) { sheetStack.push(fn); history.pushState({ sheet: sheetStack.length }, ''); renderSheet(); }
function replaceSheet(fn) { if (!sheetStack.length) return pushSheet(fn); sheetStack[sheetStack.length - 1] = fn; renderSheet(); }
function popSheet() { curSheet?.onClose && curSheet.onClose(); sheetStack.pop(); renderSheet(); }
function closeSheets() {
  const n = sheetStack.length;
  curSheet?.onClose && curSheet.onClose();
  sheetStack = []; renderSheet();
  if (n) { ignorePop = true; history.go(-n); }
}
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  if (sheetStack.length) popSheet();
});

// ---------------------------------------------------------------- finestre
let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}
function confirmBox(html, yes = 'Sì', no = 'No') {
  return new Promise((res) => {
    const root = $('#dialog-root');
    root.innerHTML = `<div class="dialog-bg"><div class="dialog" role="alertdialog"><p>${html}</p><div class="row2"><button class="btn" id="dlg-no">${no}</button><button class="btn primary" id="dlg-yes">${yes}</button></div></div></div>`;
    $('#dlg-no').onclick = () => { root.innerHTML = ''; res(false); };
    $('#dlg-yes').onclick = () => { root.innerHTML = ''; res(true); };
  });
}
function numberBox(html, value) {
  return new Promise((res) => {
    const root = $('#dialog-root');
    root.innerHTML = `<div class="dialog-bg"><div class="dialog" role="dialog"><p>${html}</p>
      <div class="stepper"><button id="nb-minus" aria-label="Meno">−</button><input class="big" id="nb-val" type="number" inputmode="decimal" min="0" value="${value}"><button id="nb-plus" aria-label="Più">+</button></div>
      <div class="row2 mt"><button class="btn" id="dlg-no">Annulla</button><button class="btn primary" id="dlg-yes">OK</button></div></div></div>`;
    const inp = $('#nb-val');
    const get = () => Math.max(0, parseFloat(String(inp.value).replace(',', '.')) || 0);
    $('#nb-minus').onclick = () => { inp.value = Math.max(0, get() - 1); };
    $('#nb-plus').onclick = () => { inp.value = get() + 1; };
    $('#dlg-no').onclick = () => { root.innerHTML = ''; res(null); };
    $('#dlg-yes').onclick = () => { const v = get(); root.innerHTML = ''; res(v); };
  });
}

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

// ---------------------------------------------------------------- schermate di inserimento
let draft = null, draftMeta = {}, describeText = '', recog = null, suggInfos = [], suggTimer = null, suggSeq = 0;

function sheetAddChooser() {
  return {
    title: 'Aggiungi medicina',
    body: `<p class="lead">Come vuoi inserirla?</p>
      <button class="choice" data-act="addDescribe"><span class="ico">🗣️</span><span><b>Dilla a voce o scrivila</b><small>Es. "Cardioaspirina, una compressa la mattina"</small></span></button>
      <button class="choice" data-act="addPhoto"><span class="ico">📷</span><span><b>Fai una foto alla scatola</b><small>Leggo io il nome</small></span></button>
      <button class="choice" data-act="addCode"><span class="ico">🔢</span><span><b>Usa il codice sulla scatola</b><small>Codice AIC o codice a barre</small></span></button>
      <button class="choice" data-act="addManual"><span class="ico">✏️</span><span><b>Compila a mano</b><small>Inserisci tu i dati</small></span></button>`,
  };
}
function sheetDescribe() {
  const canMic = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  return {
    title: 'Descrivi la medicina',
    body: `<p class="lead">Dimmi il <b>nome</b>, <b>quanto</b> ne prendi e <b>quando</b>.</p>
      ${canMic ? `<button class="btn primary huge mic" id="mic-btn" data-act="mic">🎤 Tocca e parla</button>` : ''}
      <textarea class="big" id="desc" rows="4" placeholder="Es. Cardioaspirina 100 mg, una compressa la mattina dopo colazione. Ne ho 30.">${esc(describeText)}</textarea>
      <div class="examples"><b>Esempi:</b><ul>
        <li>Eutirox 50, una compressa alle 7 a stomaco vuoto</li>
        <li>Ramipril 5 mg mezza compressa mattina e sera, ne ho 28</li>
        <li>Vitamina D 10 gocce la domenica</li></ul></div>`,
    foot: `<button class="btn primary big" data-act="describeNext">Avanti ➜</button>`,
    onClose: () => { if (recog) recog.abort(); },
  };
}
function sheetReading() {
  return {
    title: 'Leggo la scatola',
    reading: true,
    body: `<img class="reading-photo" src="${draft.photo}" alt="Foto della scatola">
      <p class="lead center" id="ocr-msg">Un momento…</p>
      <div class="progress"><i id="ocr-bar"></i></div>
      <p class="hint center">La prima volta può servire più di un minuto.</p>
      <button class="btn" data-act="ocrSkip">Salta, scrivo io il nome</button>`,
  };
}
function sheetPickName() {
  const { lines, found } = photoResult;
  return {
    title: 'Qual è il nome?',
    body: `<img class="reading-photo" src="${draft.photo}" alt="Foto della scatola" style="max-height:25vh">
      ${found.length ? `<p class="lead">Ho trovato queste medicine. <b>Tocca quella giusta:</b></p>
        ${found.map((x, i) => `<button class="choice found" data-act="pickFound" data-i="${i}"><span class="ico">✅</span><span><b>${esc(x.name)} ${esc(x.strength)}</b><small>${esc(x.form)}</small></span></button>`).join('')}` : ''}
      ${lines.length ? `<p class="lead">${found.length ? 'Oppure una di queste scritte:' : 'Ho letto queste scritte. Qual è il nome?'}</p>
        <div class="chips">${lines.map((l, i) => `<button class="chip" data-act="pickLine" data-i="${i}">${esc(l)}</button>`).join('')}</div>` : '<p class="lead">Non riesco a leggere bene le scritte.</p>'}
      <button class="btn mt" data-act="ocrSkip">✏️ Nessuno, lo scrivo io</button>`,
  };
}
function sheetCode() {
  const canScan = 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
  return {
    title: 'Codice della medicina',
    body: `${canScan ? `<button class="btn primary huge" data-act="scanStart">📷 Inquadra il codice a barre</button><p class="or">oppure</p>` : ''}
      <div class="field"><label for="aic">Scrivi il codice AIC</label>
        <input id="aic" class="big code" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="Es. 012745093">
        <p class="hint">È un numero di <b>9 cifre</b> che inizia con 0. Lo trovi sulla scatola vicino alla scritta "AIC" o sotto il codice a barre.</p></div>
      <div id="code-msg"></div>`,
    foot: `<button class="btn primary big" data-act="codeSearch">🔎 Cerca</button>`,
  };
}
function stepper(f, v) {
  return `<div class="stepper"><button data-act="step" data-f="${f}" data-d="-1" aria-label="Meno">−</button><input class="big" type="number" inputmode="decimal" min="0" data-bind="${f}" id="f-${f}" value="${esc(v)}"><button data-act="step" data-f="${f}" data-d="1" aria-label="Più">+</button></div>`;
}
function sheetForm() {
  const d = draft, isEdit = !!d.id;
  const showDays = d.days.length || draftMeta.someDays, showUntil = d.until || draftMeta.untilOpen;
  return {
    title: isEdit ? 'Modifica medicina' : 'Nuova medicina',
    body: `${draftMeta.note ? `<div class="banner info"><span>ℹ️</span><span>${draftMeta.note}</span></div>` : ''}
      <div class="field photo-field">${d.photo ? `<img src="${esc(d.photo)}" class="form-photo" alt="Foto">` : pillPic(d, 'xl')}
        <div class="photo-btns"><button class="btn" data-act="formPhoto">📷 ${d.photo ? 'Cambia foto' : 'Aggiungi foto'}</button>${d.photo ? '<button class="btn link" data-act="formPhotoRemove">Togli la foto</button>' : ''}</div></div>

      <div class="field"><label for="f-name">Nome della medicina</label>
        <input id="f-name" class="big" data-bind="name" value="${esc(d.name)}" placeholder="Es. Cardioaspirina" autocomplete="off">
        <div id="sugg" class="sugg"></div></div>

      <div class="field"><label for="f-strength">Dosaggio <small>(facoltativo)</small></label>
        <input id="f-strength" class="big" data-bind="strength" value="${esc(d.strength)}" placeholder="Es. 100 mg"></div>

      <div class="field"><span class="label">Quanto ne prendi ogni volta?</span>
        ${stepper('unitsPerDose', d.unitsPerDose)}
        <select class="big mt" data-change="setUnit" aria-label="Unità">${Object.keys(UNITS).map((u) => `<option value="${u}" ${u === d.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></div>

      <div class="field"><span class="label">A che ora?</span>
        ${d.times.map((t, i) => `<div class="time-row"><span class="per">${period(t).icon} ${period(t).label}</span><input type="time" class="big" value="${t}" data-change="setTime" data-i="${i}" aria-label="Orario"><button class="x-btn" data-act="rmTime" data-i="${i}" aria-label="Togli orario">✕</button></div>`).join('') || '<p class="hint warn-txt">Scegli almeno un orario qui sotto.</p>'}
        <div class="chips mt">${PRESETS.filter((p) => !d.times.includes(p.t)).map((p) => `<button class="chip" data-act="addTime" data-arg="${p.t}">＋ ${p.icon} ${p.label} ${p.t}</button>`).join('')}<button class="chip" data-act="addTime" data-arg="">＋ Altro orario</button></div></div>

      <div class="field"><span class="label">Quali giorni?</span>
        <div class="chips"><button class="chip ${showDays ? '' : 'on'}" data-act="allDays">Tutti i giorni</button><button class="chip ${showDays ? 'on' : ''}" data-act="someDays">Solo alcuni giorni</button></div>
        ${showDays ? `<div class="chips mt">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<button class="chip day ${d.days.includes(i) ? 'on' : ''}" data-act="toggleDay" data-i="${i}">${DAYS[i]}</button>`).join('')}</div>` : ''}</div>

      <div class="field"><span class="label">Per quanto tempo?</span>
        <div class="chips"><button class="chip ${showUntil ? '' : 'on'}" data-act="untilNone">Sempre</button><button class="chip ${showUntil ? 'on' : ''}" data-act="untilSet">Fino a una data</button></div>
        ${showUntil ? `<input type="date" class="big mt" data-bind="until" value="${esc(d.until)}" min="${dayKey()}" aria-label="Ultimo giorno">` : ''}</div>

      <div class="field"><label for="f-notes">Note <small>(facoltativo)</small></label>
        <input id="f-notes" class="big" data-bind="notes" value="${esc(d.notes)}" placeholder="Es. dopo mangiato">
        <div class="chips mt">${NOTE_CHIPS.map((n) => `<button class="chip small" data-act="noteChip" data-arg="${esc(n)}">${esc(n)}</button>`).join('')}</div></div>

      <div class="field"><span class="label">Colore (per riconoscerla)</span>
        <div class="colors">${COLORS.map((c) => `<button class="color ${c === d.color ? 'on' : ''}" style="background:${c}" data-act="setColor" data-arg="${c}" aria-label="Colore"></button>`).join('')}</div></div>

      <div class="card stock-box">
        <button class="toggle ${d.trackStock ? 'on' : ''}" data-act="toggleStock" role="switch" aria-checked="${d.trackStock}"><span>📦 Conta quante ne restano</span><b>${d.trackStock ? 'SÌ' : 'NO'}</b></button>
        ${d.trackStock ? `
          <div class="field mt"><span class="label">Quante ${esc(d.unit)} hai in casa adesso?</span>${stepper('stock', d.stock)}
            ${d.packSize ? `<button class="chip small mt" data-act="stockAddPack">＋ una confezione (${d.packSize})</button>` : ''}</div>
          <div class="field"><span class="label">Quante ce ne sono in una confezione?</span>${stepper('packSize', d.packSize)}</div>
          <div class="field"><span class="label">Avvisami quando restano per… (giorni)</span>${stepper('alertDays', d.alertDays)}
            <p class="hint">Consigliato 7 giorni: il tempo per la ricetta e la farmacia.</p></div>` : '<p class="hint">Utile spegnerlo per gocce e sciroppi.</p>'}
      </div>

      <div class="field"><label for="f-aic">Codice AIC <small>(facoltativo)</small></label>
        <input id="f-aic" class="big" inputmode="numeric" data-bind="aic" value="${esc(d.aic)}" placeholder="9 cifre"></div>
      ${d.principio ? `<p class="hint">Principio attivo: ${esc(titleCase(d.principio))}</p>` : ''}
      ${isEdit ? '<button class="btn danger mt" data-act="formDelete">🗑️ Elimina questa medicina</button>' : ''}`,
    foot: '<button class="btn" data-act="back">Annulla</button><button class="btn primary" data-act="formSave">💾 Salva</button>',
    onMount: () => { if (draftMeta.suggest && d.name) { draftMeta.suggest = false; suggestNames(d.name); } },
  };
}
function suggestNames(q) {
  clearTimeout(suggTimer);
  const box = $('#sugg');
  if (!box) return;
  q = (q || '').trim();
  if (q.length < 3 || draftMeta.picked === q) { box.innerHTML = ''; return; }
  suggTimer = setTimeout(async () => {
    const my = ++suggSeq;
    box.innerHTML = '<p class="hint">🔎 Cerco nel prontuario…</p>';
    try {
      let list = await aifaSearch(q);
      if (!list.length && q.includes(' ')) list = await aifaSearch(q.split(' ')[0]);
      if (my !== suggSeq || !$('#sugg')) return;
      suggInfos = uniqueInfos(list.slice(0, 20)).slice(0, 5);
      $('#sugg').innerHTML = suggInfos.length
        ? '<p class="hint">È una di queste? Tocca per completare:</p>' + suggInfos.map((x, i) => `<button class="sugg-item" data-act="pickSugg" data-i="${i}"><b>${esc(x.name)}</b> ${esc(x.strength)} <small>${esc(x.form.toLowerCase())}</small></button>`).join('')
        : '';
    } catch (e) { if ($('#sugg')) $('#sugg').innerHTML = ''; }
  }, 700);
}
function sheetSettings() {
  const st = S.settings;
  const tg = (key, label) => `<button class="toggle ${st[key] ? 'on' : ''}" data-act="toggleSetting" data-key="${key}" role="switch" aria-checked="${!!st[key]}"><span>${label}</span><b>${st[key] ? 'SÌ' : 'NO'}</b></button>`;
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  return {
    title: 'Impostazioni',
    body: `<div class="field"><span class="label">Grandezza del testo</span>
        <div class="chips"><button class="chip ${st.size !== 'xl' ? 'on' : ''}" data-act="setSize" data-arg="grande">Grande</button><button class="chip ${st.size === 'xl' ? 'on' : ''}" data-act="setSize" data-arg="xl">Molto grande</button></div></div>
      <div class="field"><span class="label">Allarme</span>
        ${tg('sound', '🔊 Suono')}${tg('voice', '🗣️ Voce che dice il nome')}${tg('wake', '💡 Schermo sempre acceso')}
        <p class="hint">"Schermo sempre acceso" è utile se il telefono resta in carica sul comodino con l'app aperta.</p>
        <button class="btn" data-act="testAlarm">🔔 Prova l'allarme</button></div>
      <div class="field"><span class="label">Avvisi sul telefono</span>
        ${perm === 'granted' ? '<p>✅ Attivi</p>' : perm === 'denied' ? '<p>❌ Bloccati. Riattivali dalle impostazioni del telefono (Notifiche).</p>' : perm === 'default' ? '<button class="btn primary" data-act="activate">🔔 Attiva gli avvisi</button>' : '<p>Questo telefono non li supporta dal browser: aggiungi l\'app alla schermata Home.</p>'}</div>
      <div class="field"><label for="s-contact">Chi avvisare per ordinare le medicine</label>
        <input id="s-contact" class="big" data-bind="settings.contactName" value="${esc(st.contactName)}" placeholder="Es. Figlia Maria, Farmacia">
        <input class="big mt" type="tel" data-bind="settings.phone" value="${esc(st.phone)}" placeholder="Numero di telefono" aria-label="Numero di telefono"></div>
      <div class="field"><span class="label">Copia di sicurezza</span>
        <div class="row2"><button class="btn" data-act="exportData">💾 Salva copia</button><button class="btn" data-act="importData">📂 Ripristina</button></div></div>
      <p class="disclaimer">Questa app è solo un promemoria e non sostituisce il medico o il farmacista: per dubbi su dosi e orari chiedi sempre a loro. I dati restano solo su questo telefono.</p>
      <button class="btn danger" data-act="resetAll">Cancella tutti i dati</button>`,
  };
}
function sheetShare() {
  const text = orderText();
  const phone = waPhone(S.settings.phone);
  return {
    title: 'Manda la lista',
    body: `<div class="card"><pre style="white-space:pre-wrap;font:inherit;margin:0">${esc(text)}</pre></div>
      <a class="btn primary big" href="https://wa.me/${phone}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">💬 WhatsApp</a>
      <a class="btn big" href="sms:${esc(S.settings.phone || '')}?body=${encodeURIComponent(text)}">✉️ Messaggio SMS</a>
      ${navigator.share ? '<button class="btn big" data-act="nativeShare">📤 Altre app</button>' : ''}
      <button class="btn" data-act="copyOrder">📋 Copia il testo</button>
      ${S.settings.phone ? '' : '<p class="hint">Suggerimento: nelle Impostazioni ⚙️ puoi salvare il numero di un familiare o della farmacia.</p>'}`,
  };
}
function orderText() {
  return 'Medicine da ordinare:\n' + S.meds.filter(needsOrder)
    .map((m) => `• ${medName(m)}${m.aic ? ' (AIC ' + m.aic + ')' : ''}: ${stockText(m)}`).join('\n');
}
function waPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 10 && d.startsWith('3')) d = '39' + d;
  return d;
}

// ---------------------------------------------------------------- azioni (tocchi sui pulsanti)
const A = {
  tab: (d) => setTab(d.arg),
  settings: () => pushSheet(sheetSettings),
  back: () => history.back(),
  addMed: () => pushSheet(sheetAddChooser),
  addDescribe: () => { describeText = ''; pushSheet(sheetDescribe); },
  addPhoto: () => pickPhoto(analyzePhoto),
  addCode: () => pushSheet(sheetCode),
  addManual: () => { draft = newDraft(); draftMeta = {}; pushSheet(sheetForm); },
  loadDemo: () => {
    const mk = (p) => ({ ...newDraft(), id: uid(), createdAt: Date.now() - 2 * 86400000, ...p });
    S.meds.push(
      mk({ name: 'Cardioaspirin', strength: '100 mg', times: ['08:00'], notes: 'Dopo mangiato', stock: 24, packSize: 30, color: '#d32f2f' }),
      mk({ name: 'Eutirox', strength: '50 mcg', times: ['07:00'], notes: 'A stomaco vuoto', stock: 5, packSize: 50, color: '#1976d2' }),
      mk({ name: 'Ramipril', strength: '5 mg', unitsPerDose: 0.5, times: ['08:00', '20:00'], stock: 20, packSize: 28, color: '#388e3c' }),
      mk({ name: 'Vitamina D', unit: 'gocce', unitsPerDose: 10, times: ['13:00'], days: [0], trackStock: false, color: '#f9a825' }),
    );
    save(); syncNative(); render();
    toast('Esempio caricato: puoi modificarlo o cancellarlo');
  },
  activate: async () => {
    audio();
    try {
      const p = await Notification.requestPermission();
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
    if (!alarm.test) pendingInSlot(alarm.dk, alarm.t).forEach((x) => skipDose(x.dk, x.k));
    closeAlarm(); render();
  },
  testAlarm: () => { audio(); closeSheets(); openAlarm({ dk: dayKey(), t: hhmm(new Date()) }, true); },

  // ---- descrizione
  mic: () => {
    const R = window.SpeechRecognition || window.webkitSpeechRecognition, btn = $('#mic-btn');
    if (!R || !btn) return;
    if (recog) { recog.stop(); return; }
    const base = $('#desc').value.trim();
    recog = new R();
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
  addTime: (d) => {
    let t = d.arg;
    if (!t) { for (let h = 9; h < 24; h++) { const c = pad(h) + ':00'; if (!draft.times.includes(c)) { t = c; break; } } }
    if (t && !draft.times.includes(t)) draft.times.push(t);
    draft.times.sort();
    renderSheet(true);
  },
  rmTime: (d) => { draft.times.splice(+d.i, 1); renderSheet(true); },
  setTime: (d, el) => {
    if (!el.value) return;
    draft.times[+d.i] = el.value;
    draft.times = [...new Set(draft.times)].sort();
    renderSheet(true);
  },
  allDays: () => { draft.days = []; draftMeta.someDays = false; renderSheet(true); },
  someDays: () => { draftMeta.someDays = true; renderSheet(true); },
  toggleDay: (d) => {
    const i = +d.i;
    draft.days = draft.days.includes(i) ? draft.days.filter((x) => x !== i) : [...draft.days, i];
    renderSheet(true);
  },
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
    if (d.id) {
      const i = S.meds.findIndex((m) => m.id === d.id);
      S.meds[i] = { ...S.meds[i], ...d };
      delete S.stockNotified[d.id];
    } else {
      d.id = uid(); d.createdAt = Date.now();
      S.meds.push(d);
    }
    save(); syncNative();
    closeSheets();
    toast('✓ Medicina salvata');
  },
  formDelete: async () => {
    if (!(await confirmBox(`Vuoi eliminare <b>${esc(draft.name)}</b>?`, 'Sì, elimina', 'No'))) return;
    S.meds = S.meds.filter((m) => m.id !== draft.id);
    save(); syncNative();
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

  // ---- scorte
  restock: async (d) => {
    const m = medById(d.id);
    if (!m) return;
    let add = m.packSize;
    if (!add) { add = await numberBox(`Quante <b>${esc(m.unit)}</b> hai comprato?`, 30); if (add == null) return; }
    m.stock = round2((m.stock || 0) + add);
    delete S.stockNotified[m.id];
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
  shareOrder: () => pushSheet(sheetShare),
  nativeShare: async () => { try { await navigator.share({ title: 'Medicine da ordinare', text: orderText() }); } catch (e) { /* annullato */ } },
  copyOrder: async () => {
    try { await navigator.clipboard.writeText(orderText()); toast('✓ Testo copiato'); } catch (e) { toast('Non riesco a copiare'); }
  },

  // ---- impostazioni
  setSize: (d) => { S.settings.size = d.arg; save(); render(); renderSheet(true); },
  toggleSetting: (d) => {
    S.settings[d.key] = !S.settings[d.key]; save();
    if (d.key === 'wake') applyWake();
    renderSheet(true);
  },
  exportData: () => {
    const blob = new Blob([JSON.stringify(S)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `le-mie-medicine-${dayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast('✓ Copia salvata nei Download');
  },
  importData: () => {
    const inp = $('#file-json');
    inp.value = '';
    inp.onchange = async () => {
      try {
        const d = JSON.parse(await inp.files[0].text());
        if (!Array.isArray(d.meds)) throw new Error('formato');
        if (!(await confirmBox('Sostituire i dati attuali con quelli della copia?', 'Sì, ripristina', 'No'))) return;
        const base = defaults();
        S = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
        save(); syncNative(); closeSheets();
        toast('✓ Dati ripristinati');
      } catch (e) { toast('File non valido'); }
    };
    inp.click();
  },
  resetAll: async () => {
    if (!(await confirmBox('Cancellare <b>tutte</b> le medicine e lo storico? Non si può tornare indietro.', 'Sì, cancella tutto', 'No'))) return;
    S = defaults(); save(); syncNative(); closeSheets();
    toast('Dati cancellati');
  },
};

function bindInput(el) {
  const path = el.dataset.bind;
  let v = el.value;
  if (el.type === 'number') v = parseFloat(String(v).replace(',', '.')) || 0;
  if (path.startsWith('settings.')) { S.settings[path.slice(9)] = v; save(); return; }
  if (!draft) return;
  draft[path] = v;
  if (path === 'name') suggestNames(v);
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

// ---------------------------------------------------------------- clic dalle notifiche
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
  }
}

// ---------------------------------------------------------------- avvio
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.tagName === 'A') return;
  const fn = A[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el.dataset, el, e); }
});
document.addEventListener('input', (e) => { const el = e.target.closest('[data-bind]'); if (el) bindInput(el); });
document.addEventListener('change', (e) => { const el = e.target.closest('[data-change]'); if (el && A[el.dataset.change]) A[el.dataset.change](el.dataset, el, e); });
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'aic') A.codeSearch(); });
document.addEventListener('pointerdown', () => audio(), { passive: true });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { applyWake(); tick(); } });
if ('speechSynthesis' in window) speechSynthesis.getVoices();

(async function boot() {
  pruneOld(); save();
  render(); updateClock();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try { swReg = await navigator.serviceWorker.register('sw.js'); } catch (e) { /* */ }
    navigator.serviceWorker.addEventListener('message', (e) => handleNotif(e.data));
  }
  const q = new URLSearchParams(location.search);
  if (q.get('notif')) {
    handleNotif({ type: 'notif', action: q.get('notif'), dk: q.get('dk'), t: q.get('t'), stock: q.get('stock') });
    history.replaceState(null, '', location.pathname);
  }
  applyWake();
  syncNative();
  tick();
  setInterval(tick, 10000);
})();
