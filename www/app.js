'use strict';
/* Versie: verhoog bij elke wijziging */
const APP_VERSION = '3.2';
const APP_DATE = '2026-12-11';

/* ============ Opslag ============ */
const KEY = 'taken-app-v1';
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
/* tasks: { id, title, note, days:[1..7] (ma=1 … zo=7) voor wekelijks, date:'JJJJ-MM-DD' voor één keer }
   done:  { 'JJJJ-MM-DD': { taskId: true } }  – afvinken geldt per datum, dus elke week begin je weer schoon
   seq:   { '1'..'7': [taskIds] }             – eigen volgorde per weekdag (door slepen) */
const seed = () => ({ version: 1, tasks: [], done: {}, seq: {}, labels: ['Boodschappen'], settings: { badge: true } });
let state;
try { state = JSON.parse(localStorage.getItem(KEY)) || seed(); } catch { state = seed(); }
state.tasks = state.tasks || []; state.done = state.done || {}; state.seq = state.seq || {};
state.settings = { badge: true, heart: true, ...(state.settings || {}) };
if (!Array.isArray(state.labels)) state.labels = ['Boodschappen'];
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { toast('Opslaan mislukt'); } };
save();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ============ Hulpfuncties ============ */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseISO = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => iso(new Date());
const MONTHS = ['jan','feb','mrt','apr','mei','jun','jul','aug','sep','okt','nov','dec'];
const fmtDate = s => { if (!s) return ''; const d = parseISO(s); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
const fmtDateY = s => { if (!s) return ''; const d = parseISO(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`; };
const DAYNAMES = ['maandag','dinsdag','woensdag','donderdag','vrijdag','zaterdag','zondag'];
const SHORT = ['ma','di','wo','do','vr','za','zo'];
const wd = s => (parseISO(s).getDay() + 6) % 7 + 1;           // 1 = maandag … 7 = zondag
const addDays = (s, n) => { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); };
const weekStart = s => addDays(s, 1 - wd(s));
const weekNo = s => { const d = parseISO(s); d.setDate(d.getDate() + 4 - ((d.getDay() + 6) % 7 + 1)); const y = new Date(d.getFullYear(), 0, 1); return Math.ceil(((d - y) / 864e5 + 1) / 7); };
const dm = s => { const d = parseISO(s); return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}`; };
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

/* Welke taken staan er op een datum, in de eigen volgorde */
const taskById = id => state.tasks.find(t => t.id === id);
// t.skip: datums waarop een herhalende taak één keer niet geldt (gewijzigd, verplaatst of verwijderd)
const onDate = (t, date) => t.date ? t.date === date : (t.days || []).includes(wd(date)) && !(t.skip || []).includes(date);
/* Labels: elke taak kan één label hebben (bijv. Boodschappen). Met het filter bovenaan zie je alleen die taken. */
let labelFilter = '';
const matches = t => !labelFilter || (t.label || '') === labelFilter;
const shownOn = date => tasksOn(date).filter(matches);
function filterBar() {
  const used = state.labels.filter(l => state.tasks.some(t => t.label === l));
  if (labelFilter && !used.includes(labelFilter)) labelFilter = '';
  if (!used.length) return '';
  return `<div class="chips">${[['', 'Alles'], ...used.map(l => [l, l])].map(([k, n]) => `<button class="chip ${labelFilter === k ? 'on' : ''}" data-lf="${esc(k)}">${esc(n)}</button>`).join('')}</div>`;
}
function bindFilter(root) { root.querySelectorAll('[data-lf]').forEach(c => c.onclick = () => { labelFilter = c.dataset.lf; render(); }); }
function tasksOn(date) {
  const w = wd(date), seq = state.seq[w] || [];
  const list = state.tasks.filter(t => onDate(t, date));
  const rank = t => { const i = seq.indexOf(t.id); return i < 0 ? 1e6 + state.tasks.indexOf(t) : i; };
  return list.sort((a, b) => rank(a) - rank(b));
}
const isDone = (date, id) => !!(state.done[date] || {})[id];
// Zet ids (in de gewenste volgorde) op hun plek binnen de volgorde van die weekdag
function applyOrder(date, ids) {
  const w = wd(date);
  let seq = (state.seq[w] || []).filter(id => taskById(id));
  tasksOn(date).forEach(t => { if (!seq.includes(t.id)) seq.push(t.id); });
  ids.forEach(id => { if (!seq.includes(id)) seq.push(id); });
  const pos = ids.map(id => seq.indexOf(id)).sort((a, b) => a - b);
  pos.forEach((p, i) => { seq[p] = ids[i]; });
  state.seq[w] = seq;
}

/* ============ Herhalende taken: alleen deze of hele reeks ============ */
const longDate = s => `${DAYNAMES[wd(s) - 1]} ${parseISO(s).getDate()} ${parseISO(s).toLocaleDateString('nl-NL', { month: 'long' })}`;
const daysLabel = days => days.length === 7 ? 'elke dag' : days.length === 5 && !days.includes(6) && !days.includes(7) ? 'elke werkdag'
  : days.length <= 2 ? 'elke ' + days.map(d => DAYNAMES[d - 1]).join(' en ') : 'elke ' + days.map(d => SHORT[d - 1]).join(', ');
function moveDone(fromDate, fromId, toDate, toId) {
  if (!isDone(fromDate, fromId)) return;
  delete state.done[fromDate][fromId]; if (!Object.keys(state.done[fromDate]).length) delete state.done[fromDate];
  state.done[toDate] = state.done[toDate] || {}; state.done[toDate][toId] = true;
}
// Haalt één dag uit de reeks en zet er een losse taak voor in de plaats (met eventuele wijzigingen)
function detach(src, fromDate, fields = {}) {
  const shown = tasksOn(fromDate).map(x => x.id);
  src.skip = [...new Set([...(src.skip || []), fromDate])].sort();
  const one = { id: uid(), title: src.title, note: src.note, label: src.label || '', days: [], date: fromDate, ...fields };
  state.tasks.push(one);
  if (one.date === fromDate) applyOrder(fromDate, shown.map(id => id === src.id ? one.id : id));
  moveDone(fromDate, src.id, one.date, one.id);
  return one;
}
// Verplaatst één keer van een taak naar een andere datum (bij een herhalende taak alleen die ene keer)
function moveOccurrence(t, fromDate, toDate) {
  if (!t || fromDate === toDate) return false;
  if (!t.date && onDate(t, toDate)) return false; // herhalende taak staat die dag al
  if (t.date) { moveDone(fromDate, t.id, toDate, t.id); t.date = toDate; applyOrder(toDate, tasksOn(toDate).map(x => x.id)); }
  else detach(t, fromDate, { date: toDate });
  return true;
}
function askSeries(title, t, date, onOnly, onAll, onCancel) {
  openSheet(`<h2>${title}</h2>
    <p class="hint">“${esc(t.title)}” is een herhalende taak (${daysLabel(t.days)}).</p>
    <div class="choice">
      <button class="btn primary" id="c-one">Alleen deze taak<small>${longDate(date)}</small></button>
      <button class="btn ghost" id="c-all">Hele reeks<small>${daysLabel(t.days)}</small></button>
      <button class="btn ghost" id="c-no">Annuleren</button></div>`, root => {
    root.querySelector('#c-one').onclick = () => { onOnly(); save(); closeSheet(); render(); };
    root.querySelector('#c-all').onclick = () => { onAll(); save(); closeSheet(); render(); };
    root.querySelector('#c-no').onclick = () => { closeSheet(); if (onCancel) onCancel(); };
  });
}

/* ============ UI-basis ============ */
let tab = 'day';
let showPast = false;
let showDone = false; // afgevinkte taken op de Dag standaard ingeklapt
let viewDate = today();

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 1800); }
function openSheet(html, onMount) { $('#sheet-body').innerHTML = html; $('#sheet').classList.add('on'); $('#scrim').classList.add('on'); $('#sheet').scrollTop = 0; onMount && onMount($('#sheet-body')); }
function closeSheet() { $('#sheet').classList.remove('on'); $('#scrim').classList.remove('on'); }
$('#scrim').onclick = () => { closeSheet(); if (document.querySelector('#c-no')) render(); };

