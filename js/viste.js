'use strict';
/* =====================================================================
   Le mie medicine — schermate: Oggi, Medicine, Scorte, Diario,
   pannelli, finestre di conferma, impostazioni, resoconto per il medico
   ===================================================================== */

let tab = 'oggi', diarySeg = 'medicine';

// ---------------------------------------------------------------- pezzi comuni
function pillPic(m, cls = '') {
  return m.photo
    ? `<img class="pill-img ${cls}" src="${esc(m.photo)}" alt="Foto di ${esc(m.name)}" data-act="zoom" data-id="${esc(m.id || '')}">`
    : `<span class="pill-ico ${cls}" style="--c:${esc(m.color || '#1976d2')}" aria-hidden="true"><i></i></span>`;
}
const mIcon = (type, cls = '') => `<span class="pill-ico m-ico ${cls}" aria-hidden="true">${MTYPES[type].icon}</span>`;
function activationCard() {
  if (notifPermission() !== 'default') return '';
  return `<button class="banner info" data-act="activate"><span>🔔</span><span><b>Attiva gli avvisi</b><br>Tocca qui per ricevere l'allarme anche quando usi altre app</span></button>`;
}
function lockBar() {
  if (!S.settings.simple || !S.settings.pin || isLocked()) return '';
  return `<div class="banner info"><span>🔓</span><span><b>Modifiche aperte</b><br>Si richiudono da sole tra ${Math.max(1, Math.ceil((unlockedUntil - Date.now()) / 60000))} minuti</span><button class="chip" data-act="lockNow">🔒 Chiudi</button></div>`;
}
function personChips() {
  if (!multi()) return '';
  return `<div class="chips person-chips"><button class="chip ${viewPerson === 'all' ? 'on' : ''}" data-act="setPerson" data-arg="all">Tutti</button>${S.people.map((p) => `<button class="chip pchip ${viewPerson === p.id ? 'on' : ''}" style="--pc:${esc(p.color)}" data-act="setPerson" data-arg="${p.id}">${esc(p.name || 'Persona')}</button>`).join('')}</div>`;
}
function attentionBanner(list) {
  const a = attention(list), lines = [];
  if (a.order.length) lines.push(a.order.length === 1 ? '🛒 1 medicina sta finendo' : `🛒 ${a.order.length} medicine stanno finendo`);
  if (a.rx.length) lines.push(a.rx.length === 1 ? '📝 1 ricetta da chiedere al medico' : `📝 ${a.rx.length} ricette da chiedere al medico`);
  if (a.exp.length) lines.push(a.exp.length === 1 ? '⏳ 1 confezione scade presto' : `⏳ ${a.exp.length} confezioni scadono presto`);
  if (!lines.length) return '';
  return `<button class="banner warn" data-act="tab" data-arg="scorte"><span>⚠️</span><span><b>${lines.join('<br>')}</b><br>Tocca qui per vedere</span></button>`;
}
function daysText(m) {
  if (!m.days || !m.days.length) return 'tutti i giorni';
  return [...m.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join(', ');
}
function fmtWhen(ts) {
  const d = new Date(ts), today = dayKey(), dk = dayKey(d);
  const day = dk === today ? 'oggi' : dk === dayKey(addDays(new Date(), -1)) ? 'ieri' : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  return `${day} ${hhmm(d)}`;
}
function lastMeasure(type, personId) {
  for (let i = S.mlog.length - 1; i >= 0; i--) { const x = S.mlog[i]; if (x.type === type && x.personId === personId) return x; }
  return null;
}

// ---------------------------------------------------------------- righe di oggi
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
  return `<div class="dose ${st}">${pillPic(m)}<div class="info">${whoTag(m)}<div class="name">${esc(medName(m))}</div><div class="sub">${doseText(m)}${m.notes ? ' · ' + esc(m.notes) : ''}</div></div>${btn}</div>`;
}
function measureRow(x) {
  const T = MTYPES[x.r.type], st = timeStatus(x.t, x.rec), a = `data-dk="${x.dk}" data-k="${esc(x.k)}"`;
  const last = lastMeasure(x.r.type, x.personId);
  const btn = st === 'taken' ? `<button class="state taken" data-act="measureUndo" ${a}>✓ Fatta<small>alle ${hhmm(new Date(x.rec.taken))}</small></button>`
    : st === 'skipped' ? `<button class="state skipped" data-act="measureUndo" ${a}>Saltata<small>annulla</small></button>`
      : `<button class="state ${st}" data-act="measureEnter" ${a}>Scrivi<small>il valore</small></button>`;
  return `<div class="dose ${st}">${mIcon(x.r.type)}<div class="info">${whoTag(x)}<div class="name">${T.label} <small class="sub">alle ${x.t}</small></div><div class="sub">${last ? `Ultima: ${esc(mFmt(last.type, last.v))}, ${fmtWhen(last.at)}` : 'Nessun valore ancora'}</div></div>${btn}</div>`;
}

