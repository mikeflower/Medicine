'use strict';
/* Le mie medicine — schermate di inserimento (descrizione, foto, codice) */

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

function waPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1); else if (d.startsWith('00')) d = d.slice(2);
  else if (d.length === 10 && d.startsWith('3')) d = '39' + d;
  return d;
}