document.querySelectorAll('nav.tabs button').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo(0, 0); });

const GRIP = '<div class="grip" aria-label="Verslepen"><svg viewBox="0 0 24 24"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></div>';
const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

function itemHTML(t, date) {
  const done = isDone(date, t.id);
  const tag = (t.label ? `<span class="pill tag">${esc(t.label)}</span>` : '');
  return `<div class="item ${done ? 'done' : 'open'}" data-id="${t.id}" data-date="${date}">
    <button class="check ${done ? 'on' : ''}" data-check="${t.id}" data-date="${date}" aria-label="Afvinken">${CHECK_SVG}</button>
    <div class="main"><div class="t">${esc(t.title) || 'Naamloos'}</div>${t.note || tag ? `<div class="s note">${tag}${esc(t.note)}</div>` : ''}</div>${GRIP}</div>`;
}
function bindItems(root) {
  root.querySelectorAll('[data-check]').forEach(b => b.onclick = e => { e.stopPropagation(); toggleDone(b.dataset.date, b.dataset.check); });
  root.querySelectorAll('.item[data-id]').forEach(el => el.onclick = () => editTask(el.dataset.id, { date: el.dataset.date }));
}
/* Beloning: een bordeauxrood hartje springt naar voren als je een taak afrondt */
// Handgetekende, iets scheve hartvorm (geen perfect symmetrisch icoon)
const HEART_PATH = 'M50 89C39 81 15 66 9.5 45 5.5 28 15 12.5 30.5 12.5 41 12.8 47.5 20 51 29.5 55 19 63 10.5 75.5 11.2 90 12 98 26.5 92.5 44 86.5 63 63.5 79.5 50 89Z';
const HEART = `<svg viewBox="0 0 100 100"><path d="${HEART_PATH}"/></svg>`;
const HEART_BIG = `<svg viewBox="0 0 100 100"><path d="${HEART_PATH}"/><path class="shine" d="M20 33c1-9 8-14 15-12"/></svg>`;
function celebrate() {
  if (!state.settings.heart) return;
  const box = document.createElement('div'); box.className = 'heartpop';
  const minis = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2 + Math.random() * .5, r = 120 + Math.random() * 60;
    return `<i style="--dx:${Math.round(Math.cos(a) * r)}px;--dy:${Math.round(Math.sin(a) * r)}px;--d:${(Math.random() * .12).toFixed(2)}s;--s:${(.45 + Math.random() * .35).toFixed(2)}">${HEART}</i>`;
  }).join('');
  box.innerHTML = `<b><span class="ring"></span><span class="ring r2"></span>${HEART_BIG}</b>${minis}`;
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 2700);
}
function toggleDone(date, id) {
  const t = taskById(id); if (!t) return;
  state.done[date] = state.done[date] || {};
  if (state.done[date][id]) { delete state.done[date][id]; toast('Weer op te doen gezet'); }
  else { state.done[date][id] = true; toast(`${t.title} gedaan`); celebrate(); }
  if (!Object.keys(state.done[date]).length) delete state.done[date];
  save(); render();
}