// ---------------------------------------------------------------- vista OGGI
function viewOggi() {
  if (!S.meds.length && !S.measures.length) {
    return `${activationCard()}<div class="card welcome">
      <h2>Benvenuto! 👋</h2>
      <p>Questa app ti ricorda <b>quando prendere le medicine</b> e ti avvisa <b>quando stanno per finire</b>.</p>
      <button class="btn primary huge" data-act="addMed">＋ Aggiungi la prima medicina</button>
      <button class="btn link" data-act="loadDemo">Prova con un esempio</button>
      <p class="disclaimer">L'app è solo un promemoria: non sostituisce il medico o il farmacista.</p>
    </div>`;
  }
  const doses = dosesOn().filter((x) => visible(x.m)), groups = groupSlots(doses);
  const meas = measuresOn().filter(visible);
  const taken = doses.filter((x) => x.rec?.taken).length;
  let h = lockBar() + activationCard() + personChips() + attentionBanner(S.meds.filter(visible));

  const measNow = meas.filter((x) => !x.rec && timeStatus(x.t) === 'due');
  for (const x of measNow) {
    const T = MTYPES[x.r.type];
    h += `<div class="card next measure-now"><div class="next-label">${T.icon} È ora di misurare ${multi() ? 'per ' + esc(personOf(x).name) : ''}</div><div class="next-time">${T.label}</div>
      <button class="btn primary big" data-act="measureEnter" data-dk="${x.dk}" data-k="${esc(x.k)}">✍️ Scrivi il valore</button></div>`;
  }
  const now = groups.find((g) => g.items.some((x) => doseStatus(x) === 'due'));
  const next = groups.find((g) => toMin(g.t) > nowMin() && g.items.some((x) => !x.rec));
  if (now) {
    h += `<div class="card next now"><div class="next-label">⏰ Da prendere adesso</div><div class="next-time">${now.t}</div><div class="next-names">${now.items.filter((x) => doseStatus(x) === 'due').map((x) => esc(medName(x.m))).join(', ')}</div></div>`;
  } else if (next) {
    h += `<div class="card next"><div class="next-label">Prossima medicina</div><div class="next-time">alle ${next.t}</div><div class="next-in">tra ${fmtDuration(toMin(next.t) - nowMin())}</div><div class="next-names">${next.items.filter((x) => !x.rec).map((x) => esc(medName(x.m))).join(', ')}</div></div>`;
  } else if (doses.length && taken === doses.length) {
    h += '<div class="card next done">🎉 <b>Bravo!</b> Per oggi hai preso tutte le medicine.</div>';
  } else if (!doses.length) {
    h += '<div class="card next done">Oggi non ci sono medicine da prendere. 😊</div>';
  } else {
    const missed = doses.filter((x) => doseStatus(x) === 'missed').length;
    h += missed
      ? `<div class="card next now"><div class="next-label">⚠️ ${missed === 1 ? '1 medicina non risulta presa' : missed + ' medicine non risultano prese'} oggi.</div><div>Se le hai prese, toccale qui sotto.</div></div>`
      : '<div class="card next"><div class="next-label">Per oggi non ci sono altre medicine.</div></div>';
  }
  if (doses.length) {
    h += `<div class="progress-line">Oggi: <b>${taken} su ${doses.length}</b> prese<div class="bar"><i style="width:${Math.round(taken / doses.length * 100)}%"></i></div></div>`;
  }
  for (const g of groups) {
    const p = period(g.t);
    h += `<h2 class="section">${p.icon} <span class="slot-time">${g.t}</span> <small>${p.label}</small></h2>`;
    h += g.items.map(doseRow).join('');
  }
  if (meas.length) h += '<h2 class="section">🩺 Misure di oggi</h2>' + meas.map(measureRow).join('');
  return h;
}

// ---------------------------------------------------------------- vista MEDICINE
function viewFarmaci() {
  let h = lockBar() + `<button class="btn primary huge" data-act="addMed">＋ Aggiungi medicina</button>` + personChips();
  const meds = S.meds.filter(visible);
  if (!meds.length) return h + '<p class="empty">Non ci sono ancora medicine.</p>';
  h += `<h2 class="section">Medicine (${meds.length})</h2>`;
  for (const m of [...meds].sort((a, b) => a.name.localeCompare(b.name))) {
    const e = expiryInfo(m);
    h += `<div class="card">
      <div class="med-top">${pillPic(m)}<div>${whoTag(m)}<div class="name">${esc(medName(m))}</div><div class="sub">${doseText(m)} · ${daysText(m)}</div></div></div>
      <div class="chips times">${m.times.map((t) => `<span class="tchip">${period(t).icon} ${t}</span>`).join('')}</div>
      ${m.notes ? `<div class="note">📝 ${esc(m.notes)}</div>` : ''}
      ${m.until ? `<div class="note">📅 Fino al ${fmtDate(m.until)}</div>` : ''}
      ${m.rx ? `<div class="note">🩺 Serve la ricetta${m.nre ? ' – <b>ricetta pronta</b>' : ''}</div>` : ''}
      ${e ? `<div class="note">${e.expired ? '⛔ Scaduta' : '⏳ Scade'} a ${e.label}</div>` : ''}
      <div class="row2"><button class="btn" data-act="editMed" data-id="${m.id}">✏️ Modifica</button><a class="btn" href="${AIFA_SITE + encodeURIComponent(m.aic || m.name)}" target="_blank" rel="noopener">📄 Foglietto</a></div>
    </div>`;
  }
  return h;
}

