'use strict';
/* =====================================================================
   Le mie medicine — allarmi: suono, voce, conferma a voce, notifiche,
   allarmi nativi (app Android) e avviso al familiare (ntfy)
   ===================================================================== */

// ---------------------------------------------------------------- suono e vibrazione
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
const vibrate = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) { /* */ } };

// ---------------------------------------------------------------- voce che parla
// plugin dell'app Android (caricati solo nell'APK)
const capPlugin = (name, glob) => (NATIVE && ((window.Capacitor.Plugins || {})[name] || (window[glob] || {})[name])) || null;
const TTS = capPlugin('TextToSpeech', 'capacitorTextToSpeech');
function speak(text, onEnd) {
  const done = () => { if (onEnd) { const f = onEnd; onEnd = null; f(); } };
  if (!S.settings.voice) return done();
  if (TTS) { TTS.speak({ text, lang: 'it-IT', rate: 0.9, volume: 1, category: 'playback' }).then(done, done); return; }
  if (!('speechSynthesis' in window)) return done();
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'it-IT'; u.rate = 0.9;
    const v = speechSynthesis.getVoices().find((x) => (x.lang || '').toLowerCase().startsWith('it'));
    if (v) u.voice = v;
    u.onend = done; u.onerror = done;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch (e) { done(); }
}
function stopSpeak() { try { if (TTS) TTS.stop(); else if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* */ } }

// ---------------------------------------------------------------- conferma a voce ("presa" / "dopo")
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const canVoiceConfirm = () => !!SR && !NATIVE;
let cmdRecog = null;
function voiceCommand(t) {
  const W = (w) => new RegExp(`(^|[^a-zà-ù])(${w})($|[^a-zà-ù])`);
  if (W('non').test(t)) return null;                       // "non l'ho presa": nessuna azione
  if (W('dopo|tardi|rimanda|aspetta|minuti|momento').test(t)) return 'snooze';
  if (W('presa|preso|prese|presi|fatto|fatta|ok|okay|sì|si|certo').test(t)) return 'taken';
  return null;
}
function setListening(on) {
  const el = $('#voice-state');
  if (!el) return;
  el.classList.toggle('on', on);
  el.textContent = on ? '🎤 Ti ascolto… di\' «PRESA» oppure «DOPO»' : '🎤 Puoi dire «PRESA» oppure «DOPO»';
}
function listenCommand(onCmd, force) {
  if (!canVoiceConfirm() || (!S.settings.voiceConfirm && !force) || cmdRecog) return false;
  try {
    const r = new SR();
    cmdRecog = r;
    r.lang = 'it-IT'; r.interimResults = false; r.continuous = false; r.maxAlternatives = 3;
    r.onresult = (e) => {
      const alts = [...e.results[0]].map((a) => a.transcript.toLowerCase()).join(' | ');
      onCmd(voiceCommand(alts), alts);
    };
    r.onerror = (e) => { if (e.error === 'not-allowed') toast('Il microfono non è permesso'); };
    r.onend = () => { cmdRecog = null; setListening(false); };
    r.start();
    setListening(true);
    return true;
  } catch (e) { cmdRecog = null; return false; }
}
function stopListen() { try { if (cmdRecog) cmdRecog.abort(); } catch (e) { /* */ } cmdRecog = null; setListening(false); }

// ---------------------------------------------------------------- notifiche (browser e app Android)
let swReg = null;
const LN = capPlugin('LocalNotifications', 'capacitorLocalNotifications');
let nativePerm = 'default';
function notifPermission() {
  if (LN) return nativePerm;
  return 'Notification' in window ? Notification.permission : 'unsupported';
}
async function askNotifPermission() {
  if (LN) {
    const r = await LN.requestPermissions();
    nativePerm = String(r.display).startsWith('prompt') ? 'default' : r.display;
    syncNative();
    return nativePerm;
  }
  return Notification.requestPermission();
}
async function notify(title, body, tag, data = {}, actions = []) {
  if (LN) {
    try {
      await LN.schedule({ notifications: [{ id: 700000 + Math.floor(Math.random() * 99999), title, body, largeBody: body, channelId: 'promemoria', extra: data, schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true } }] });
    } catch (e) { /* */ }
    return;
  }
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