/* ============ Dag ============ */
function renderDay() {
  const d = viewDate, w = wd(d), t0 = today();
  const ws = weekStart(d);
  const all = shownOn(d);
  const open = all.filter(t => !isDone(d, t.id)), done = all.filter(t => isDone(d, t.id));
  const pct = all.length ? Math.round(done.length / all.length * 100) : 0;
  const rel = d === t0 ? 'vandaag' : d === addDays(t0, 1) ? 'morgen' : d === addDays(t0, -1) ? 'gisteren' : '';
  // 7 dagen met de bekeken dag (standaard vandaag) groot in het midden
  // schuifbare strook: 4 weken terug en 8 weken vooruit, bekeken dag groot in het midden
  const chips = Array.from({ length: 85 }, (_, i) => i - 28).map(off => {
    const date = addDays(d, off), s = SHORT[wd(date) - 1], ts = shownOn(date), left = ts.filter(t => !isDone(date, t.id)).length;
    const mark = !ts.length ? '' : left ? `<i>${left}</i>` : '<i class="alldone">✓</i>';
    return `<button class="dchip ${date === d ? 'on' : ''} ${date === t0 ? 'today' : ''} ${date < t0 ? 'past' : ''}" data-date="${date}"><span>${s}</span><b>${parseISO(date).getDate()}</b>${mark || '<i></i>'}</button>`;
  }).join('');

  $('#v-day').innerHTML = `
    <div class="monthbar">
      <button class="iconbtn" id="prevD" aria-label="Vorige dag">‹</button>
      <div style="text-align:center"><div class="lbl">${cap(DAYNAMES[w - 1])} ${parseISO(d).getDate()} ${parseISO(d).toLocaleDateString('nl-NL', { month: 'long' })}</div><div class="k">${rel ? cap(rel) : 'Week ' + weekNo(d)}${d < t0 ? ' · archief' : ''}</div>${d === t0 ? '' : '<button class="todaybtn" id="toToday">Naar vandaag</button>'}</div>
      <button class="iconbtn" id="nextD" aria-label="Volgende dag">›</button>
    </div>
    <div class="days7">${chips}</div>
    ${filterBar()}
    ${d < t0 && open.length ? `<div class="pastnote"><span>${open.length} ${open.length === 1 ? 'taak' : 'taken'} niet afgerond</span><button id="mvAll">Alles naar vandaag</button></div>` : ''}
    ${open.length ? `<div class="section-h big">Te doen</div><div class="list" data-group="open" data-date="${d}">${open.map(t => itemHTML(t, d)).join('')}</div>` : ''}
    ${!all.length ? `<div class="emptystate">${labelFilter ? `Geen taken met label ${esc(labelFilter)} op ${DAYNAMES[w - 1]}.` : `Nog geen taken op ${DAYNAMES[w - 1]}.<br>Voeg hieronder je eerste taak toe.`}</div>`
      : !open.length ? `<div class="emptystate alldone">Alles gedaan voor ${rel || DAYNAMES[w - 1]}! <span class="miniheart">${HEART}</span></div>` : ''}
    <div class="addrow"><button class="addbtn2" id="addOnce">＋ ${d === t0 ? 'Alleen vandaag' : 'Alleen deze dag'}</button><button class="addbtn2" id="addDaily">＋ Elke dag</button></div>
    ${all.length ? `<div class="bottomzone" id="bz">
      <div class="donecard">
        <button class="fold" id="doneT" ${done.length ? '' : 'disabled'} aria-expanded="${showDone}"><span class="dh">Gedaan <span class="cnt">(${done.length})</span></span>${done.length ? `<span class="foldlink">${showDone ? 'Verbergen ▾' : 'Tonen ›'}</span>` : ''}</button>
        <div class="prog"><div class="bar"><i style="width:${pct}%"></i></div><span class="num">${done.length} van ${all.length}${labelFilter ? ' ' + esc(labelFilter.toLowerCase()) : ''}</span></div>
      </div>
      ${showDone && done.length ? `<div class="list" data-group="done" data-date="${d}">${done.map(t => itemHTML(t, d)).join('')}</div>` : ''}
    </div>` : ''}`;

  const v = $('#v-day');
  v.classList.toggle('past', d < t0);
  const ma = $('#mvAll');
  if (ma) ma.onclick = () => {
    let n = 0, al = 0; open.forEach(t => { if (moveOccurrence(t, d, t0)) n++; else al++; });
    save(); viewDate = t0; render();
    toast(n ? `${n} ${n === 1 ? 'taak' : 'taken'} naar vandaag${al ? ` · ${al} stond${al === 1 ? '' : 'en'} er al` : ''}` : 'Deze taken staan vandaag al op je lijst');
  };
  $('#prevD').onclick = () => { viewDate = addDays(viewDate, -1); render(); };
  $('#nextD').onclick = () => { viewDate = addDays(viewDate, 1); render(); };
  const tt = $('#toToday'); if (tt) tt.onclick = () => { viewDate = today(); render(); };
  v.querySelectorAll('.dchip').forEach(c => c.onclick = () => { viewDate = c.dataset.date; render(); });
  const strip = v.querySelector('.days7'), onChip = strip.querySelector('.dchip.on');
  if (onChip) strip.scrollLeft = onChip.offsetLeft - (strip.clientWidth - onChip.offsetWidth) / 2;
  bindFilter(v);
  const dt = $('#doneT'); if (dt) dt.onclick = () => { showDone = !showDone; render(); };
  $('#addDaily').onclick = () => editTask(null, { days: [1, 2, 3, 4, 5, 6, 7], date: d });
  $('#addOnce').onclick = () => editTask(null, { once: true, date: d });
  bindItems(v);
  makeDraggable(v, ({ lists }) => { lists.forEach(l => applyOrder(l.date, l.ids)); save(); render(); });
}

/* ============ Swipen tussen dagen ============
   Veeg op de Dag naar links (volgende dag) of rechts (vorige dag). Niet vanaf het sleepgreepje of de filterbalk. */
(function () {
  const v = $('#v-day');
  let sx = 0, sy = 0, dx = 0, active = false, decided = false, horiz = false, busy = false;
  v.addEventListener('touchstart', e => {
    active = false;
    if (busy || e.touches.length !== 1 || e.target.closest('.grip, .chips, .days7') || document.body.classList.contains('nosel')) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; active = true; decided = false; horiz = false;
  }, { passive: true });
  v.addEventListener('touchmove', e => {
    if (!active) return;
    const mx = e.touches[0].clientX - sx, my = e.touches[0].clientY - sy;
    if (!decided) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      decided = true; horiz = Math.abs(mx) > Math.abs(my) * 1.3;
      if (!horiz) { active = false; return; }
      v.style.transition = 'none';
    }
    e.preventDefault();
    dx = mx;
    v.style.transform = `translateX(${dx * 0.85}px)`;
    v.style.opacity = String(1 - Math.min(0.35, Math.abs(dx) / 900));
  }, { passive: false });
  const end = () => {
    if (!active || !horiz) { active = false; return; }
    active = false;
    const w = window.innerWidth;
    v.style.transition = 'transform .18s ease-out, opacity .18s ease-out';
    if (Math.abs(dx) < Math.min(80, w * 0.2)) { v.style.transform = ''; v.style.opacity = ''; return; }
    const dir = dx < 0 ? 1 : -1;   // naar links vegen = volgende dag
    busy = true;
    v.style.transform = `translateX(${-dir * w}px)`; v.style.opacity = '0';
    setTimeout(() => {
      viewDate = addDays(viewDate, dir); render();
      v.style.transition = 'none'; v.style.transform = `translateX(${dir * w * 0.35}px)`; v.style.opacity = '0';
      void v.offsetWidth;
      v.style.transition = 'transform .22s ease-out, opacity .22s ease-out'; v.style.transform = ''; v.style.opacity = '';
      setTimeout(() => { v.style.transition = ''; busy = false; }, 240);
    }, 170);
  };
  v.addEventListener('touchend', end);
  v.addEventListener('touchcancel', end);
})();