// ---------------------------------------------------------------- vista SCORTE
const fmtNre = (s) => String(s || '').replace(/(.{5})(?=.)/g, '$1 ');
function viewScorte() {
  if (!S.meds.length) return '<p class="empty">Aggiungi prima le medicine.</p><button class="btn primary huge" data-act="addMed">＋ Aggiungi medicina</button>';
  const meds = S.meds.filter(visible);
  const list = meds.filter((m) => m.trackStock).sort((a, b) => daysLeft(a) - daysLeft(b));
  const other = meds.filter((m) => !m.trackStock);
  const a = attention(meds);
  let h = lockBar() + personChips();
  if (a.rx.length) {
    h += `<div class="card order"><h2>📝 Ricette da chiedere</h2><ul>${a.rx.map((m) => `<li>${whoTag(m)}<b>${esc(medName(m))}</b>: ${stockText(m)}</li>`).join('')}</ul>
      <button class="btn primary big" data-act="shareRx">📤 Chiedi la ricetta${S.settings.doctorName ? ' a ' + esc(S.settings.doctorName) : ' al medico'}</button>
      <p class="hint">Quando arriva la ricetta, tocca «📝 Ricetta» sulla medicina e scrivi il codice NRE.</p></div>`;
  }
  if (a.order.length) {
    h += `<div class="card order"><h2>🛒 Da ordinare</h2><ul>${a.order.map((m) => `<li>${whoTag(m)}<b>${esc(medName(m))}</b>: ${stockText(m)}${m.nre ? ' – ricetta pronta' : ''}</li>`).join('')}</ul>
      <button class="btn primary big" data-act="shareOrder">📤 Manda la lista${S.settings.contactName ? ' a ' + esc(S.settings.contactName) : ''}</button>
      ${S.settings.phone ? `<a class="btn" href="tel:${esc(S.settings.phone)}">📞 Chiama ${esc(S.settings.contactName || S.settings.phone)}</a>` : ''}</div>`;
  }
  if (a.exp.length) {
    h += `<div class="card order"><h2>⏳ Scadenze</h2><ul>${a.exp.map((m) => { const e = expiryInfo(m); return `<li>${whoTag(m)}<b>${esc(medName(m))}</b>: ${e.expired ? '<span class="badge bad">SCADUTA</span> a' : 'scade a'} ${e.label}</li>`; }).join('')}</ul>
      <p class="hint">Le confezioni scadute vanno portate in farmacia negli appositi contenitori.</p></div>`;
  }
  if (!a.order.length && !a.rx.length && !a.exp.length && list.length) h += '<div class="card ok-card">✅ Tutto a posto: nessuna medicina sta per finire.</div>';
  for (const m of list) {
    const dl = daysLeft(m), st = (m.stock || 0) <= 0 ? 'empty' : needsOrder(m) ? 'low' : 'ok';
    const full = Math.max(m.packSize || 0, m.stock || 0, 1), e = expiryInfo(m);
    h += `<div class="card stock ${st}">${pillPic(m)}<div>
      ${whoTag(m)}<div class="name">${esc(medName(m))}</div>
      <div class="big-num">Ne restano <b>${fmtNum(m.stock)}</b> ${unitLabel(m, m.stock)}</div>
      <div class="bar"><i style="width:${Math.min(100, Math.round((m.stock || 0) / full * 100))}%"></i></div>
      <div class="sub">${st === 'empty' ? '<span class="badge bad">FINITA</span>' : dl === Infinity ? '' : `Bastano per <b>${dl === 1 ? '1 giorno' : dl + ' giorni'}</b> (fino a ${fmtDay(addDays(new Date(), dl))})`} ${st === 'low' ? '<span class="badge bad">DA ORDINARE</span>' : ''}</div>
      ${e ? `<div class="sub">${e.expired ? '⛔ <b>Scaduta</b>' : e.soon ? '⏳ <b>Scade</b>' : 'Scade'} a ${e.label}</div>` : ''}
      ${m.nre ? `<div class="nre">📝 Ricetta pronta<br><b>${esc(fmtNre(m.nre))}</b></div>` : ''}
    </div>
    <div class="row2"><button class="btn success" data-act="restock" data-id="${m.id}">＋ Comprata${m.packSize ? ` (+${m.packSize})` : ''}</button><button class="btn" data-act="fixStock" data-id="${m.id}">✏️ Correggi</button></div>
    ${m.rx || m.nre ? `<button class="btn rxbtn" data-act="setNre" data-id="${m.id}">📝 Ricetta${m.nre ? ': cambia o togli' : ': scrivi il codice NRE'}</button>` : ''}
    </div>`;
  }
  if (other.length) h += `<h2 class="section">Senza conteggio</h2><p class="sub">${other.map((m) => esc(medName(m))).join(', ')}</p>`;
  return h;
}

// ---------------------------------------------------------------- vista DIARIO
function stLabel(r) {
  return { taken: `✓ ${r.at ? hhmm(new Date(r.at)) : 'presa'}`, skipped: 'saltata', missed: '✗ non presa', future: 'da prendere', due: 'adesso' }[r.st] || '';
}
const recsFor = (dk) => dayRecords(dk).filter((r) => viewPerson === 'all' || !multi() || r.p === viewPerson);
function adherence(days) {
  const today = dayKey();
  let tot = 0, ok = 0;
  for (let i = 0; i < days; i++) {
    const dk = dayKey(addDays(new Date(), -i));
    for (const r of recsFor(dk)) {
      if (dk === today && (r.st === 'future' || r.st === 'due')) continue;
      tot++; if (r.st === 'taken') ok++;
    }
  }
  return tot ? Math.round(ok / tot * 100) : null;
}
function viewDiario() {
  let h = personChips() + `<div class="seg"><button class="chip ${diarySeg === 'medicine' ? 'on' : ''}" data-act="diarySeg" data-arg="medicine">💊 Medicine</button><button class="chip ${diarySeg === 'misure' ? 'on' : ''}" data-act="diarySeg" data-arg="misure">🩺 Misure</button></div>`;
  if (diarySeg === 'misure') return h + viewMisure();
  const p7 = adherence(7), p30 = adherence(30);
  h += `<div class="card stats"><div><b>${p7 ?? '–'}${p7 == null ? '' : '%'}</b><span>prese negli ultimi 7 giorni</span></div><div><b>${p30 ?? '–'}${p30 == null ? '' : '%'}</b><span>negli ultimi 30 giorni</span></div></div>
    <button class="btn" data-act="report">🖨️ Resoconto per il medico</button>`;
  let any = false;
  const today = dayKey();
  for (let i = 0; i < 30; i++) {
    const dk = dayKey(addDays(new Date(), -i)), r = recsFor(dk);
    if (!r.length) continue;
    any = true;
    const done = r.filter((x) => x.st === 'taken').length, bad = r.filter((x) => x.st === 'missed' || x.st === 'skipped').length;
    const cls = dk === today ? 'today' : !bad ? 'ok' : !done ? 'bad' : 'some';
    h += `<details class="day ${cls}" ${dk === today ? 'open' : ''}><summary><span class="d">${dk === today ? 'Oggi' : cap(fmtDay(parseKey(dk)))}</span><span class="n">${bad && dk !== today ? '⚠️ ' : dk === today ? '' : '✓ '}${done} su ${r.length}</span></summary>
      <ul>${r.map((x) => `<li class="${x.st}"><span class="t">${x.t}</span><span class="nm">${multi() ? whoTag({ personId: x.p }) : ''}${esc(x.n)}</span><span class="s">${stLabel(x)}</span></li>`).join('')}</ul></details>`;
  }
  if (!any) h += '<p class="empty">Il diario si riempie man mano che segni le medicine.</p>';
  return h;
}