// Nell'app Android gli allarmi sono programmati nel telefono: suonano anche ad app chiusa
// e a schermo bloccato. Programmo i prossimi 21 giorni, saltando quelli già segnati.
async function initNative() {
  if (!LN) return;
  try {
    const p = await LN.checkPermissions();
    nativePerm = String(p.display).startsWith('prompt') ? 'default' : p.display;
    await LN.createChannel({ id: 'allarmi', name: 'Allarmi medicine', description: 'Suona quando è ora di prendere le medicine', importance: 5, visibility: 1, vibration: true, lights: true, lightColor: '#0B57A4', sound: 'allarme.wav' });
    await LN.createChannel({ id: 'promemoria', name: 'Promemoria e avvisi', description: 'Misure, scorte, ricette e scadenze', importance: 4, visibility: 1, vibration: true });
    await LN.registerActionTypes({ types: [{ id: 'DOSE', actions: [{ id: 'taken', title: '✓ Presa' }, { id: 'snooze', title: `⏰ Tra ${SNOOZE_MIN} minuti` }] }] });
    LN.addListener('localNotificationActionPerformed', (ev) => {
      const ex = (ev.notification && ev.notification.extra) || {};
      handleNotif({ type: 'notif', action: ev.actionId === 'tap' ? 'open' : ev.actionId, dk: ex.dk, t: ex.t, stock: ex.stock });
    });
  } catch (e) { console.warn('Notifiche native', e); }
}
let nativeTimer = null;
function syncNative() { if (!LN) return; clearTimeout(nativeTimer); nativeTimer = setTimeout(doSyncNative, 1200); }
async function doSyncNative() {
  try {
    const pend = await LN.getPending();
    if (pend.notifications.length) await LN.cancel({ notifications: pend.notifications.map((n) => ({ id: n.id })) });
    const now = Date.now(), list = [];
    for (let i = 0; i < 21; i++) {
      const d = addDays(new Date(), i), dk = dayKey(d);
      groupSlots(dosesOn(d)).forEach((g, si) => {
        const pending = g.items.filter((x) => !x.rec);
        if (!pending.length) return;
        const body = pending.map((x) => `${multi() && personOf(x.m).name ? personOf(x.m).name + ': ' : ''}${medName(x.m)} – ${doseText(x.m)}`).join('\n');
        const base = { title: '💊 È ora delle medicine', body, largeBody: body, channelId: 'allarmi', actionTypeId: 'DOSE', extra: { dk, t: g.t } };
        const at = slotDate(d, g.t);
        if (at.getTime() > now) list.push({ ...base, id: i * 1000 + si * 10 + 1, schedule: { at, allowWhileIdle: true } });
        const again = new Date(at.getTime() + 15 * 60000);   // secondo richiamo se non viene segnata
        if (again.getTime() > now) list.push({ ...base, id: i * 1000 + si * 10 + 2, title: '⏰ Medicine non ancora segnate', schedule: { at: again, allowWhileIdle: true } });
      });
      measuresOn(d).filter((x) => !x.rec).forEach((x, mi) => {
        const at = slotDate(d, x.t), T = MTYPES[x.r.type];
        if (at.getTime() > now) list.push({ id: 300000 + i * 1000 + mi, title: `${T.icon} È ora di misurare: ${T.label.toLowerCase()}`, body: (multi() ? personOf(x).name + ' – ' : '') + "Apri l'app per scrivere il valore", channelId: 'promemoria', extra: { dk }, schedule: { at, allowWhileIdle: true } });
      });
    }
    for (const [k, until] of Object.entries(S.snooze)) {
      if (until <= now) continue;
      const [dk, t] = k.split('|');
      list.push({ id: 600000 + toMin(t), title: '⏰ Promemoria medicine', body: `Le medicine delle ${t}`, channelId: 'allarmi', actionTypeId: 'DOSE', extra: { dk, t }, schedule: { at: new Date(until), allowWhileIdle: true } });
    }
    if (list.length) await LN.schedule({ notifications: list.slice(0, 450) });
  } catch (e) { console.warn('Allarmi nativi', e); }
}