/* ============ Week ============ */
function renderWeek() {
  const ws = weekStart(viewDate), t0 = today(), isCur = ws === weekStart(t0);
  const we = addDays(ws, 6);
  let total = 0, doneN = 0;
  let pastN = 0;
  const blocks = SHORT.map((s, i) => {
    const date = addDays(ws, i), ts = shownOn(date), past = date < t0;
    total += ts.length; doneN += ts.filter(t => isDone(date, t.id)).length;
    if (past) { pastN++; if (!showPast) return ''; }
    return `<div class="dayblock ${past ? 'past' : ''}"><div class="section-h big"><span><span class="dn" data-goto="${date}">${cap(DAYNAMES[i])}</span><span class="dd">${dm(date)}</span>${date === t0 ? '<span class="pill green">vandaag</span>' : ''}</span>
      <button class="todaybtn" data-add="${i + 1}" data-date="${date}" aria-label="Taak toevoegen op ${DAYNAMES[i]}">＋ Taak</button></div>
      <div class="list" data-group="week" data-day="${i + 1}" data-date="${date}">${ts.map(t => itemHTML(t, date)).join('')}</div></div>`;
  }).join('');
  const pct = total ? Math.round(doneN / total * 100) : 0;

  $('#v-week').innerHTML = `
    <div class="monthbar">
      <button class="iconbtn" id="prevW" aria-label="Vorige week">‹</button>
      <div style="text-align:center"><div class="lbl">WEEK ${weekNo(ws)}</div><div class="k">${fmtDate(ws)} t/m ${fmtDate(we)}</div>${isCur ? '' : '<button class="todaybtn" id="curW">Naar deze week</button>'}</div>
      <button class="iconbtn" id="nextW" aria-label="Volgende week">›</button>
    </div>
    ${filterBar()}
    <p class="hint" style="margin:0 4px 4px">Sleep een taak aan het greepje naar een andere plek of een andere dag.</p>
    ${pastN ? `<button class="pasttoggle" id="pastT">${showPast ? '▾ Afgelopen dagen verbergen' : `▸ ${pastN === 7 ? 'Deze week is voorbij' : 'Afgelopen dagen'} (${pastN}) tonen`}</button>` : ''}
    ${blocks}
    <div class="summary" style="margin-top:22px">
      <div class="row"><div><div class="k">Gedaan deze week</div><div class="big num">${doneN} van ${total}</div></div>
      <div style="text-align:right"><div class="k">Voortgang</div><div class="num" style="font-weight:600">${pct}%</div></div></div>
      <div class="bar"><i style="width:${pct}%"></i></div></div>`;

  const v = $('#v-week');
  const pt = $('#pastT'); if (pt) pt.onclick = () => { showPast = !showPast; render(); };
  $('#prevW').onclick = () => { viewDate = addDays(viewDate, -7); render(); };
  $('#nextW').onclick = () => { viewDate = addDays(viewDate, 7); render(); };
  const cw = $('#curW'); if (cw) cw.onclick = () => { viewDate = today(); render(); };
  v.querySelectorAll('[data-goto]').forEach(el => el.onclick = () => { viewDate = el.dataset.goto; tab = 'day'; render(); window.scrollTo(0, 0); });
  bindFilter(v);
  v.querySelectorAll('[data-add]').forEach(b => b.onclick = () => editTask(null, { day: Number(b.dataset.add), date: b.dataset.date }));
  bindItems(v);
  makeDraggable(v, ({ moved, lists }) => {
    const t = taskById(moved.id);
    if (t && moved.from.date !== moved.to.date) {
      const to = moved.to, from = moved.from;
      if (t.date) {
        // eenmalige taak verhuist naar de nieuwe datum, inclusief afvinkstatus
        if (isDone(from.date, t.id)) {
          delete state.done[from.date][t.id]; if (!Object.keys(state.done[from.date]).length) delete state.done[from.date];
          state.done[to.date] = state.done[to.date] || {}; state.done[to.date][t.id] = true;
        }
        t.date = to.date;
      } else {
        // herhalende taak: vragen of alleen deze dag of de hele reeks verschuift
        const order = () => lists.filter(l => l.date !== to.date).forEach(l => applyOrder(l.date, [...new Set(l.ids)]));
        askSeries('Taak verplaatsen', t, from.date, () => {
          const one = detach(t, from.date, { date: to.date });
          const ids = lists.find(l => l.date === to.date).ids.slice(); ids[moved.index] = one.id;
          order(); applyOrder(to.date, [...new Set(ids)]);
          toast(`Alleen ${longDate(from.date)} verplaatst`);
        }, () => {
          if (t.days.includes(to.day)) { toast(`Staat al op ${DAYNAMES[to.day - 1]}`); return; }
          t.days = t.days.filter(x => x !== from.day).concat(to.day).sort((a, b) => a - b);
          order(); applyOrder(to.date, [...new Set(lists.find(l => l.date === to.date).ids)]);
          toast(`Reeks verplaatst naar ${DAYNAMES[to.day - 1]}`);
        }, () => render());
        return;
      }
      toast(`Verplaatst naar ${DAYNAMES[to.day - 1]}`);
    }
    lists.forEach(l => applyOrder(l.date, [...new Set(l.ids)]));
    save(); render();
  });
}

/* ============ Slepen ============
   Via het greepje rechts. Werkt binnen een lijst en tussen lijsten met dezelfde data-group (de dagen in Week). */