// grafico semplice dell'andamento (linee sottili, punti, etichette dirette; i valori sono anche in tabella sotto)
function sparkline(type, vals) {
  if (vals.length < 2) return '';
  const series = type === 'pressione'
    ? [{ key: 'sys', label: 'Massima', color: '#257de0' }, { key: 'dia', label: 'Minima', color: '#f47230' }]
    : [{ key: 'val', label: MTYPES[type].label, color: '#257de0' }];
  const W = 320, H = 130, L = 34, R = 62, T = 12, B = 22;
  const t0 = vals[0].at, t1 = vals[vals.length - 1].at, span = Math.max(1, t1 - t0);
  const nums = vals.flatMap((v) => series.map((s) => Number(v.v[s.key])).filter((n) => !isNaN(n)));
  let lo = Math.min(...nums), hi = Math.max(...nums);
  if (hi - lo < 1) { lo -= 1; hi += 1; }
  const padv = (hi - lo) * 0.1; lo -= padv; hi += padv;
  const x = (at) => L + (at - t0) / span * (W - L - R);
  const y = (n) => T + (1 - (n - lo) / (hi - lo)) * (H - T - B);
  const fmt = (n) => fmtNum(Math.round(n * 10) / 10);
  let svg = `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento ${esc(MTYPES[type].label)}">`;
  for (const n of [hi - padv, lo + padv]) svg += `<line x1="${L}" x2="${W - R}" y1="${y(n)}" y2="${y(n)}" class="grid"/><text x="${L - 4}" y="${y(n) + 4}" class="ax" text-anchor="end">${fmt(n)}</text>`;
  svg += `<text x="${L}" y="${H - 4}" class="ax">${new Date(t0).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</text><text x="${W - R}" y="${H - 4}" class="ax" text-anchor="end">${new Date(t1).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })}</text>`;
  for (const s of series) {
    const pts = vals.filter((v) => !isNaN(Number(v.v[s.key])));
    if (!pts.length) continue;
    svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((v) => `${x(v.at).toFixed(1)},${y(v.v[s.key]).toFixed(1)}`).join(' ')}"/>`;
    for (const v of pts) {
      svg += `<g><title>${esc(fmtWhen(v.at))}: ${esc(fmt(v.v[s.key]))} ${esc(MTYPES[type].unit)}</title><circle cx="${x(v.at)}" cy="${y(v.v[s.key])}" r="12" fill="transparent"/><circle cx="${x(v.at)}" cy="${y(v.v[s.key])}" r="4" fill="${s.color}" stroke="#fff" stroke-width="2"/></g>`;
    }
    const lastP = pts[pts.length - 1];
    svg += `<text x="${x(lastP.at) + 8}" y="${y(lastP.v[s.key]) + 4}" class="lbl">${esc(fmt(lastP.v[s.key]))}${series.length > 1 ? ' ' + s.label.toLowerCase() : ''}</text>`;
  }
  svg += '</svg>';
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${s.label}</span>`).join('')}</div>` : '';
  return legend + svg;
}
function viewMisure() {
  let h = `<button class="btn primary big" data-act="measureNew">＋ Scrivi una misura</button>`;
  const rem = S.measures.filter(visible);
  h += '<h2 class="section">⏰ Promemoria per misurare</h2>';
  h += rem.map((r) => `<div class="card mrem"><div class="med-top">${mIcon(r.type)}<div>${whoTag(r)}<div class="name">${MTYPES[r.type].label}</div><div class="sub">alle ${r.times.join(', ')} · ${daysText(r)}</div></div></div><button class="btn" data-act="measureRemEdit" data-id="${r.id}">✏️ Modifica</button></div>`).join('')
    || '<p class="hint">Nessun promemoria: puoi farti ricordare di misurare la pressione o la glicemia.</p>';
  h += '<button class="btn" data-act="measureRemNew">＋ Promemoria per misurare</button>';
  for (const [type, T] of Object.entries(MTYPES)) {
    const vals = S.mlog.filter((x) => x.type === type && visible(x)).sort((a, b) => a.at - b.at);
    if (!vals.length) continue;
    const recent = vals.slice(-20), rows = vals.slice(-10).reverse();
    h += `<h2 class="section">${T.icon} ${T.label} <small>${T.unit}</small></h2><div class="card">
      ${sparkline(type, recent)}
      <ul class="mlist">${rows.map((v) => `<li>${multi() ? whoTag(v) : ''}<span class="mv">${esc(T.fmt(v.v))}</span><span class="md">${fmtWhen(v.at)}</span><button class="x-btn small" data-act="measureDel" data-id="${v.id}" aria-label="Cancella questo valore">✕</button></li>`).join('')}</ul></div>`;
  }
  return h;
}