// ---------------------------------------------------------------- allarme a schermo intero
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
    <ul class="alarm-list">${meds.map((m) => `<li>${pillPic(m, 'big')}<div>${whoTag(m)}<b>${esc(medName(m))}</b><span>${doseText(m)}${m.notes ? ' · ' + esc(m.notes) : ''}</span></div></li>`).join('')}</ul>
    <button class="btn success huge" data-act="alarmTaken">✓ ${many ? 'Le ho prese tutte' : "L'ho presa"}</button>
    <button class="btn snooze big" data-act="alarmSnooze">⏰ Ricordamelo tra ${SNOOZE_MIN} minuti</button>
    ${canVoiceConfirm() && S.settings.voiceConfirm ? '<p id="voice-state" class="voice-state">🎤 Puoi dire «PRESA» oppure «DOPO»</p>' : ''}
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
function onVoiceCommand(cmd) {
  if (!alarm || !cmd) return;
  if (cmd === 'taken') A.alarmTaken(); else A.alarmSnooze();
}
function ring() {
  if (!alarm) return;
  stopRing();
  alarm.lastRing = Date.now();
  const meds = alarmMeds();
  const voiceOn = canVoiceConfirm() && S.settings.voiceConfirm;
  const say = `Sono ${speakTime(alarm.t)}. È ora di prendere ${meds.map((m) => `${multi() && personOf(m).name ? personOf(m).name + ', ' : ''}${m.name}, ${speakDose(m)}`).join('; ')}.${voiceOn ? " Quando l'hai presa, di': presa." : ''}`;
  for (let ms = 0; ms < RING_SECONDS * 1000; ms += 15000) {
    [0, 2000, 4000].forEach((d) => ringTimers.push(setTimeout(() => {
      if (!alarm) return;
      if (S.settings.sound) chime();
      vibrate([500, 250, 500]);
    }, ms + d)));
    ringTimers.push(setTimeout(() => alarm && speak(say, () => alarm && listenCommand(onVoiceCommand)), ms + 6000));
  }
}
function stopRing() {
  ringTimers.forEach(clearTimeout); ringTimers = [];
  stopSpeak(); stopListen();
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
  if (LN) return;   // nell'app Android la notifica è già programmata
  const meds = pendingInSlot(slot.dk, slot.t).map((x) => x.m);
  if (!meds.length) return;
  notify(`💊 Sono le ${slot.t}: è ora delle medicine`,
    meds.map((m) => `${multi() && personOf(m).name ? personOf(m).name + ': ' : ''}${medName(m)} – ${doseText(m)}`).join('\n'),
    'slot-' + slot.dk + '-' + slot.t, { dk: slot.dk, t: slot.t },
    [{ action: 'taken', title: '✓ Presa' }, { action: 'snooze', title: `⏰ Tra ${SNOOZE_MIN} minuti` }]);
}

// ---------------------------------------------------------------- promemoria misure (senza schermo rosso)
const measureRung = new Set();
function checkMeasureReminders() {
  for (const x of measuresOn()) {
    if (x.rec || timeStatus(x.t) !== 'due' || measureRung.has(x.dk + x.k)) continue;
    measureRung.add(x.dk + x.k);
    const T = MTYPES[x.r.type], who = multi() && personOf(x).name ? ' per ' + personOf(x).name : '';
    if (S.settings.sound) chime();
    vibrate([300, 150, 300]);
    speak(`È ora di misurare ${T.label.toLowerCase()}${who}.`);
    if (!LN) notify(`${T.icon} È ora di misurare: ${T.label.toLowerCase()}${who}`, "Apri l'app per scrivere il valore", 'measure-' + x.k);
    if (!sheetStack.length) render();
    return;
  }
}