function makeDraggable(root, onDrop) {
  root.querySelectorAll('.list[data-group] .grip').forEach(g => {
    g.addEventListener('click', e => e.stopPropagation());
    g.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
    g.addEventListener('mousedown', e => e.preventDefault());
    g.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      const item = g.closest('.item'), fromList = item.parentElement, group = fromList.dataset.group;
      const lists = [...root.querySelectorAll(`.list[data-group="${group}"]`)];
      const snapshot = () => lists.map(l => [...l.querySelectorAll(':scope > .item')].map(x => x.dataset.id).join(',')).join('|');
      const before = snapshot();
      const r = item.getBoundingClientRect();
      const ph = document.createElement('div'); ph.className = 'ph'; ph.style.height = r.height + 'px';
      fromList.insertBefore(ph, item);
      Object.assign(item.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px' });
      item.classList.add('dragging'); document.body.classList.add('nosel');
      const offY = e.clientY - r.top;
      let lastY = e.clientY, raf = 0, running = true;
      try { g.setPointerCapture(e.pointerId); } catch {}
      const nextReal = el => { let n = el.nextElementSibling; while (n && n === item) n = n.nextElementSibling; return n; };
      const place = () => {
        item.style.top = (lastY - offY) + 'px';
        let target = lists[0], best = Infinity;
        lists.forEach(l => { const lr = l.getBoundingClientRect(); const dist = lastY < lr.top ? lr.top - lastY : lastY > lr.bottom ? lastY - lr.bottom : 0; if (dist < best) { best = dist; target = l; } });
        let beforeEl = null;
        for (const o of target.querySelectorAll(':scope > .item')) {
          if (o === item) continue;
          const or = o.getBoundingClientRect();
          if (lastY < or.top + or.height / 2) { beforeEl = o; break; }
        }
        if (ph.parentElement !== target || nextReal(ph) !== beforeEl) {
          if (beforeEl) target.insertBefore(ph, beforeEl); else target.appendChild(ph);
        }
      };
      const tick = () => {
        if (!running) return;
        const edge = 80, bottomBar = 90;
        if (lastY < edge) window.scrollBy(0, -10); else if (lastY > window.innerHeight - bottomBar - edge / 2) window.scrollBy(0, 10);
        place(); raf = requestAnimationFrame(tick);
      };
      const move = ev => { lastY = ev.clientY; };
      const end = () => {
        running = false; cancelAnimationFrame(raf);
        g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', end); g.removeEventListener('pointercancel', end);
        const toList = ph.parentElement;
        toList.insertBefore(item, ph); ph.remove();
        item.classList.remove('dragging'); item.style.left = item.style.top = item.style.width = '';
        document.body.classList.remove('nosel');
        if (snapshot() === before) return;
        const info = l => ({ day: Number(l.dataset.day) || wd(l.dataset.date), date: l.dataset.date });
        onDrop({
          moved: { id: item.dataset.id, from: info(fromList), to: info(toList), index: [...toList.querySelectorAll(':scope > .item')].indexOf(item) },
          lists: lists.map(l => ({ ...info(l), ids: [...l.querySelectorAll(':scope > .item')].map(x => x.dataset.id) })),
        });
      };
      g.addEventListener('pointermove', move); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
      raf = requestAnimationFrame(tick);
    });
  });
}

