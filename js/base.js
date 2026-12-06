'use strict';
/* =====================================================================
   Le mie medicine — dati: medicine, persone, calendario, scorte,
   ricette, scadenze, diario e misure. Tutto resta sul telefono.
   ===================================================================== */

const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const KEY = 'lemiemedicine.v1';
const LATE_LIMIT = 120;      // minuti: oltre, la dose risulta "non presa" e l'allarme smette
const SNOOZE_MIN = 10;       // "ricordamelo tra…"
const RE_RING_MIN = 5;       // se l'allarme resta aperto risuona ogni 5 minuti
const RING_SECONDS = 45;     // durata di ogni squillo
const RX_EXTRA_DAYS = 3;     // la ricetta si chiede qualche giorno prima di dover ordinare
const EXPIRY_WARN_DAYS = 30; // avviso scadenza confezione
const HISTORY_DAYS = 120;    // giorni conservati nel diario

const PRESETS = [
  { t: '08:00', label: 'Mattina', icon: '🌅' },
  { t: '13:00', label: 'Pranzo', icon: '☀️' },
  { t: '17:00', label: 'Pomeriggio', icon: '🌤️' },
  { t: '20:00', label: 'Sera', icon: '🌙' },
  { t: '22:00', label: 'Notte', icon: '🛏️' },
];
const UNITS = {
  compresse: 'compressa', capsule: 'capsula', bustine: 'bustina', gocce: 'goccia', ml: 'ml',
  cucchiaini: 'cucchiaino', cerotti: 'cerotto', fiale: 'fiala', supposte: 'supposta',
  spruzzi: 'spruzzo', 'unità': 'unità', iniezioni: 'iniezione',
};
const FEMININE = new Set(['compresse', 'capsule', 'bustine', 'gocce', 'fiale', 'supposte', 'unità', 'iniezioni']);
const COUNTABLE = new Set(['compresse', 'capsule', 'bustine', 'cerotti', 'fiale', 'supposte']);
const COLORS = ['#d32f2f', '#1976d2', '#388e3c', '#f9a825', '#7b1fa2', '#ef6c00', '#5d4037', '#455a64'];
const PERSON_COLORS = ['#0b57a4', '#b3261e', '#1b7a3a', '#7b1fa2', '#ef6c00', '#455a64'];
const DAYS = ['Dom', 'Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];
const NOTE_CHIPS = ['Dopo mangiato', 'Prima di mangiare', 'A stomaco vuoto', "Con un bicchiere d'acqua"];

// tipi di misura: campi = [chiave, etichetta, facoltativo]
const MTYPES = {
  pressione: { label: 'Pressione', icon: '🩺', unit: 'mmHg', fields: [['sys', 'Massima'], ['dia', 'Minima'], ['hr', 'Battiti al minuto', true]], fmt: (v) => `${v.sys}/${v.dia}${v.hr ? ` · ${v.hr} battiti` : ''}` },
  glicemia: { label: 'Glicemia', icon: '🩸', unit: 'mg/dL', fields: [['val', 'Valore']], fmt: (v) => fmtNum(v.val) },
  peso: { label: 'Peso', icon: '⚖️', unit: 'kg', fields: [['val', 'Chili']], fmt: (v) => fmtNum(v.val) },
  temperatura: { label: 'Temperatura', icon: '🌡️', unit: '°C', fields: [['val', 'Gradi']], fmt: (v) => fmtNum(v.val) },
  saturazione: { label: 'Ossigeno', icon: '💨', unit: '%', fields: [['val', 'Saturazione']], fmt: (v) => fmtNum(v.val) },
};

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
const fmtMonth = (ym) => new Date(ym + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
const parseKey = (k) => new Date(k + 'T12:00:00');
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function slotDate(d, t) { const x = new Date(d); x.setHours(0, toMin(t), 0, 0); return x; }
const mFmt = (type, v) => (type === 'pressione'
  ? `${v.sys}/${v.dia} mmHg${v.hr ? ` · ${v.hr} battiti` : ''}`
  : `${MTYPES[type].fmt(v)} ${MTYPES[type].unit}`);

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
    v: 2,
    people: [{ id: 'p1', name: '', color: PERSON_COLORS[0] }],
    meds: [], log: {}, history: {}, lastClosed: '',
    measures: [], mlog: [], mdone: {},
    snooze: {}, stockNotified: {}, expNotified: {},
    settings: {
      size: 'grande', sound: true, voice: true, voiceConfirm: false, wake: false,
      phone: '', contactName: '', doctorName: '', doctorPhone: '',
      simple: false, pin: '',
      care: { on: false, topic: '', delay: 30, names: false, sched: {}, beatAt: 0 },
    },
  };
}
function migrate(d) {
  const base = defaults();
  const s = { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) } };
  s.settings.care = { ...base.settings.care, ...((d.settings || {}).care || {}) };
  if (!Array.isArray(s.people) || !s.people.length) s.people = base.people;
  for (const k of ['log', 'history', 'mdone', 'snooze', 'stockNotified', 'expNotified']) if (!s[k] || typeof s[k] !== 'object') s[k] = {};
  for (const k of ['meds', 'measures', 'mlog']) if (!Array.isArray(s[k])) s[k] = [];
  for (const x of [...s.meds, ...s.measures]) if (!s.people.some((p) => p.id === x.personId)) x.personId = s.people[0].id;
  s.v = 2;
  return s;
}
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return d ? migrate(d) : defaults(); } catch (e) { return defaults(); }
}
let S = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { toast('⚠️ Memoria piena: togli qualche foto'); }
}
const medById = (id) => S.meds.find((m) => m.id === id);