// ---------------------------------------------------------------- avvisi scorte, ricette, scadenze
function checkStockAlerts() {
  const today = dayKey(), h = new Date().getHours();
  if (h < 9 || h >= 21) return;   // niente avvisi di notte
  for (const m of S.meds) {
    const who = multi() && personOf(m).name ? personOf(m).name + ': ' : '';
    if (needsRx(m) && S.stockNotified['rx-' + m.id] !== today) {
      S.stockNotified['rx-' + m.id] = today; save();
      notify('📝 Chiedi la ricetta al medico', `${who}${medName(m)}: ${stockText(m)}.`, 'rx-' + m.id, { stock: m.id });
    }
    if (needsOrder(m) && S.stockNotified[m.id] !== today) {
      S.stockNotified[m.id] = today; save();
      notify('🛒 Medicina da ordinare', `${who}${medName(m)}: ${stockText(m)}.`, 'stock-' + m.id, { stock: m.id });
    }
    const e = expiryInfo(m), last = S.expNotified[m.id];
    if (e && e.soon && (!last || (parseKey(today) - parseKey(last)) / 86400000 >= 7)) {
      S.expNotified[m.id] = today; save();
      notify(e.expired ? '⛔ Confezione scaduta' : '⏳ Confezione in scadenza', `${who}${medName(m)}: ${e.expired ? 'scaduta' : 'scade'} a ${e.label}.`, 'exp-' + m.id, { stock: m.id });
    }
  }
}