/* ============ Taak toevoegen / bewerken ============ */
function editTask(id, ctx = {}) {
  const isNew = !id;
  const src = isNew ? null : taskById(id);
  if (!isNew && !src) return;
  const t = isNew ? { id: uid(), title: '', note: '', label: labelFilter, days: ctx.once ? [] : (ctx.days || [ctx.day || wd(ctx.date || viewDate)]), date: ctx.once ? (ctx.date || viewDate) : '' }
    : JSON.parse(JSON.stringify(src));
  let once = !!t.date;
  let lab = t.label || '';
  const labelChips = () => [['', 'Geen'], ...state.labels.map(l => [l, l])].map(([k, n]) => `<button type="button" class="chip ${lab === k ? 'on' : ''}" data-lab="${esc(k)}">${esc(n)}</button>`).join('') + '<button type="button" class="chip add" id="t-newlab">＋ Nieuw label</button>';
  const ctxDate = ctx.date || viewDate;
  const titleFor = () => isNew ? (once ? (ctxDate === today() ? 'Taak voor vandaag' : 'Taak voor één dag') : (ctx.days ? 'Taak voor elke dag' : 'Nieuwe wekelijkse taak')) : 'Taak bewerken';
  openSheet(`
    <h2 id="t-h">${titleFor()}</h2>
    <div class="seg" id="t-freq"><button type="button" data-f="week" class="${once ? '' : 'on'}">Elke week</button><button type="button" data-f="once" class="${once ? 'on' : ''}">Eén keer</button></div>
    <div class="field"><label>Taak</label><input id="t-name" value="${esc(t.title)}" placeholder="bijv. Boodschappen doen" enterkeyhint="next"></div>
    <div class="field"><label>Omschrijving</label><textarea id="t-note" placeholder="bijv. Melk, brood en kaas halen bij de AH">${esc(t.note)}</textarea></div>
    <div class="field"><label>Label</label><div class="chips wrap" id="t-labs">${labelChips()}</div>
      <div class="newlab" id="t-newlab-w" style="display:none"><input id="t-newlab-in" placeholder="bijv. Werk of Huishouden" enterkeyhint="done"><button type="button" class="btn primary" id="t-newlab-ok">Toevoegen</button></div></div>
    <div class="field" id="t-days-w" ${once ? 'style="display:none"' : ''}><label>Op welke dag(en)?</label>
      <div class="daypick" id="t-days">${SHORT.map((s, i) => `<button type="button" data-d="${i + 1}" class="${(t.days || []).includes(i + 1) ? 'on' : ''}">${s}</button>`).join('')}</div>
      <div class="quick"><button type="button" data-q="work">Werkdagen</button><button type="button" data-q="all">Elke dag</button><button type="button" data-q="none">Wissen</button></div></div>
    <div class="field" id="t-date-w" ${once ? '' : 'style="display:none"'}><label>Datum</label><input type="date" id="t-date" value="${t.date || ctxDate}"></div>
    ${!isNew ? `<p class="hint" style="margin-top:4px">${isDone(ctxDate, t.id) ? '✓ Gedaan op ' : 'Nog niet gedaan op '}${DAYNAMES[wd(ctxDate) - 1]} ${fmtDate(ctxDate)}. Afvinken doe je met het rondje in de lijst.</p>` : ''}
    ${!isNew && onDate(src, ctxDate) ? `<div class="field"><label>Verplaatsen${src.date ? '' : ' (alleen deze keer)'}</label><div class="movebtns">
      ${ctxDate < today() ? '<button type="button" data-mv="today">Naar vandaag</button>' : ''}
      <button type="button" data-mv="next">${ctxDate === today() ? 'Naar morgen' : 'Naar ' + DAYNAMES[wd(addDays(ctxDate, 1)) - 1]}</button>
      <button type="button" data-mv="pick">Andere dag…</button></div>
      <input type="date" id="t-mvdate" style="display:none;margin-top:8px"></div>` : ''}
    <div class="actions">${isNew ? '' : '<button class="btn danger" id="t-del">Verwijderen</button>'}
      <button class="btn ghost" id="t-cancel">Annuleren</button><button class="btn primary" id="t-save">Opslaan</button></div>`,
    root => {
      root.querySelectorAll('#t-days button').forEach(b => b.onclick = () => b.classList.toggle('on'));
      const bindLabs = () => {
        root.querySelectorAll('#t-labs [data-lab]').forEach(c => c.onclick = () => { lab = c.dataset.lab; root.querySelector('#t-labs').innerHTML = labelChips(); bindLabs(); });
        root.querySelector('#t-newlab').onclick = () => { root.querySelector('#t-newlab-w').style.display = ''; root.querySelector('#t-newlab-in').focus(); };
      };
      bindLabs();
      const addLab = () => {
        const n = root.querySelector('#t-newlab-in').value.trim(); if (!n) return;
        const ex = state.labels.find(l => l.toLowerCase() === n.toLowerCase());
        if (!ex) { state.labels.push(n); save(); }
        lab = ex || n; root.querySelector('#t-newlab-in').value = ''; root.querySelector('#t-newlab-w').style.display = 'none';
        root.querySelector('#t-labs').innerHTML = labelChips(); bindLabs();
      };
      root.querySelector('#t-newlab-ok').onclick = addLab;
      root.querySelector('#t-newlab-in').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addLab(); } };
      root.querySelectorAll('.quick button').forEach(b => b.onclick = () => {
        const set = { work: [1, 2, 3, 4, 5], all: [1, 2, 3, 4, 5, 6, 7], none: [] }[b.dataset.q];
        root.querySelectorAll('#t-days button').forEach(x => x.classList.toggle('on', set.includes(Number(x.dataset.d))));
      });
      root.querySelectorAll('#t-freq button').forEach(b => b.onclick = () => {
        once = b.dataset.f === 'once';
        root.querySelectorAll('#t-freq button').forEach(x => x.classList.toggle('on', x === b));
        root.querySelector('#t-days-w').style.display = once ? 'none' : '';
        root.querySelector('#t-date-w').style.display = once ? '' : 'none';
        if (!once && !root.querySelector('#t-days button.on')) root.querySelector(`#t-days button[data-d="${wd(root.querySelector('#t-date').value || ctxDate)}"]`).classList.add('on');
        root.querySelector('#t-h').textContent = titleFor();
      });
      root.querySelector('#t-cancel').onclick = closeSheet;
      const doMove = to => { if (!to || to === ctxDate) return;
        if (!moveOccurrence(src, ctxDate, to)) { toast(`Staat op ${longDate(to)} al`); return; }
        save(); closeSheet(); render(); toast(`Verplaatst naar ${longDate(to)}`); };
      root.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
        if (b.dataset.mv === 'today') doMove(today());
        else if (b.dataset.mv === 'next') doMove(addDays(ctxDate, 1));
        else { const inp = root.querySelector('#t-mvdate'); inp.style.display = ''; inp.value = addDays(ctxDate, 1); inp.focus(); try { inp.showPicker && inp.showPicker(); } catch {} }
      });
      const mvd = root.querySelector('#t-mvdate'); if (mvd) mvd.onchange = () => doMove(mvd.value);
      const del = root.querySelector('#t-del');
      if (del) del.onclick = () => {
        if (!src.date) {
          askSeries('Taak verwijderen', src, ctxDate, () => {
            src.skip = [...new Set([...(src.skip || []), ctxDate])].sort();
            if (isDone(ctxDate, src.id)) { delete state.done[ctxDate][src.id]; if (!Object.keys(state.done[ctxDate]).length) delete state.done[ctxDate]; }
            toast(`Alleen ${longDate(ctxDate)} verwijderd`);
          }, () => {
            state.tasks = state.tasks.filter(x => x.id !== src.id);
            Object.values(state.seq).forEach(s => { const i = s.indexOf(src.id); if (i >= 0) s.splice(i, 1); });
            Object.keys(state.done).forEach(k => { delete state.done[k][src.id]; if (!Object.keys(state.done[k]).length) delete state.done[k]; });
            toast('Hele reeks verwijderd');
          });
          return;
        }
        if (del.dataset.sure) {
          state.tasks = state.tasks.filter(x => x.id !== t.id);
          Object.values(state.seq).forEach(s => { const i = s.indexOf(t.id); if (i >= 0) s.splice(i, 1); });
          Object.keys(state.done).forEach(k => { delete state.done[k][t.id]; if (!Object.keys(state.done[k]).length) delete state.done[k]; });
          save(); closeSheet(); render(); toast('Verwijderd');
        } else { del.dataset.sure = 1; del.textContent = 'Zeker weten?'; }
      };
      root.querySelector('#t-save').onclick = () => {
        t.title = root.querySelector('#t-name').value.trim();
        if (!t.title) { toast('Vul een taak in'); return; }
        t.note = root.querySelector('#t-note').value.trim();
        t.label = lab;
        if (once) {
          t.date = root.querySelector('#t-date').value; if (!t.date) { toast('Kies een datum'); return; }
          t.days = [];
        } else {
          t.days = [...root.querySelectorAll('#t-days button.on')].map(b => Number(b.dataset.d));
          if (!t.days.length) { toast('Kies minstens één dag'); return; }
          t.date = '';
        }
        const key = x => JSON.stringify([x.title, x.note, x.label || '', x.days || [], x.date || '']);
        if (!isNew && !src.date && onDate(src, ctxDate)) {
          if (key(t) === key(src)) { closeSheet(); return; }
          askSeries('Taak wijzigen', src, ctxDate, () => {
            detach(src, ctxDate, { title: t.title, note: t.note, label: t.label, date: once ? t.date : ctxDate });
            toast(`Alleen ${longDate(ctxDate)} gewijzigd`);
          }, () => {
            state.tasks[state.tasks.findIndex(x => x.id === t.id)] = t;
            toast('Hele reeks gewijzigd');
          });
          return;
        }
        if (isNew) state.tasks.push(t); else state.tasks[state.tasks.findIndex(x => x.id === t.id)] = t;
        save(); closeSheet(); render(); toast('Opgeslagen');
      };
    });
}