function render() {
  document.documentElement.classList.toggle('size-xl', S.settings.size === 'xl');
  if (tab === 'farmaci' && isLocked()) tab = 'oggi';
  const view = { oggi: viewOggi, farmaci: viewFarmaci, scorte: viewScorte, diario: viewDiario }[tab] || viewOggi;
  $('#view').innerHTML = view();
  document.querySelectorAll('.tabbar button').forEach((b) => {
    b.classList.toggle('active', b.dataset.arg === tab);
    if (b.dataset.arg === 'farmaci') b.hidden = isLocked();
  });
  const a = attention(), n = new Set([...a.order, ...a.rx, ...a.exp].map((m) => m.id)).size, badge = $('#scorte-badge');
  badge.hidden = !n; badge.textContent = n;
  $('#btn-settings').textContent = isLocked() ? '🔒' : '⚙️';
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
  if (s.onMount) s.onMount();
}
function pushSheet(fn) { sheetStack.push(fn); history.pushState({ sheet: sheetStack.length }, ''); renderSheet(); }
function replaceSheet(fn) { if (!sheetStack.length) return pushSheet(fn); sheetStack[sheetStack.length - 1] = fn; renderSheet(); }
function popSheet() { if (curSheet && curSheet.onClose) curSheet.onClose(); sheetStack.pop(); renderSheet(); }
function closeSheets() {
  const n = sheetStack.length;
  if (curSheet && curSheet.onClose) curSheet.onClose();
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
function dialog(inner, wire) {
  return new Promise((res) => {
    const root = $('#dialog-root');
    root.innerHTML = `<div class="dialog-bg"><div class="dialog" role="dialog" aria-modal="true">${inner}</div></div>`;
    const close = (v) => { root.innerHTML = ''; res(v); };
    wire(close);
  });
}
function confirmBox(html, yes = 'Sì', no = 'No') {
  return dialog(`<p>${html}</p><div class="row2"><button class="btn" id="dlg-no">${no}</button><button class="btn primary" id="dlg-yes">${yes}</button></div>`, (close) => {
    $('#dlg-no').onclick = () => close(false);
    $('#dlg-yes').onclick = () => close(true);
  });
}
function numberBox(html, value) {
  return dialog(`<p>${html}</p>
    <div class="stepper"><button id="nb-minus" aria-label="Meno">−</button><input class="big" id="nb-val" type="number" inputmode="decimal" min="0" value="${esc(value)}"><button id="nb-plus" aria-label="Più">+</button></div>
    <div class="row2 mt"><button class="btn" id="dlg-no">Annulla</button><button class="btn primary" id="dlg-yes">OK</button></div>`, (close) => {
    const inp = $('#nb-val'), get = () => Math.max(0, parseFloat(String(inp.value).replace(',', '.')) || 0);
    $('#nb-minus').onclick = () => { inp.value = Math.max(0, get() - 1); };
    $('#nb-plus').onclick = () => { inp.value = get() + 1; };
    $('#dlg-no').onclick = () => close(null);
    $('#dlg-yes').onclick = () => close(get());
  });
}
// campo di testo; opts: { value, placeholder, numeric, secret, extra }
function textBox(html, opts = {}) {
  return dialog(`<p>${html}</p>
    <input class="big ${opts.secret ? 'pin' : ''}" id="tb-val" ${opts.secret ? 'type="password"' : 'type="text"'} ${opts.numeric ? 'inputmode="numeric"' : ''} autocomplete="off" value="${esc(opts.value || '')}" placeholder="${esc(opts.placeholder || '')}" maxlength="${opts.max || 60}">
    ${opts.extra || ''}
    <div class="row2 mt"><button class="btn" id="dlg-no">Annulla</button><button class="btn primary" id="dlg-yes">OK</button></div>`, (close) => {
    const inp = $('#tb-val');
    setTimeout(() => inp.focus(), 50);
    inp.onkeydown = (e) => { if (e.key === 'Enter') close(inp.value.trim()); };
    $('#dlg-no').onclick = () => close(null);
    $('#dlg-yes').onclick = () => close(inp.value.trim());
    if (opts.wire) opts.wire(close, inp);
  });
}

// ---------------------------------------------------------------- orari e giorni (usati da medicine e misure)
function timesEditor(o) {
  return `${o.times.map((t, i) => `<div class="time-row"><span class="per">${period(t).icon} ${period(t).label}</span><input type="time" class="big" value="${t}" data-change="setTime" data-i="${i}" aria-label="Orario"><button class="x-btn" data-act="rmTime" data-i="${i}" aria-label="Togli orario">✕</button></div>`).join('') || '<p class="hint warn-txt">Scegli almeno un orario qui sotto.</p>'}
    <div class="chips mt">${PRESETS.filter((p) => !o.times.includes(p.t)).map((p) => `<button class="chip" data-act="addTime" data-arg="${p.t}">＋ ${p.icon} ${p.label} ${p.t}</button>`).join('')}<button class="chip" data-act="addTime" data-arg="">＋ Altro orario</button></div>`;
}
function daysEditor(o, meta) {
  const show = o.days.length || meta.someDays;
  return `<div class="chips"><button class="chip ${show ? '' : 'on'}" data-act="allDays">Tutti i giorni</button><button class="chip ${show ? 'on' : ''}" data-act="someDays">Solo alcuni giorni</button></div>
    ${show ? `<div class="chips mt">${[1, 2, 3, 4, 5, 6, 0].map((i) => `<button class="chip day ${o.days.includes(i) ? 'on' : ''}" data-act="toggleDay" data-i="${i}">${DAYS[i]}</button>`).join('')}</div>` : ''}`;
}
function personPicker(o) {
  if (!multi()) return '';
  return `<div class="field"><span class="label">Per chi è?</span><div class="chips">${S.people.map((p) => `<button class="chip pchip ${o.personId === p.id ? 'on' : ''}" style="--pc:${esc(p.color)}" data-act="editPerson" data-arg="${p.id}">${esc(p.name || 'Persona')}</button>`).join('')}</div></div>`;
}

// ---------------------------------------------------------------- modulo medicina
function sheetForm() {
  const d = draft, isEdit = !!d.id, showUntil = d.until || draftMeta.untilOpen;
  return {
    title: isEdit ? 'Modifica medicina' : 'Nuova medicina',
    edit: { o: draft, meta: draftMeta },
    body: `${draftMeta.note ? `<div class="banner info"><span>ℹ️</span><span>${draftMeta.note}</span></div>` : ''}
      ${personPicker(d)}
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

      <div class="field"><span class="label">A che ora?</span>${timesEditor(d)}</div>
      <div class="field"><span class="label">Quali giorni?</span>${daysEditor(d, draftMeta)}</div>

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
        <button class="toggle ${d.rx ? 'on' : ''}" data-act="toggleRx" role="switch" aria-checked="${!!d.rx}"><span>🩺 Serve la ricetta del medico</span><b>${d.rx ? 'SÌ' : 'NO'}</b></button>
        ${d.rx ? `<div class="field"><label for="f-nre">Codice della ricetta (NRE) <small>(se ce l'hai già)</small></label>
          <input id="f-nre" class="big code-sm" data-bind="nre" value="${esc(d.nre)}" placeholder="Es. 1200A 12345 67890" autocomplete="off"></div>` : ''}
        <div class="field"><label for="f-exp">Scadenza della confezione <small>(facoltativo)</small></label>
          <input id="f-exp" class="big" type="month" data-bind="expiry" value="${esc(d.expiry)}"></div>
      </div>

      <div class="field"><label for="f-aic">Codice AIC <small>(facoltativo)</small></label>
        <input id="f-aic" class="big" inputmode="numeric" data-bind="aic" value="${esc(d.aic)}" placeholder="9 cifre"></div>
      ${d.principio ? `<p class="hint">Principio attivo: ${esc(titleCase(d.principio))}</p>` : ''}
      ${isEdit ? '<button class="btn danger mt" data-act="formDelete">🗑️ Elimina questa medicina</button>' : ''}`,
    foot: '<button class="btn" data-act="back">Annulla</button><button class="btn primary" data-act="formSave">💾 Salva</button>',
    onMount: () => { if (draftMeta.suggest && d.name) { draftMeta.suggest = false; suggestNames(d.name); } },
  };
}

// ---------------------------------------------------------------- misure: inserimento e promemoria
let mEntry = null;           // { type, personId, dk, k, fixed }
let mDraft = null, mMeta = {};
function sheetMeasureEntry() {
  const T = MTYPES[mEntry.type], last = lastMeasure(mEntry.type, mEntry.personId);
  return {
    title: `${T.icon} ${T.label}`,
    body: `${mEntry.fixed ? '' : `<div class="field"><span class="label">Cosa vuoi scrivere?</span><div class="chips">${Object.entries(MTYPES).map(([k, x]) => `<button class="chip ${k === mEntry.type ? 'on' : ''}" data-act="mEntryType" data-arg="${k}">${x.icon} ${x.label}</button>`).join('')}</div></div>`}
      ${multi() && !mEntry.fixed ? `<div class="field"><span class="label">Di chi?</span><div class="chips">${S.people.map((p) => `<button class="chip pchip ${mEntry.personId === p.id ? 'on' : ''}" style="--pc:${esc(p.color)}" data-act="mEntryPerson" data-arg="${p.id}">${esc(p.name || 'Persona')}</button>`).join('')}</div></div>` : multi() ? `<p class="lead">Per: <b>${esc(personById(mEntry.personId).name)}</b></p>` : ''}
      ${T.fields.map(([f, label, opt]) => `<div class="field"><label for="m-${f}">${label}${opt ? ' <small>(facoltativo)</small>' : ''} ${f === 'hr' ? '' : `<small>${T.unit}</small>`}</label><input id="m-${f}" class="big num-big" type="number" inputmode="decimal" step="any" autocomplete="off"></div>`).join('')}
      ${last ? `<p class="hint">Ultima volta: <b>${esc(mFmt(last.type, last.v))}</b>, ${fmtWhen(last.at)}</p>` : ''}
      ${mEntry.k ? '<button class="btn link" data-act="measureSkip">Oggi non la misuro</button>' : ''}`,
    foot: '<button class="btn" data-act="back">Annulla</button><button class="btn primary" data-act="measureSave">💾 Salva</button>',
    onMount: () => setTimeout(() => { const i = $('#m-' + T.fields[0][0]); if (i) i.focus(); }, 80),
  };
}
function sheetMeasureRem() {
  const o = mDraft;
  return {
    title: o.id ? 'Promemoria misura' : 'Nuovo promemoria',
    edit: { o: mDraft, meta: mMeta },
    body: `<div class="field"><span class="label">Cosa misurare?</span><div class="chips">${Object.entries(MTYPES).map(([k, x]) => `<button class="chip ${k === o.type ? 'on' : ''}" data-act="mRemType" data-arg="${k}">${x.icon} ${x.label}</button>`).join('')}</div></div>
      ${personPicker(o)}
      <div class="field"><span class="label">A che ora?</span>${timesEditor(o)}</div>
      <div class="field"><span class="label">Quali giorni?</span>${daysEditor(o, mMeta)}</div>
      ${o.id ? '<button class="btn danger mt" data-act="mRemDelete">🗑️ Elimina questo promemoria</button>' : ''}`,
    foot: '<button class="btn" data-act="back">Annulla</button><button class="btn primary" data-act="mRemSave">💾 Salva</button>',
  };
}

// ---------------------------------------------------------------- invio di messaggi (lista, ricetta, istruzioni, resoconto)
let sendData = { title: '', text: '', phone: '' };
function sheetSend() {
  const { title, text, phone } = sendData;
  return {
    title,
    body: `<div class="card"><pre class="msg">${esc(text)}</pre></div>
      <a class="btn primary big" href="https://wa.me/${waPhone(phone)}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">💬 WhatsApp</a>
      <a class="btn big" href="sms:${esc(phone || '')}?body=${encodeURIComponent(text)}">✉️ Messaggio SMS</a>
      ${navigator.share ? '<button class="btn big" data-act="nativeShare">📤 Altre app</button>' : ''}
      <button class="btn" data-act="copySend">📋 Copia il testo</button>
      ${phone ? '' : '<p class="hint">Suggerimento: nelle Impostazioni ⚙️ puoi salvare i numeri del familiare e del medico.</p>'}`,
  };
}
function openSend(title, text, phone) { sendData = { title, text, phone }; pushSheet(sheetSend); }
function orderText() {
  const list = S.meds.filter((m) => visible(m) && needsOrder(m));
  return 'Medicine da ordinare:\n' + list.map((m) => `• ${multi() ? (personOf(m).name || '') + ': ' : ''}${medName(m)}${m.aic ? ' (AIC ' + m.aic + ')' : ''}: ${stockText(m)}${m.nre ? ' – ricetta NRE ' + m.nre : ''}`).join('\n');
}
function rxText() {
  const list = S.meds.filter((m) => visible(m) && needsRx(m));
  const groups = {};
  for (const m of list) (groups[m.personId] = groups[m.personId] || []).push(m);
  return `Buongiorno${S.settings.doctorName ? ' ' + S.settings.doctorName : ''},\navrei bisogno della ricetta per:\n` +
    Object.entries(groups).map(([pid, ms]) => `${multi() || personById(pid).name ? (personById(pid).name ? personById(pid).name + ':\n' : '') : ''}${ms.map((m) => `• ${medName(m)} – ${doseText(m)} ${m.times.length === 1 ? 'una volta' : m.times.length + ' volte'} al giorno`).join('\n')}`).join('\n') + '\nGrazie!';
}

// ---------------------------------------------------------------- resoconto per il medico
function reportData() {
  const people = viewPerson === 'all' || !multi() ? S.people : [personById(viewPerson)];
  const from = addDays(new Date(), -29);
  return { people, from, to: new Date() };
}
function reportHTML() {
  const { people, from, to } = reportData();
  const ids = new Set(people.map((p) => p.id));
  const names = people.map((p) => p.name).filter(Boolean).join(', ');
  let h = `<h1>Resoconto medicine e misure</h1>
    <p>${[names ? `<b>${esc(names)}</b>` : '', `dal ${from.toLocaleDateString('it-IT')} al ${to.toLocaleDateString('it-IT')}`, S.settings.doctorName ? 'per ' + esc(S.settings.doctorName) : ''].filter(Boolean).join(' · ')}</p>`;
  const meds = S.meds.filter((m) => ids.has(m.personId));
  h += `<h2>Terapia attuale</h2><table><tr>${multi() ? '<th>Chi</th>' : ''}<th>Medicina</th><th>Dose</th><th>Orari</th><th>Giorni</th><th>Note</th></tr>${meds.map((m) => `<tr>${multi() ? `<td>${esc(personOf(m).name)}</td>` : ''}<td>${esc(medName(m))}</td><td>${doseText(m)}</td><td>${m.times.join(', ')}</td><td>${daysText(m)}${m.until ? ' fino al ' + fmtDate(m.until) : ''}</td><td>${esc(m.notes || '')}</td></tr>`).join('')}</table>`;
  const p7 = adherence(7), p30 = adherence(30);
  h += `<h2>Regolarità</h2><p>Dosi prese: <b>${p7 ?? '–'}%</b> negli ultimi 7 giorni, <b>${p30 ?? '–'}%</b> negli ultimi 30 giorni.</p>`;
  const probs = [];
  for (let i = 0; i < 30; i++) {
    const dk = dayKey(addDays(new Date(), -i));
    for (const r of dayRecords(dk)) if (ids.has(r.p) && (r.st === 'missed' || r.st === 'skipped')) probs.push({ dk, ...r });
  }
  h += `<h2>Dosi non prese o saltate (${probs.length})</h2>` + (probs.length
    ? `<table><tr><th>Giorno</th><th>Ora</th>${multi() ? '<th>Chi</th>' : ''}<th>Medicina</th><th>Esito</th></tr>${probs.map((r) => `<tr><td>${parseKey(r.dk).toLocaleDateString('it-IT')}</td><td>${r.t}</td>${multi() ? `<td>${esc(personById(r.p).name)}</td>` : ''}<td>${esc(r.n)}</td><td>${r.st === 'skipped' ? 'saltata' : 'non presa'}</td></tr>`).join('')}</table>`
    : '<p>Nessuna.</p>');
  const since = new Date(from).setHours(0, 0, 0, 0);
  for (const [type, T] of Object.entries(MTYPES)) {
    const vals = S.mlog.filter((x) => x.type === type && ids.has(x.personId) && x.at >= since).sort((a, b) => a.at - b.at);
    if (!vals.length) continue;
    h += `<h2>${T.label} (${T.unit})</h2><table><tr><th>Quando</th>${multi() ? '<th>Chi</th>' : ''}<th>Valore</th></tr>${vals.map((v) => `<tr><td>${new Date(v.at).toLocaleDateString('it-IT')} ${hhmm(new Date(v.at))}</td>${multi() ? `<td>${esc(personById(v.personId).name)}</td>` : ''}<td>${esc(T.fmt(v.v))}</td></tr>`).join('')}</table>`;
  }
  h += '<p class="small">Dati registrati con l\'app «Le mie medicine». Le dosi risultano prese quando sono state segnate nell\'app.</p>';
  return h;
}
function reportText() {
  const { people } = reportData();
  const ids = new Set(people.map((p) => p.id));
  const names = people.map((p) => p.name).filter(Boolean).join(', ');
  let t = `Resoconto medicine${names ? ' – ' + names : ''} (ultimi 30 giorni)\n\nTerapia:\n`;
  t += S.meds.filter((m) => ids.has(m.personId)).map((m) => `• ${medName(m)}: ${doseText(m)} alle ${m.times.join(', ')} (${daysText(m)})`).join('\n');
  t += `\n\nDosi prese: ${adherence(7) ?? '–'}% negli ultimi 7 giorni, ${adherence(30) ?? '–'}% negli ultimi 30.`;
  for (const [type, T] of Object.entries(MTYPES)) {
    const vals = S.mlog.filter((x) => x.type === type && ids.has(x.personId)).slice(-10);
    if (vals.length) t += `\n\n${T.label} (${T.unit}):\n` + vals.map((v) => `${new Date(v.at).toLocaleDateString('it-IT')} ${hhmm(new Date(v.at))}: ${T.fmt(v.v)}`).join('\n');
  }
  return t;
}
function sheetReport() {
  return {
    title: 'Resoconto per il medico',
    body: `<div class="card report">${reportHTML()}</div>`,
    foot: `${NATIVE ? '' : '<button class="btn primary" data-act="printReport">🖨️ Stampa o PDF</button>'}<button class="btn ${NATIVE ? 'primary' : ''}" data-act="shareReport">📤 Manda</button>`,
  };
}

// ---------------------------------------------------------------- impostazioni
function sheetSettings() {
  const st = S.settings, c = st.care;
  const tg = (key, label) => `<button class="toggle ${st[key] ? 'on' : ''}" data-act="toggleSetting" data-key="${key}" role="switch" aria-checked="${!!st[key]}"><span>${label}</span><b>${st[key] ? 'SÌ' : 'NO'}</b></button>`;
  const perm = notifPermission();
  return {
    title: 'Impostazioni',
    body: `<div class="field"><span class="label">Grandezza del testo</span>
        <div class="chips"><button class="chip ${st.size !== 'xl' ? 'on' : ''}" data-act="setSize" data-arg="grande">Grande</button><button class="chip ${st.size === 'xl' ? 'on' : ''}" data-act="setSize" data-arg="xl">Molto grande</button></div></div>

      <div class="field"><span class="label">👤 ${multi() ? 'Persone' : 'Chi prende le medicine'}</span>
        ${S.people.map((p) => `<div class="person-row"><span class="dot" style="background:${esc(p.color)}"></span><input class="big" data-person="${p.id}" value="${esc(p.name)}" placeholder="Nome (es. Mario)" aria-label="Nome">${multi() ? `<button class="x-btn" data-act="personDelete" data-id="${p.id}" aria-label="Togli persona">✕</button>` : ''}</div>`).join('')}
        <button class="btn" data-act="personAdd">＋ Aggiungi un'altra persona</button>
        <p class="hint">Utile se sullo stesso telefono ci sono le medicine di due persone, per esempio nonno e nonna.</p></div>

      <div class="field"><span class="label">⏰ Allarme</span>
        ${tg('sound', '🔊 Suono')}${tg('voice', '🗣️ Voce che dice il nome')}
        ${canVoiceConfirm() ? tg('voiceConfirm', '🎤 Rispondi a voce («presa», «dopo»)') + (st.voiceConfirm ? '<button class="btn" data-act="voiceTest">🎤 Prova: di\' «presa»</button>' : '') : ''}
        ${tg('wake', '💡 Schermo sempre acceso')}
        <p class="hint">"Schermo sempre acceso" è utile se il telefono resta in carica sul comodino con l'app aperta.</p>
        <button class="btn" data-act="testAlarm">🔔 Prova l'allarme</button></div>

      <div class="field"><span class="label">🔔 Avvisi sul telefono</span>
        ${perm === 'granted' ? '<p>✅ Attivi</p>' : perm === 'denied' ? '<p>❌ Bloccati. Riattivali dalle impostazioni del telefono (Notifiche).</p>' : perm === 'default' ? '<button class="btn primary" data-act="activate">🔔 Attiva gli avvisi</button>' : '<p>Questo telefono non li supporta dal browser: aggiungi l\'app alla schermata Home.</p>'}
        ${NATIVE ? '<p class="hint">Per allarmi sicuri: Impostazioni del telefono → App → Le mie medicine → Batteria → «Senza restrizioni».</p>' : '<p class="hint">Nel browser l\'allarme suona se l\'app è aperta o in sottofondo. Con l\'app Android suona sempre.</p>'}</div>

      <div class="field"><span class="label">🔒 Modalità semplice</span>
        ${tg('simple', 'Proteggi le modifiche con un PIN')}
        <p class="hint">La persona anziana vede solo le medicine di oggi, le scorte e il diario. Per aggiungere, cambiare o cancellare le medicine serve il PIN.</p>
        ${st.simple ? '<button class="btn" data-act="changePin">🔑 Cambia il PIN</button>' : ''}</div>

      <div class="field"><span class="label">👨‍👩‍👧 Avviso al familiare</span>
        <button class="toggle ${c.on ? 'on' : ''}" data-act="toggleCare" role="switch" aria-checked="${c.on}"><span>Avvisa un familiare se le medicine non vengono segnate</span><b>${c.on ? 'SÌ' : 'NO'}</b></button>
        ${c.on ? `<div class="card care">
          <p>Sul telefono del familiare: installa l'app gratuita <b>ntfy</b>, tocca <b>＋</b> e scrivi questo codice:</p>
          <p class="code-box">${esc(c.topic)}</p>
          <button class="btn primary" data-act="careShare">📤 Manda le istruzioni al familiare</button>
          <button class="btn" data-act="careTest">🔔 Manda un avviso di prova</button>
          <span class="label mt">Avvisa se non segnate entro</span>
          <div class="chips">${[15, 30, 60, 120].map((m) => `<button class="chip ${Number(c.delay) === m ? 'on' : ''}" data-act="careDelay" data-arg="${m}">${m < 60 ? m + ' minuti' : m / 60 + (m === 60 ? ' ora' : ' ore')}</button>`).join('')}</div>
          <button class="toggle mt ${c.names ? 'on' : ''}" data-act="careNamesToggle" role="switch" aria-checked="${c.names}"><span>Scrivi i nomi delle medicine nell'avviso</span><b>${c.names ? 'SÌ' : 'NO'}</b></button>
          <p class="hint">L'avviso arriva anche se questo telefono è spento. Arriva anche se l'app non viene aperta per più di un giorno. Gli avvisi passano dal servizio gratuito ntfy.sh: chi conosce il codice può leggerli.</p></div>` : '<p class="hint">Se una medicina non viene segnata come presa, il familiare riceve un avviso sul suo telefono.</p>'}</div>

      <div class="field"><label for="s-contact">📞 Familiare o farmacia (per ordinare)</label>
        <input id="s-contact" class="big" data-bind="settings.contactName" value="${esc(st.contactName)}" placeholder="Es. Figlia Maria, Farmacia">
        <input class="big mt" type="tel" data-bind="settings.phone" value="${esc(st.phone)}" placeholder="Numero di telefono" aria-label="Numero del familiare"></div>
      <div class="field"><label for="s-doc">🩺 Medico (per le ricette)</label>
        <input id="s-doc" class="big" data-bind="settings.doctorName" value="${esc(st.doctorName)}" placeholder="Es. Dottor Rossi">
        <input class="big mt" type="tel" data-bind="settings.doctorPhone" value="${esc(st.doctorPhone)}" placeholder="Numero del medico" aria-label="Numero del medico"></div>

      <div class="field"><span class="label">💾 Copia di sicurezza</span>
        <div class="row2"><button class="btn" data-act="exportData">💾 Salva copia</button><button class="btn" data-act="importData">📂 Ripristina</button></div></div>
      <p class="disclaimer">Questa app è solo un promemoria e non sostituisce il medico o il farmacista: per dubbi su dosi e orari chiedi sempre a loro. I dati restano su questo telefono (tranne gli avvisi al familiare, se attivi).</p>
      <button class="btn danger" data-act="resetAll">Cancella tutti i dati</button>`,
  };
}