// ---------------------------------------------------------------- avviso al familiare (servizio gratuito ntfy.sh)
// Per ogni orario dei prossimi giorni viene programmato in anticipo un avviso "non confermata":
// se la medicina viene segnata come presa l'avviso si annulla, altrimenti arriva al familiare
// anche se questo telefono è spento o l'app è chiusa.
const NTFY = 'https://ntfy.sh';
let careTimer = null, careBusy = false, careLast = 0;
function newTopic() {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return 'medicine-' + [...a].map((b) => (b % 36).toString(36)).join('') + Math.random().toString(36).slice(2, 6);
}
function hashStr(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
const careUrl = () => `${NTFY}/${encodeURIComponent(S.settings.care.topic)}`;
async function carePost(seq, { msg, title, at, prio = 'high', tags = 'warning' }) {
  const q = new URLSearchParams({ title, priority: prio, tags });
  if (at) q.set('at', String(at));
  try {
    const r = await fetch(`${careUrl()}/${seq}?${q}`, { method: 'POST', body: msg });
    return r.ok;
  } catch (e) { return false; }
}
async function careDelete(seq) {
  try { const r = await fetch(`${careUrl()}/${seq}/delete`); return r.ok || r.status === 404; } catch (e) { return false; }
}
function careNames(items) {
  return [...new Set(items.map((x) => personOf(x.m).name).filter(Boolean))].join(' e ');
}
function careMsg(items, t) {
  const who = careNames(items);
  const meds = S.settings.care.names ? ` (${items.map((x) => medName(x.m)).join(', ')})` : '';
  return (who ? `${who}: le medicine delle ${t}${meds} non sono ancora state segnate come prese.`
    : `Le medicine delle ${t}${meds} non sono ancora state segnate come prese.`) + ' Forse è meglio fare una telefonata.';
}
function careSoon() { if (!S.settings.care.on) return; clearTimeout(careTimer); careTimer = setTimeout(() => careSync(true), 2000); }
async function careSync(force) {
  const c = S.settings.care;
  if (!c.on || !c.topic || careBusy || navigator.onLine === false) return;
  if (!force && Date.now() - careLast < 5 * 60000) return;
  careBusy = true; careLast = Date.now();
  try {
    const now = Date.now(), want = {};
    for (let i = 0; i < 3; i++) {
      const d = addDays(new Date(), i);
      for (const g of groupSlots(dosesOn(d))) {
        const pending = g.items.filter((x) => !x.rec);
        if (!pending.length) continue;
        const at = slotDate(d, g.t).getTime() + (Number(c.delay) || 30) * 60000;
        if (at < now + 20000 || at > now + 2.9 * 86400000) continue;   // ntfy accetta fino a 3 giorni
        want[`d${dayKey(d).replace(/-/g, '')}-${g.t.replace(':', '')}`] = { at: Math.floor(at / 1000), msg: careMsg(pending, g.t), title: 'Medicine non confermate' };
      }
    }
    for (const [seq, s] of Object.entries(c.sched)) {
      if (seq === 'heartbeat') continue;
      if (s.at * 1000 <= now) { delete c.sched[seq]; continue; }
      if (!want[seq] && await careDelete(seq)) delete c.sched[seq];
    }
    for (const [seq, w] of Object.entries(want)) {
      const h = hashStr(w.msg + w.at);
      if (c.sched[seq] && c.sched[seq].h === h) continue;
      if (c.sched[seq] && !(await careDelete(seq))) continue;   // prima si toglie quello vecchio
      if (await carePost(seq, w)) c.sched[seq] = { at: w.at, h }; else delete c.sched[seq];
    }
    // se l'app non viene aperta per più di un giorno arriva un avviso (si sposta avanti a ogni apertura)
    if (now - (c.beatAt || 0) > 30 * 60000) {
      const at = Math.floor((now + 26 * 3600000) / 1000);
      if (c.sched.heartbeat && c.sched.heartbeat.at * 1000 > now && !(await careDelete('heartbeat'))) { save(); return; }
      const who = S.people.map((p) => p.name).filter(Boolean).join(' e ');
      if (await carePost('heartbeat', { at, prio: 'default', tags: 'hourglass', title: 'App delle medicine non usata', msg: `L'app «Le mie medicine»${who ? ' di ' + who : ''} non viene aperta da più di un giorno. Controlla che il telefono sia acceso e carico.` })) {
        c.beatAt = now; c.sched.heartbeat = { at, h: 0 };
      }
    }
    save();
  } finally { careBusy = false; }
}
async function careOff() {
  const c = S.settings.care;
  for (const seq of Object.keys(c.sched)) await careDelete(seq);
  c.sched = {}; c.beatAt = 0; save();
}
function careSkipInfo(items, t) {
  if (!S.settings.care.on || !items.length) return;
  const who = careNames(items);
  carePost(`skip-${dayKey().replace(/-/g, '')}-${t.replace(':', '')}`, { prio: 'default', tags: 'information_source', title: 'Medicine saltate',
    msg: `${who ? who + ' ha' : 'È stato'} scelto di non prendere le medicine delle ${t}.` });
}
function careTest() {
  return carePost('prova-' + Date.now(), { prio: 'default', tags: 'white_check_mark', title: 'Le mie medicine', msg: 'Prova riuscita: riceverai un avviso se le medicine non vengono segnate come prese.' });
}
function careInstructions() {
  return `Ciao! Ho attivato gli avvisi dell'app «Le mie medicine».\n\n1) Installa l'app gratuita «ntfy» (Play Store o App Store)\n2) Aprila, tocca «+» e scrivi questo codice:\n${S.settings.care.topic}\n3) Tocca «Iscriviti»\n\nRiceverai un avviso se le medicine non vengono segnate come prese.\nSenza app: ${careUrl()}`;
}

// ---------------------------------------------------------------- ciclo ogni 10 secondi
let lastMinute = -1, lastDay = dayKey();
function updateClock() {
  const d = new Date();
  $('#clock-time').textContent = hhmm(d);
  $('#clock-date').textContent = fmtDay(d);
}
function afterChange() { careSoon(); syncNative(); }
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
  if (!alarm) {
    const s = findDueSlot();
    if (s) openAlarm(s); else checkMeasureReminders();
  }
  const m = nowMin();
  if (m !== lastMinute) {
    lastMinute = m;
    if (dayKey() !== lastDay) { lastDay = dayKey(); closeDays(); syncNative(); }
    if (!sheetStack.length) render();
    checkStockAlerts();
    careSync(false);
  }
}