/* ============ Instellingen & backup ============ */
function renderSettings() {
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone || !!window.Capacitor;
  const weekly = state.tasks.filter(t => !t.date).length, onceN = state.tasks.length - weekly;
  const past = state.tasks.filter(t => t.date && t.date < today()).length;
  $('#v-settings').innerHTML = `
    <div class="card"><h3>Backup maken</h3><p>Je taken staan alleen op deze telefoon. Maak af en toe een backup, bijvoorbeeld naar iCloud Drive of je mail.</p>
      ${(() => { const b = backupLabel(); return `<div class="backupstatus ${b.warn ? 'warn' : 'ok'}">${b.warn ? '⚠︎' : '✓'} ${b.text}${b.warn && b.days >= 30 ? '<br><small>Dat is meer dan een maand geleden. Maak een nieuwe backup.</small>' : ''}</div>`; })()}
      <button class="btn primary" style="width:100%" id="s-export">Backup exporteren</button></div>
    <div class="card"><h3>Backup terugzetten</h3><p>Kies een eerder geëxporteerd backupbestand (.json). Dit vervangt de huidige gegevens.</p>
      <button class="btn ghost" style="width:100%" id="s-import">Backup kiezen…</button><input type="file" id="s-file" accept="application/json,.json" hidden></div>
    ${badgeOK ? `<div class="card"><h3>Getal op het app-icoon</h3><p>Een rood bolletje op het icoon met het aantal taken dat je vandaag nog moet doen. De eerste keer vraagt je iPhone of Taken meldingen mag sturen: kies <b>Sta toe</b>. Je krijgt geen berichten, alleen het getal.</p>
      <label class="toggle">Getal tonen <input type="checkbox" id="s-badge" ${state.settings.badge ? 'checked' : ''}></label></div>` : ''}
    <div class="card"><h3>Hartje bij afronden</h3><p>Als je een taak afvinkt, springt er een hartje naar voren als beloning.</p>
      <label class="toggle">Hartje tonen <input type="checkbox" id="s-heart" ${state.settings.heart ? 'checked' : ''}></label></div>
    ${past ? `<div class="card"><h3>Opruimen</h3><p>${past} ${past === 1 ? 'eenmalige taak ligt' : 'eenmalige taken liggen'} in het verleden.</p>
      <button class="btn ghost" style="width:100%" id="s-clean">Oude eenmalige taken verwijderen</button></div>` : ''}
    ${standalone ? '' : `<div class="card"><h3>Op je beginscherm zetten</h3><p>Open deze pagina in Safari, tik op het deel-icoon (vierkant met pijl) en kies <b>Zet op beginscherm</b>. Daarna werkt de app als een gewone app, ook offline.</p></div>`}
    <div class="card"><h3>Over deze app</h3><p class="num" style="margin:0">Taken <b style="color:var(--ink)">versie ${APP_VERSION}</b> · ${fmtDateY(APP_DATE)}<br>${window.Capacitor ? 'iPhone-app' : 'Web-app'}</p></div>
    <div class="card"><h3>Labels</h3><p>Geef taken een label, zoals Boodschappen. Bovenaan de Dag en de Week kun je dan op dat label filteren.</p>
      <div class="picklist">${state.labels.length ? state.labels.map((l, i) => { const n = state.tasks.filter(t => t.label === l).length;
        return `<div class="pick"><span>${esc(l)} <small>· ${n} ${n === 1 ? 'taak' : 'taken'}</small></span><button class="todaybtn" data-dellab="${i}">Verwijderen</button></div>`; }).join('') : '<div class="pick"><span><small>Nog geen labels</small></span></div>'}</div>
      <div class="newlab" style="margin-top:10px"><input id="s-newlab" placeholder="Nieuw label"><button class="btn primary" id="s-addlab">Toevoegen</button></div></div>
    <div class="card"><h3>Overzicht</h3><p class="num">${weekly} wekelijkse ${weekly === 1 ? 'taak' : 'taken'} · ${onceN} eenmalige ${onceN === 1 ? 'taak' : 'taken'}</p>
      <button class="btn danger" style="padding:0" id="s-reset">Alles wissen en opnieuw beginnen</button></div>`;
  const sb = $('#s-badge'); if (sb) sb.onchange = () => { state.settings.badge = sb.checked; save(); updateBadge(); toast(sb.checked ? 'Getal staat aan' : 'Getal staat uit'); };
  $('#s-heart').onchange = e => { state.settings.heart = e.target.checked; save(); if (e.target.checked) celebrate(); };
  $('#s-export').onclick = exportData;
  $('#s-addlab').onclick = () => { const n = $('#s-newlab').value.trim(); if (!n) return;
    if (state.labels.some(l => l.toLowerCase() === n.toLowerCase())) { toast('Dat label bestaat al'); return; }
    state.labels.push(n); save(); render(); toast('Label toegevoegd'); };
  $('#v-settings').querySelectorAll('[data-dellab]').forEach(b => b.onclick = () => {
    const l = state.labels[Number(b.dataset.dellab)];
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Zeker weten?'; return; }
    state.labels = state.labels.filter(x => x !== l); state.tasks.forEach(t => { if (t.label === l) t.label = ''; });
    if (labelFilter === l) labelFilter = ''; save(); render(); toast('Label verwijderd'); });
  $('#s-import').onclick = () => $('#s-file').click();
  $('#s-file').onchange = e => importData(e.target.files[0]);
  const cl = $('#s-clean');
  if (cl) cl.onclick = () => {
    const ids = new Set(state.tasks.filter(t => t.date && t.date < today()).map(t => t.id));
    state.tasks = state.tasks.filter(t => !ids.has(t.id));
    Object.values(state.seq).forEach(s => { for (let i = s.length - 1; i >= 0; i--) if (ids.has(s[i])) s.splice(i, 1); });
    save(); render(); toast('Opgeruimd');
  };
  const rs = $('#s-reset');
  rs.onclick = () => { if (rs.dataset.sure) { state = seed(); save(); render(); toast('Gewist'); } else { rs.dataset.sure = 1; rs.textContent = 'Tik nogmaals om alles te wissen'; } };
}
const LB_KEY = 'taken-last-backup';
const lastBackup = () => { try { return localStorage.getItem(LB_KEY); } catch { return null; } };
function markBackup() { try { localStorage.setItem(LB_KEY, new Date().toISOString()); } catch {} toast('Backup gemaakt'); if (tab === 'settings') render(); }
function backupLabel() {
  const lb = lastBackup();
  if (!lb) return { text: 'Nog geen backup gemaakt', warn: true };
  const d = new Date(lb), days = Math.floor((Date.now() - d) / 864e5);
  const when = d.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + ' om ' + d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  return { text: `Laatste backup: ${when}`, warn: days >= 30, days };
}
async function exportData() {
  const name = `taken-backup-${today()}.json`;
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Taken backup' }); markBackup(); return; }
  } catch (e) { if (e.name === 'AbortError') { toast('Backup geannuleerd'); return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  markBackup();
}
function importData(file) {
  if (!file) return;
  const fr = new FileReader();
  fr.onload = () => {
    try { const d = JSON.parse(fr.result); if (!Array.isArray(d.tasks)) throw 0;
      state = { version: 1, tasks: d.tasks, done: d.done || {}, seq: d.seq || {}, labels: Array.isArray(d.labels) ? d.labels : ['Boodschappen'], settings: { badge: true, ...(d.settings || {}) } }; save(); render(); toast('Backup teruggezet'); }
    catch { toast('Dit is geen geldig backupbestand'); }
  };
  fr.readAsText(file);
}

/* ============ Getal op het app-icoon ============
   Alleen in de iPhone-app (niet in de browser). Zet het aantal open taken van vandaag op het icoon
   en geeft de aantallen voor de komende 14 dagen door, zodat het getal om middernacht vanzelf klopt. */
const hasBadge = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform() && window.Capacitor.nativePromise);
let badgeOK = null; // null = nog onbekend, true = iPhone-code aanwezig, false = niet (bijv. de snelle versie)
const openCount = date => tasksOn(date).filter(t => !isDone(date, t.id)).length;
function updateBadge(now) {
  if (!hasBadge() || badgeOK === false) return;
  clearTimeout(updateBadge._t);
  const send = () => {
    const t = today();
    const upcoming = Array.from({ length: 14 }, (_, i) => { const date = addDays(t, i + 1); return { date, count: openCount(date) }; });
    try {
      window.Capacitor.nativePromise('TakenBadge', 'update', { enabled: !!state.settings.badge, today: openCount(t), upcoming })
        .then(() => { if (badgeOK !== true) { badgeOK = true; if (tab === 'settings') render(); } })
        .catch(() => { badgeOK = false; });
    } catch { badgeOK = false; }
  };
  if (now) send(); else updateBadge._t = setTimeout(send, 150);
}