// ---------------------------------------------------------------- persone
const multi = () => S.people.length > 1;
const personById = (id) => S.people.find((p) => p.id === id) || S.people[0];
const personOf = (x) => personById(x && x.personId);
let viewPerson = 'all';
const visible = (x) => viewPerson === 'all' || !multi() || x.personId === viewPerson;
function whoTag(x) {
  if (!multi()) return '';
  const p = personOf(x);
  return `<span class="who" style="--pc:${esc(p.color)}">${esc(p.name || 'Persona')}</span>`;
}

function newDraft(p = {}) {
  return {
    id: null, name: '', strength: '', unitsPerDose: 1, unit: 'compresse', times: ['08:00'], days: [],
    until: '', notes: '', photo: '', color: COLORS[S.meds.length % COLORS.length], aic: '', form: '',
    principio: '', trackStock: true, stock: 0, packSize: 0, alertDays: 7,
    rx: false, nre: '', expiry: '',
    personId: viewPerson !== 'all' && S.people.some((x) => x.id === viewPerson) ? viewPerson : S.people[0].id,
    ...p,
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
      // una medicina aggiunta dopo quell'orario, quel giorno non conta
      if (m.createdAt && m.createdAt > slotDate(d, t).getTime()) continue;
      const k = m.id + '|' + t;
      out.push({ m, t, k, dk, rec: log[k] });
    }
  }
  return out.sort((a, b) => toMin(a.t) - toMin(b.t) || a.m.name.localeCompare(b.m.name));
}
function groupSlots(list) {
  const map = new Map();
  for (const x of list) { if (!map.has(x.t)) map.set(x.t, []); map.get(x.t).push(x); }
  return [...map.entries()].map(([t, items]) => ({ t, items }));
}
function timeStatus(t, rec) {
  if (rec?.taken) return 'taken';
  if (rec?.skipped) return 'skipped';
  const diff = nowMin() - toMin(t);
  if (diff < 0) return 'future';
  return diff <= LATE_LIMIT ? 'due' : 'missed';
}
const doseStatus = (x) => timeStatus(x.t, x.rec);
const findDose = (dk, k) => (dk === dayKey() ? dosesOn().find((x) => x.k === k) : null);

// ---------------------------------------------------------------- scorte, ricette, scadenze
function perDay(m) {
  const days = m.days && m.days.length ? m.days.length : 7;
  return (Number(m.unitsPerDose) || 1) * m.times.length * days / 7;
}
function daysLeft(m) { const p = perDay(m); return p ? Math.floor((m.stock || 0) / p) : Infinity; }
function daysToEnd(m) {
  if (!m.until) return Infinity;
  return Math.max(0, Math.ceil((new Date(m.until + 'T23:59:00') - new Date()) / 86400000));
}
function lowWithin(m, extra) {
  if (!m.trackStock || !m.times.length) return false;
  if (m.until && daysToEnd(m) <= 0) return false;
  const dl = daysLeft(m);
  if (dl >= daysToEnd(m)) return false;
  return dl <= (m.alertDays ?? 7) + extra;
}
const needsOrder = (m) => lowWithin(m, 0);
const needsRx = (m) => !!m.rx && !m.nre && lowWithin(m, RX_EXTRA_DAYS);
function expiryInfo(m) {
  if (!m.expiry || !/^\d{4}-\d{2}$/.test(m.expiry)) return null;
  const [y, mo] = m.expiry.split('-').map(Number);
  const end = new Date(y, mo, 0, 23, 59);   // ultimo giorno del mese
  const days = Math.ceil((end - new Date()) / 86400000);
  return { days, expired: days < 0, soon: days <= EXPIRY_WARN_DAYS, label: fmtMonth(m.expiry) };
}
function stockText(m) {
  if ((m.stock || 0) <= 0) return 'finita';
  const dl = daysLeft(m);
  return `restano ${fmtNum(m.stock)} ${unitLabel(m, m.stock)} (${dl === 1 ? '1 giorno' : dl + ' giorni'})`;
}
function attention(list = S.meds) {
  return {
    order: list.filter(needsOrder),
    rx: list.filter(needsRx),
    exp: list.filter((m) => { const e = expiryInfo(m); return e && e.soon; }),
  };
}