/* ============ Render ============ */
const TITLES = { day: 'Taken', week: 'Weekoverzicht', settings: 'Instellingen' };
function badges() {
  const d = today(), left = tasksOn(d).filter(t => !isDone(d, t.id)).length;
  const b = $('#b-day'); b.hidden = !left; b.textContent = left;
}
// Gedaan + voortgang onderaan vastzetten, maar alleen als het vak daar niets afdekt
function pinBottom() {
  const bz = $('#bz'); if (!bz || !$('#v-day').classList.contains('active')) return;
  bz.classList.remove('pin');
  if (showDone) return;
  const tabsTop = document.querySelector('nav.tabs').getBoundingClientRect().top + window.scrollY;
  const r = bz.getBoundingClientRect(), bzTop = r.top + window.scrollY;
  if (bzTop + r.height <= tabsTop - 4) return;                    // past al: staat vanzelf onderaan
  const prev = bz.previousElementSibling, above = prev ? prev.getBoundingClientRect().bottom + window.scrollY : 0;
  if (tabsTop - above - 10 >= r.height) bz.classList.add('pin'); // genoeg vrije ruimte boven de tabbalk
}
window.addEventListener('resize', () => pinBottom());
function render() {
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'v-' + tab));
  $('#title').textContent = TITLES[tab];
  // op de Dag staat de datum al groot in beeld, dus daar geen tweede datum onder de titel
  $('#subtitle').textContent = tab === 'day' ? '' : new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#subtitle').hidden = tab === 'day';
  ({ day: renderDay, week: renderWeek, settings: renderSettings })[tab]();
  badges();
  updateBadge();
  pinBottom(); setTimeout(pinBottom, 350);
}
render();
try {
  const seen = localStorage.getItem('taken-seen-version');
  if (seen && seen !== APP_VERSION) setTimeout(() => toast(`Bijgewerkt naar versie ${APP_VERSION}`), 400);
  localStorage.setItem('taken-seen-version', APP_VERSION);
} catch {}
// Kom je de volgende dag terug in de app, dan spring je naar de nieuwe dag
let lastToday = today();
document.addEventListener('visibilitychange', () => { if (document.hidden) { updateBadge(true); return; } { const t = today(); if (t !== lastToday) { if (viewDate === lastToday) viewDate = t; lastToday = t; } render(); } });

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