// ---------------------------------------------------------------- assunzioni
function markTaken(dk, k) {
  const m = medById(k.split('|')[0]);
  S.log[dk] = S.log[dk] || {};
  if (S.log[dk][k]?.taken) return;
  S.log[dk][k] = { taken: Date.now() };
  if (m && m.trackStock) m.stock = Math.max(0, round2((m.stock || 0) - (Number(m.unitsPerDose) || 1)));
  save(); afterChange();
}
function undoDose(dk, k) {
  const rec = S.log[dk]?.[k];
  if (!rec) return;
  const m = medById(k.split('|')[0]);
  if (rec.taken && m && m.trackStock) m.stock = round2((m.stock || 0) + (Number(m.unitsPerDose) || 1));
  delete S.log[dk][k];
  save(); afterChange();
}
function skipDose(dk, k) {
  S.log[dk] = S.log[dk] || {};
  if (S.log[dk][k]?.taken) return;
  S.log[dk][k] = { skipped: Date.now() };
  save(); afterChange();
}

// ---------------------------------------------------------------- diario
function snap(x) {
  const st = x.rec?.taken ? 'taken' : x.rec?.skipped ? 'skipped' : 'missed';
  return { p: x.m.personId, n: medName(x.m), d: doseText(x.m), t: x.t, st, at: x.rec?.taken || x.rec?.skipped || 0 };
}
// "chiude" i giorni passati salvando com'erano andati, così il diario resta anche se una medicina viene cambiata
function closeDays() {
  const today = dayKey();
  const limit = addDays(new Date(), -HISTORY_DAYS);
  let start = S.lastClosed ? addDays(parseKey(S.lastClosed), 1) : addDays(new Date(), -30);
  if (start < limit) start = limit;
  start.setHours(12, 0, 0, 0);
  let changed = false;
  for (const d = new Date(start); dayKey(d) < today; d.setDate(d.getDate() + 1)) {
    const dk = dayKey(d);
    if (!S.history[dk]) S.history[dk] = dosesOn(d).map(snap);
    changed = true;
  }
  if (changed) S.lastClosed = dayKey(addDays(new Date(), -1));
  const lk = dayKey(limit), keep = dayKey(addDays(new Date(), -35));
  for (const k of Object.keys(S.history)) if (k < lk) delete S.history[k];
  for (const k of Object.keys(S.log)) if (k < keep) delete S.log[k];
  for (const k of Object.keys(S.mdone)) if (k < keep) delete S.mdone[k];
  for (const k of Object.keys(S.snooze)) if (!k.startsWith(today)) delete S.snooze[k];
  if (S.mlog.length > 3000) S.mlog = S.mlog.slice(-3000);
  save();
}
// righe di un giorno: oggi dal vivo, i giorni passati dal diario
function dayRecords(dk) {
  if (dk === dayKey()) {
    return dosesOn().map((x) => ({ ...snap(x), st: doseStatus(x) }));
  }
  return S.history[dk] || [];
}

// ---------------------------------------------------------------- misure
function measuresOn(d = new Date()) {
  const dk = dayKey(d), done = S.mdone[dk] || {}, out = [];
  for (const r of S.measures) {
    if (r.days && r.days.length && !r.days.includes(d.getDay())) continue;
    for (const t of r.times) {
      if (r.createdAt && r.createdAt > slotDate(d, t).getTime()) continue;
      const k = r.id + '|' + t;
      out.push({ r, t, k, dk, personId: r.personId, rec: done[k] });
    }
  }
  return out.sort((a, b) => toMin(a.t) - toMin(b.t));
}
function markMeasure(dk, k, rec) {
  S.mdone[dk] = S.mdone[dk] || {};
  S.mdone[dk][k] = rec;
  save(); afterChange();
}
function addMeasureValue(type, personId, v) {
  S.mlog.push({ id: uid(), type, personId, at: Date.now(), v });
  save();
}
