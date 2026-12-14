const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let S = null, DEF = null, SOURCES = [], EDITS = [], jobs = {};
let ED = null, SRC = {}, TW = [], sel = null, mode = "empty", panel = "props";
let msel = new Set(), clip = null;  // msel: «тип:id» всех выделенных; clip: буфер Ctrl+C
const keyOf = x => x.type + ":" + x.id;
function selectOnly(x) { sel = x; msel = new Set(x ? [keyOf(x)] : []); }
function selectToggle(x) { const k = keyOf(x); if (msel.has(k)) { msel.delete(k); if (sel && keyOf(sel) === k) sel = null; } else { msel.add(k); sel = x; } }
const isSelK = (type, id) => msel.has(type + ":" + id);
function selItems(type) { const ids = [...msel].filter(k => k.startsWith(type + ":")).map(k => k.slice(type.length + 1)); return ids; }
const P = { t: 0, playing: false, cur: null };
let pxps = 60, snapOn = true, hist = [], fut = [];
const api = async (u, body) => { const r = await fetch(u, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}); return r.json(); };
const toast = t => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 2400); };
const flashSaved = () => { const e = $("#saved"); if (!e) return; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 1200); };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = t => t == null ? "" : (Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0"));
const tc = t => { t = Math.max(0, t || 0); return Math.floor(t / 60) + ":" + (t % 60).toFixed(1).padStart(4, "0"); };
const fileUrl = rel => "/file/" + rel.split("/").map(encodeURIComponent).join("/");
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ================================================================== состояние
async function refresh(keep) {
	const st = await api("/api/state");
	const ed = await api("/api/edits");
	SOURCES = st.clips; EDITS = ed.edits; DEF = st.defaults;
	if (!keep || !S) {
		S = st.settings;
		for (const k in st.defaults) if (S[k] == null) S[k] = JSON.parse(JSON.stringify(st.defaults[k]));
		for (const k in st.defaults) if (typeof st.defaults[k] === "object") for (const kk in st.defaults[k]) if (S[k][kk] == null) S[k][kk] = st.defaults[k][kk];
		try { buildSettings(st); } catch (e) { console.error(e); }
	}
	for (const j of st.jobs) if (!jobs[j.id]) jobs[j.id] = j;
	renderSide(); renderJobs();
	if (mode === "empty" && !keep) renderMain();
}
let libTab = "media", lastSrcJSON = "";
const LIBT = [["media", "🎞 Медиа"], ["sound", "🔊 Звуки"], ["music", "🎵 Музыка"], ["image", "🖼 ГИФ"], ["video", "🎬 Мем-видео"], ["local", "📁 Мои"], ["text", "T Текст"], ["trans", "◆ Переходы"], ["fx", "🎨 Фильтры"]];
function renderSide() { renderHeader(); const js = JSON.stringify(SOURCES.map(s => [s.name, s.dur, s.thumb])); if (libTab === "media" && js !== lastSrcJSON) { lastSrcJSON = js; renderLibrary(); } }
function renderHeader() {
	const sel = $("#edSel");
	sel.innerHTML = `<option value="">${EDITS.length ? "— выбери монтаж —" : "— монтажей пока нет —"}</option>` + EDITS.map(e => `<option value="${e.id}" ${ED && ED.id === e.id ? "selected" : ""}>✂ ${esc(e.name)} · ${tc(e.dur)}${e.done ? " ✓" : ""}</option>`).join("");
	$("#edDel").style.display = ED ? "" : "none";
}
function renderLibrary() {
	$("#ltabs").innerHTML = LIBT.map(([k, n]) => `<div class="ltab ${k === libTab ? "on" : ""}" data-k="${k}">${n}</div>`).join("");
	$$("#ltabs .ltab").forEach(t => t.onclick = () => { libTab = t.dataset.k; lastResults = []; renderLibrary(); if (libTab === "local") doSearch(""); });
	const box = $("#libBody");
	if (libTab === "media") return viewMedia(box);
	if (["sound", "music", "image", "video", "local"].includes(libTab)) { insKind = libTab; return viewInsPanel(box); }
	if (libTab === "text") return viewTextPresets(box);
	if (libTab === "trans") return viewTransLib(box);
	if (libTab === "fx") return viewFxLib(box);
}
function viewMedia(box) {
	box.innerHTML = `<div class="row"><input id="link" type="text" placeholder="Ссылка на клип или запись стрима"><button class="btn main" id="addLink">＋</button></div>
		<div class="row" style="margin-top:6px"><button class="btn" style="flex:1" id="openStream">🎥 Клип из записи стрима</button><button class="btn" id="openOut" title="Папка «готово»">📂</button></div>
		<button class="btn" style="width:100%;margin-top:6px" id="pickFiles">📂 Открыть видео с компьютера</button>
		<button class="btn main" style="width:100%;margin-top:6px" id="openAC">⚡ Автонарезка: стрим → шортсы</button>
		<div class="hint" style="margin-top:6px">Или перетащи видео в окно. <b>＋</b> на карточке — добавить в монтаж (в конец).</div>
		<div class="mgrid">${SOURCES.map(c => {
			const th = c.thumb ? `background-image:url('${fileUrl(c.thumb)}');background-size:${c.cols * 100}% auto;background-position:0 0` : "";
			return `<div class="mcard" data-s="${esc(c.name)}"><div class="mt" style="${th}" title="Добавить в монтаж"><button class="add" data-add>＋</button>${c.dur ? `<span class="d">${tc(c.dur)}</span>` : ""}</div>
			<div data-notr class="mn">${esc(c.name.replace(/\.[^.]+$/, ""))}</div><div class="mb2"><button class="btn" data-new>Новый монтаж</button>${c.dur > 90 ? `<button class="btn" data-ac title="Автонарезка этого видео">⚡</button>` : ""}</div></div>`; }).join("") || `<div class="hint">Пока пусто.</div>`}</div>`;
	bindAdd();
	$("#openAC").onclick = () => openAutocut({});
	$$("#libBody [data-ac]").forEach(b => b.onclick = e => { e.stopPropagation(); openAutocut({ src: b.closest(".mcard").dataset.s }); });
	$("#openOut").onclick = () => api("/api/open", { folder: "exports" });
	$("#pickFiles").onclick = async () => {
		if (!window.pywebview) return toast("Перетащи файлы в окно");
		const paths = await pywebview.api.pick_videos(); if (!paths || !paths.length) return;
		toast("Добавляю…"); const r = await api("/api/import", { paths }); await refresh(true); toast(`Добавлено: ${(r.names || []).length}`);
	};
	$$("#libBody .mcard").forEach(el => {
		const name = el.dataset.s;
		const mk = async () => { const r = await api("/api/edit/new", { src: name }); if (r.state === "готово") { await refresh(true); openEdit(r.result); } else { startJob(r); toast("Готовлю клип…"); } };
		el.querySelector("[data-new]").onclick = mk;
		el.querySelector("[data-add]").onclick = e => { e.stopPropagation(); ED ? addSourceToEdit(name) : mk(); };
		el.querySelector(".mt").ondblclick = () => ED ? addSourceToEdit(name) : mk();
	});
}
const TPRESETS = [
	["Обычный", { color: "#FFFFFF", bg: "", size: 90, font: "mc", anim: "pop" }],
	["Жёлтый", { color: "#FFD43B", bg: "", size: 100, font: "mc", anim: "pop" }],
	["На плашке", { color: "#FFFFFF", bg: "#000000", size: 80, font: "mc", anim: "pop" }],
	["Фиолетовая плашка", { color: "#FFFFFF", bg: "#8A2BE2", size: 80, font: "mc", anim: "pop" }],
	["Заголовок жирный", { color: "#FFFFFF", bg: "", size: 120, font: "bold", anim: "pop" }],
	["Красный крик", { color: "#FF3B3B", bg: "", size: 130, font: "bold", anim: "pop" }],
	["Плавный", { color: "#FFFFFF", bg: "", size: 80, font: "mc", anim: "fade" }],
	["Подпись снизу", { color: "#FFFFFF", bg: "#000000", size: 60, font: "mc", anim: "fade", y: 1500 }],
	["Неон", { color: "#B46CFF", bg: "", size: 110, font: "bold", anim: "pop" }],
	["Субтитр-стиль", { color: "#FFD43B", bg: "", size: 92, font: "mc", anim: "pop", y: 1150 }],
];
function viewTextPresets(box) {
	box.innerHTML = `<div class="hint" style="margin-top:0">Клик — добавить текст в точку курсора. Потом меняешь его справа в «Свойствах» и двигаешь на телефоне.</div>
		<div class="pgrid">${TPRESETS.map(([n, p], i) => `<div class="pbtn" data-i="${i}"><b style="font-family:${p.font === "bold" ? "'Rubik Mono One'" : `'${S.субтитры.шрифт}'`};color:${p.color};${p.bg ? `background:${p.bg};padding:0 4px;border-radius:4px` : "text-shadow:2px 2px 0 #000"}">Аа</b>${n}</div>`).join("")}</div>`;
	$$("#libBody .pbtn").forEach(b => b.onclick = () => { if (!ED) return toast("Сначала открой монтаж"); addText(TPRESETS[+b.dataset.i][1]); });
}
function viewTransLib(box) {
	const ic = { "нет": "∅", "вспышка": "⚡", "затемнение": "◐", "зум": "🔍", "глитч": "▦", "свайп": "≋" };
	box.innerHTML = `<div class="hint" style="margin-top:0">Выбери стык ◇ на таймлайне (или кусок — переход будет после него) и нажми переход. Shift+клик — сразу ко всем стыкам.</div>
		<div class="pgrid">${TRANS.map(t => `<div class="pbtn" data-t="${t}"><b>${ic[t]}</b>${t}</div>`).join("")}</div>
		<div class="row" style="margin-top:8px"><button class="btn" id="trRnd">🎲 Случайные на все стыки</button></div>`;
	$$("#libBody .pbtn").forEach(b => b.onclick = e => applyTrans(b.dataset.t, e.shiftKey));
	$("#trRnd").onclick = () => { if (!ED) return; pushHist(); ED.clips.slice(0, -1).forEach(x => x.trans = { type: TRANS[1 + Math.floor(Math.random() * (TRANS.length - 1))] }); afterChange(); };
}
function applyTrans(ty, all) {
	if (!ED || ED.clips.length < 2) return toast("Нужно хотя бы два куска");
	pushHist();
	let targets = all ? ED.clips.slice(0, -1) : ED.clips.filter(c => isSelK("trans", c.id) || isSelK("clip", c.id)).filter(c => c !== ED.clips[ED.clips.length - 1]);
	if (!targets.length) { const a = clipAt(P.t); if (a && a.i < ED.clips.length - 1) targets = [a.c]; }
	if (!targets.length) { hist.pop(); return toast("Выбери стык ◇ или кусок"); }
	targets.forEach(c => c.trans = { type: ty }); afterChange(); toast(`Переход «${ty}»: ${targets.length} шт.`);
}
function viewFxLib(box) {
	box.innerHTML = `<div class="hint" style="margin-top:0">Применяется к выделенным кускам (если ничего не выделено — к куску под курсором). Shift+клик — ко всем.</div>
		<div class="lsec">Фильтр</div><div class="pgrid">${FILTERS.map(f => `<div class="pbtn" data-f="filter" data-v="${f}"><b style="filter:${CSSF[f] === "none" ? "" : CSSF[f]}">🟪</b>${f}</div>`).join("")}</div>
		<div class="lsec">Раскладка куска</div><div class="pgrid">${LAYOUTS.map(f => `<div class="pbtn" data-f="layout" data-v="${f}"><b>${{ "разделить": "⬒", "кружок": "◉", "игра": "▮", "аватар": "☺", "весь кадр": "▭" }[f]}</b>${LAYNAME[f]}</div>`).join("")}</div>
		<div class="lsec">Голос</div><div class="pgrid">${VOICES.map(f => `<div class="pbtn" data-f="voice" data-v="${f}"><b>🎙</b>${f}</div>`).join("")}</div>
		<div class="hint">Эффекты голоса слышно в собранном видео.</div>`;
	$$("#libBody .pbtn").forEach(b => b.onclick = e => {
		if (!ED) return toast("Сначала открой монтаж");
		const list = e.shiftKey ? ED.clips : selClips(); if (!list.length) return;
		pushHist(); list.forEach(c => c[b.dataset.f] = b.dataset.v); afterChange(); toast(`${LAYNAME[b.dataset.v] || b.dataset.v} → ${list.length} кусков`);
	});
}

// ================================================================== задачи
function startJob(j) { if (!j || !j.id) return; jobs[j.id] = j; renderJobs(); poll(j.id); }
async function poll(id) {
	const j = await api("/api/job?id=" + id);
	jobs[id] = j; renderJobs();
	if (j.state === "идёт" || j.state === "ждёт") return setTimeout(() => poll(id), 600);
	if (j.state === "готово") onJobDone(j);
	else if (j.state === "отменено") { toast(`Отменено: ${j.kind}`); const p = pendingIns[j.id]; if (p) { p.btn.disabled = false; p.btn.textContent = "＋ Добавить"; delete pendingIns[j.id]; } if (j.kind === "автонарезка" || j.kind === "новый монтаж") refresh(true); }
	else if (j.state === "ошибка") { toast("Ошибка: " + (j.error || "").slice(0, 140)); const p = pendingIns[j.id]; if (p) { p.btn.disabled = false; p.btn.textContent = "＋ Добавить"; delete pendingIns[j.id]; } }
}
function renderJobs() {
	const run = Object.values(jobs).filter(j => j.state === "идёт" || j.state === "ждёт");
	const jb = $("#jobsBtn"); if (jb) { $("#jobsN").textContent = run.length ? run.map(j => j.kind + " " + Math.round((j.progress || 0) * 100) + "%").join(", ") : "задачи"; jb.classList.toggle("main", run.length > 0); }
	const list = Object.values(jobs).sort((a, b) => b.t - a.t).slice(0, 8);
	const live = j => j.state === "идёт" || j.state === "ждёт";
	$("#jobs").innerHTML = (list.length ? `<div class="row" style="justify-content:space-between;margin-bottom:6px"><b style="font-size:12px">Задачи</b><span class="row" style="gap:4px">${run.length ? `<button class="btn sm" data-jstopall>⏹ Остановить все</button>` : ""}<button class="btn sm" data-jclear>Очистить</button></span></div>` : `<div class="hint" style="margin:0">Задач нет</div>`)
		+ list.map(j => `<div class="job ${j.state === "ошибка" ? "err" : ""} ${j.state === "отменено" ? "off" : ""}"><div class="row" style="gap:6px"><span style="flex:1"><b>${esc(j.kind)}</b> · ${esc(j.state)}${live(j) ? " " + Math.round((j.progress || 0) * 100) + "%" : ""}</span>${live(j) ? `<button class="btn sm jx" data-jcancel="${j.id}" title="Остановить задачу">✕</button>` : ""}</div>${j.state === "ошибка" ? `<div>${esc((j.error || "").slice(0, 160))}</div>` : ""}
		<div style="opacity:.8">${esc((j.log || []).slice(-1)[0] || "")}</div>
		${live(j) ? `<div class="bar"><i style="width:${Math.round((j.progress || 0) * 100)}%"></i></div>` : ""}</div>`).join("");
	$$("#jobs [data-jcancel]").forEach(b => b.onpointerdown = async e => { e.stopPropagation(); b.disabled = true; await api("/api/job/cancel", { id: b.dataset.jcancel }); });
	const sa = $("#jobs [data-jstopall]"); if (sa) sa.onpointerdown = async e => { e.stopPropagation(); for (const j of run) await api("/api/job/cancel", { id: j.id }); };
	const cl = $("#jobs [data-jclear]"); if (cl) cl.onpointerdown = async e => { e.stopPropagation(); await api("/api/jobs/clear", {}); for (const k in jobs) if (!live(jobs[k])) delete jobs[k]; renderJobs(); };
	const b = $("#recBtn"); if (b) { const r = Object.values(jobs).find(j => j.kind === "субтитры" && (j.state === "идёт" || j.state === "ждёт")); b.textContent = r ? `🧠 ${Math.round((r.progress || 0) * 100)}%` : "🧠 Субтитры"; }
	const e = $("#expBar"); if (e) { const r = Object.values(jobs).find(j => j.kind === "сборка" && (j.state === "идёт" || j.state === "ждёт")); e.style.display = r ? "" : "none"; if (r) e.querySelector("i").style.width = Math.round((r.progress || 0) * 100) + "%"; }
}
const pendingAdd = {};
async function onJobDone(j) {
	if (j.kind === "ссылка") { toast("Клип скачан"); await refresh(true); return; }
	if (j.kind === "новый монтаж") { const st = await api("/api/state"); S.раскладка = st.settings.раскладка; await refresh(true); openEdit(j.result); return; }
	if (j.kind === "подготовка") { await refresh(true); if (pendingAdd[j.clip]) { delete pendingAdd[j.clip]; addSourceToEdit(j.clip); } return; }
	if (j.kind === "кусок стрима") {
		toast("Клип вырезан из стрима — он в исходниках"); await refresh(true);
		if (j.result) { if (ED && mode === "stream" && $("#toEdit") && $("#toEdit").checked) { pendingAdd[j.result] = 1; startJob(await api("/api/source/prepare", { src: j.result })); } }
		return;
	}
	if (j.kind === "автонарезка") {
		const st = await api("/api/state"); S.раскладка = st.settings.раскладка; await refresh(true); const r = j.result || {}; AC_RES = r;
		toast(`Автонарезка готова: ${(r.edits || []).length} шортсов`);
		if (mode === "autocut") drawAcRes(); else if ((r.edits || []).length) openEdit(r.edits[0]);
		return;
	}
	if (j.kind === "камера") {
		const r = j.result || {}; if (r.settings) { S.раскладка = r.settings.раскладка; }
		toast(r.found ? "Камера найдена — рамка выставлена" : "Камеру не нашёл — выставь рамку руками"); if (mode === "layout") placeRects(); dirty = true; return;
	}
	if (j.kind === "моменты") { if (ST && ST.moJob === j.id) { ST.moments = j.result || []; if (ST.drawMo) ST.drawMo(); toast(`Найдено моментов: ${ST.moments.length}`); } return; }
	if (j.kind === "вставка") { const p = pendingIns[j.id]; delete pendingIns[j.id]; if (j.result && ED) { addInsert(j.result, p ? p.at : undefined); if (p) { p.btn.disabled = false; p.btn.textContent = "＋ Ещё раз"; } } return; }
	if (j.kind === "авто" && ED && j.clip === ED.id) { pushHist(); ED = j.result.edit; await reloadSources(); afterChange(false); toast(j.result.msg); return; }
	if (j.kind === "субтитры" && ED && j.clip === ED.id) { await reloadSources(); afterChange(false); toast("Субтитры готовы"); return; }
	if (j.kind === "сборка" && ED && j.clip === ED.id) { lastVideo = j.result.video; if (!ED.caption) capText = j.result.caption; panel = "export"; renderPanel(); refresh(true); toast("Видео готово!"); return; }
}
let lastVideo = null, capText = null;

// ================================================================== монтаж: открыть / сохранить / история
async function openEdit(id) {
	pause();
	const r = await api("/api/edit?id=" + id);
	if (r.error) return toast(r.error);
	ED = r.edit; ED.texts = ED.texts || []; ED.marks = ED.marks || []; SRC = r.sources; lastVideo = r.video; capText = null; selectOnly(null); hist = []; fut = []; P.t = 0; P.cur = null;
	mode = "edit"; renderSide(); renderMain(); if (libTab === "media") renderLibrary();
}
async function reloadSources() {
	const names = [...new Set(ED.clips.map(c => c.src))];
	for (const n of names) SRC[n] = await api("/api/source?src=" + encodeURIComponent(n));
}
async function addSourceToEdit(name) {
	if (!ED) return;
	let s = SRC[name] || await api("/api/source?src=" + encodeURIComponent(name));
	if (!s.ready) { pendingAdd[name] = 1; startJob(await api("/api/source/prepare", { src: name })); toast("Готовлю исходник…"); return; }
	SRC[name] = s; pushHist();
	ED.clips.push({ id: uid(), src: name, in: 0, out: +s.info.dur.toFixed(3), speed: 1, layout: S.раскладка.по_умолчанию || "разделить" });
	afterChange(); toast("Добавлено в конец монтажа");
}
const saveEdit = debounce(async () => { await api("/api/edit/save", { edit: ED }); flashSaved(); }, 400);
function pushHist() { hist.push(JSON.stringify(ED)); if (hist.length > 100) hist.shift(); fut = []; }
function undo() { if (!hist.length) return; fut.push(JSON.stringify(ED)); ED = JSON.parse(hist.pop()); afterChange(); toast("Отменено"); }
function redo() { if (!fut.length) return; hist.push(JSON.stringify(ED)); ED = JSON.parse(fut.pop()); afterChange(); toast("Возвращено"); }
function afterChange(save = true) {
	if (sel && !findSel()) sel = null;
	const ok = new Set([...ED.clips.map(c => "clip:" + c.id), ...ED.clips.map(c => "trans:" + c.id), ...(ED.inserts || []).map(x => "ins:" + x.id), ...(ED.zooms || []).map(x => "zoom:" + x.id), ...(ED.texts || []).map(x => "text:" + x.id)]);
	msel = new Set([...msel].filter(k => ok.has(k) || k.startsWith("sub:")));
	computeTW(); P.t = clamp(P.t, 0, dur()); if (!P.playing) seek(P.t); dirty = true;
	renderTimeline(); renderPanel(); if (save) saveEdit();
}

// ================================================================== время таймлайна
const clen = c => c.kind === "freeze" ? (c.hold || 1) : Math.max(0, (c.out - c.in) / (c.speed || 1));
const dur = () => ED ? ED.clips.reduce((a, c) => a + clen(c), 0) : 0;
function starts() { let t = 0; return ED.clips.map(c => { const s = t; t += clen(c); return s; }); }
function clipAt(t) {
	const st = starts();
	for (let i = 0; i < ED.clips.length; i++) if (t < st[i] + clen(ED.clips[i]) - 1e-4) return { i, c: ED.clips[i], T: st[i] };
	const i = ED.clips.length - 1; return i >= 0 ? { i, c: ED.clips[i], T: st[i] } : null;
}
function computeTW() {
	TW = [];
	if (!ED) return;
	const st = starts();
	ED.clips.forEach((c, i) => {
		const s = SRC[c.src]; if (!s || !s.words || c.kind === "freeze") return;
		for (const w of s.words) {
			const mid = (w.s + w.e) / 2;
			if (mid >= c.in && mid < c.out) TW.push({ ...w, s: st[i] + (Math.max(w.s, c.in) - c.in) / c.speed, e: st[i] + (Math.min(w.e, c.out) - c.in) / c.speed, src: c.src, so: w.s });
		}
	});
}
function chunksTW() {
	const T = S.субтитры, ws = [];
	for (const w of TW) {
		let x = (w.w || "").trim(); if (T.убрать_знаки) x = x.replace(/[.,;:«»"]+/g, ""); if (T.капсом) x = x.toUpperCase();
		if (x) ws.push({ t: x, raw: w.w, s: w.s, e: w.e, br: w.br, src: w.src, so: w.so, l: w.l || 0 });
	}
	const cs = []; let c = [];
	for (const w of ws) {
		const n = c.reduce((a, x) => a + x.t.length + 1, 0) + w.t.length;
		if (c.length && (c.length >= T.слов_в_строке || n > T.букв_в_строке || w.s - c[c.length - 1].e > 0.45 || w.br)) { cs.push(c); c = []; }
		c.push(w); if (/[.!?…]$/.test(w.raw)) { cs.push(c); c = []; }
	}
	if (c.length) cs.push(c);
	return cs.map((ch, i) => ({ words: ch, s: ch[0].s, e: Math.min(ch[ch.length - 1].e + 0.5, cs[i + 1] ? cs[i + 1][0].s : 1e9), key: ch[0].src + "@" + ch[0].so }));
}

// ================================================================== плеер
const VID = {};
function vidFor(src) {
	if (VID[src]) return VID[src];
	const v = document.createElement("video"); v.src = fileUrl(SRC[src].file); v.preload = "auto"; v.playsInline = true;
	v.addEventListener("seeked", () => dirty = true); v.addEventListener("loadeddata", () => dirty = true);
	$("#vids").appendChild(v); return VID[src] = v;
}
function activeVid() { const a = ED && clipAt(P.t); return a ? vidFor(a.c.src) : null; }
const clocked = c => c.kind === "freeze" || c.reverse;
function srcTime(c, within) { return c.kind === "freeze" ? c.in : c.reverse ? c.out - within * c.speed : c.in + within * c.speed; }
function seek(t) {
	if (!ED || !ED.clips.length) return;
	P.t = clamp(t, 0, dur());
	const a = clipAt(P.t); P.cur = a.c.id;
	const v = vidFor(a.c.src);
	for (const k in VID) if (VID[k] !== v) VID[k].pause();
	const want = srcTime(a.c, P.t - a.T);
	if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
	v.volume = a.c.mute ? 0 : Math.min(1, a.c.vol ?? 1);
	if (P.playing && !clocked(a.c)) { v.playbackRate = a.c.speed; v.play().catch(() => {}); } else if (clocked(a.c)) v.pause();
	lastT = P.t; dirty = true;
}
function play() { if (!ED || !ED.clips.length) return; if (P.t >= dur() - 0.05) P.t = 0; P.playing = true; seek(P.t); setPlayBtn(); }
function pause() { P.playing = false; for (const k in VID) VID[k].pause(); for (const k in MEDIA) if (MEDIA[k].pause) MEDIA[k].pause(); setPlayBtn(); }
function toggle() { P.playing ? pause() : play(); }
function setPlayBtn() { const b = $("#pbtn"); if (b) b.textContent = P.playing ? "❚❚" : "▶"; }
let lastNow = performance.now(), dirty = true;
function tick() {
	const now = performance.now(), dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
	if (mode === "edit" && ED && ED.clips.length) {
		if (P.playing) {
			const st = starts(); let i = ED.clips.findIndex(c => c.id === P.cur); if (i < 0) i = 0;
			const c = ED.clips[i], v = vidFor(c.src);
			let t, ended;
			if (clocked(c)) { t = P.t + dt; ended = t >= st[i] + clen(c) - 0.01; const w = srcTime(c, Math.min(clen(c), t - st[i])); if (Math.abs(v.currentTime - w) > 0.03) v.currentTime = w; }
			else { t = st[i] + (v.currentTime - c.in) / c.speed; ended = v.currentTime >= c.out - 0.035 || v.ended; }
			if (ended) {
				const n = ED.clips[i + 1];
				if (!n) { t = dur(); pause(); }
				else {
					if (VID[n.src] !== v) v.pause(); P.cur = n.id; const nv = vidFor(n.src);
					nv.currentTime = srcTime(n, 0); nv.volume = n.mute ? 0 : Math.min(1, n.vol ?? 1);
					if (!clocked(n)) { nv.playbackRate = n.speed; nv.play().catch(() => {}); } else nv.pause();
					t = st[i + 1];
				}
			}
			P.t = clamp(t, 0, dur());
		}
		const cv = $("#ph");
		if (cv && (P.playing || dirty)) { dirty = false; const a = clipAt(P.t); drawPhone(cv, activeVid(), P.t, a && a.c); }
		playInsertSounds(P.t, P.playing);
		const ph = $("#playhead"); if (ph) { ph.style.left = (P.t * pxps) + "px"; if (P.playing) followPlayhead(); }
		const tm = $("#tcode"); if (tm) tm.textContent = tc(P.t) + " / " + tc(dur());
		highlightSub();
	}
	requestAnimationFrame(tick);
}
function followPlayhead() { const sc = $("#tlscroll"); if (!sc) return; const x = P.t * pxps + 70; if (x > sc.scrollLeft + sc.clientWidth - 60) sc.scrollLeft = x - 120; else if (x < sc.scrollLeft + 70) sc.scrollLeft = Math.max(0, x - 120); }

// ================================================================== макет телефона
function boundaries() { const out = []; let t = 0; ED.clips.forEach((c, i) => { t += clen(c); if (i < ED.clips.length - 1 && c.trans && c.trans.type && c.trans.type !== "нет") out.push([t, c.trans.type]); }); return out; }
function zoomAt(t) {
	let z = 0;
	for (const [B, ty] of boundaries()) if (ty === "зум") z += 0.35 * Math.max(0, 1 - Math.abs(t - B) / 0.25);
	for (const q of ED.zooms || []) { const a = clamp((t - q.start) / 0.12, 0, 1), b = clamp((q.start + q.dur - t) / 0.3, 0, 1); z += (q.amount ?? S.зумы.сила) * Math.min(a, b); }
	return 1 + z + S.зумы.плавный_наезд * (t / Math.max(0.1, dur()));
}
function shakeAt(t) {
	for (const q of ED.zooms || []) if (q.shake && t >= q.start && t < q.start + 0.35) { const k = (q.start + 0.35 - t) / 0.35 * S.зумы.сила_тряски; return [k * Math.sin(t * 47), k * Math.sin(t * 39)]; }
	return [0, 0];
}
let CH = [];
function subAt(t) {
	for (const ch of CH) if (t >= ch.s && t < ch.e) { let hl = 0; ch.words.forEach((w, j) => { if (t >= w.s) hl = j; }); return { words: ch.words.map(w => w.t), ws: ch.words, hl, age: t - ch.s, t }; }
	if (!TW.length && mode === "layout") return { words: ["ПРИМЕР", "СУБТИТРОВ"], hl: 1 };
	return null;
}
const CSSF = { "нет": "none", "ярче": "brightness(1.05) contrast(1.15) saturate(1.35)", "драма": "contrast(1.35) saturate(.75) brightness(.92)", "ч/б": "grayscale(1) contrast(1.2)", "тёплый": "sepia(.25) saturate(1.2)", "холодный": "hue-rotate(15deg) saturate(1.05) brightness(1.02)", "VHS": "saturate(1.4) contrast(1.1)" };
const OFF = document.createElement("canvas"), OFFX = OFF.getContext("2d");
function cheapBlur(ctx, src, sx, sy, sw, sh, dx, dy, dw, dh, dark) {
	// рисуем в крошечный холст и растягиваем — размытие почти бесплатно
	OFF.width = Math.max(4, Math.round(dw / 24)); OFF.height = Math.max(4, Math.round(dh / 24));
	OFFX.imageSmoothingEnabled = true; OFFX.drawImage(src, sx, sy, sw, sh, 0, 0, OFF.width, OFF.height);
	ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "low"; ctx.drawImage(OFF, dx, dy, dw, dh);
	if (dark) { ctx.fillStyle = `rgba(0,0,0,${dark})`; ctx.fillRect(dx, dy, dw, dh); }
}
function drawPhone(cv, vid, t, clip) {
	const ctx = cv.getContext("2d"), W = 1080, H = 1920, L = S.раскладка, TOP = +L.высота_игры, BOT = H - TOP;
	const kk = cv.width / 1080; ctx.setTransform(kk, 0, 0, kk, 0, 0);
	ctx.fillStyle = "#111"; ctx.fillRect(0, 0, W, H);
	if (!vid || !vid.videoWidth) return;
	const vw = vid.videoWidth, vh = vid.videoHeight, g = L.игра, a = L.аватар;
	const lay = (clip && clip.layout) || "разделить", flt = CSSF[(clip && clip.filter) || "нет"] || "none";
	const z = ED ? zoomAt(t) : 1, [sx, sy] = ED ? shakeAt(t) : [0, 0];
	const blurBg = (y0, hh) => { const s2 = Math.max(W / vw, hh / vh), sw = W / s2, sh = hh / s2; cheapBlur(ctx, vid, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, y0, W, hh, +L.затемнение_фона); };
	const cover = (r, dx, dy, dw, dh) => { const rw = r.w * vw, rh = r.h * vh; let cw = rw, ch = rw * dh / dw; if (ch > rh) { ch = rh; cw = rh * dw / dh; } cw /= z; ch /= z;
		ctx.save(); ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip(); ctx.filter = flt; ctx.drawImage(vid, r.x * vw + (rw - cw) / 2, r.y * vh + (rh - ch) / 2, cw, ch, dx - sx, dy - sy, dw, dh); ctx.restore(); };
	if (lay === "игра") cover(g, 0, 0, W, H);
	else if (lay === "аватар") { blurBg(0, H); const aw = a.w * vw, ah = a.h * vh, h2 = 1500, w2 = aw / ah * h2; ctx.save(); ctx.filter = flt; ctx.drawImage(vid, a.x * vw, a.y * vh, aw, ah, (W - w2) / 2, H - h2, w2, h2); ctx.restore(); }
	else if (lay === "кружок") {
		cover(g, 0, 0, W, H);
		const D = +L.кружок_размер, [cx, cy] = circleXY(L, D), aw = a.w * vw, ah = a.h * vh, m = Math.min(aw, ah);
		ctx.save(); ctx.beginPath(); ctx.arc(cx + D / 2, cy + D / 2, D / 2, 0, 7); ctx.fillStyle = L.цвет_полоски; ctx.fill();
		ctx.beginPath(); ctx.arc(cx + D / 2, cy + D / 2, D / 2 - (+L.кружок_обводка || 0), 0, 7); ctx.clip(); ctx.filter = flt;
		ctx.drawImage(vid, a.x * vw + (aw - m) / 2, a.y * vh + (ah - m) / 2, m, m, cx, cy, D, D); ctx.restore();
	}
	else if (lay === "весь кадр") { blurBg(0, H); cover({ x: 0, y: 0, w: 1, h: 1 }, 0, (H - W * vh / vw) / 2, W, W * vh / vw); }
	else {
		blurBg(TOP, BOT);
		const aw = a.w * vw, ah = a.h * vh, AVH = Math.min(BOT, +L.высота_аватара), AVW = aw / ah * AVH;
		ctx.save(); ctx.filter = flt; ctx.drawImage(vid, a.x * vw, a.y * vh, aw, ah, (W - AVW) / 2, H - AVH, AVW, AVH); ctx.restore();
		cover(g, 0, 0, W, TOP);
		if (L.полоска) { ctx.fillStyle = L.цвет_полоски; ctx.globalAlpha = .9; ctx.fillRect(0, TOP - 3, W, 6); ctx.globalAlpha = 1; }
	}
	if (ED) {
		for (const [B, ty] of boundaries()) {
			const d = Math.abs(t - B);
			if (ty === "вспышка" && d < 0.15) { ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - d / 0.15)})`; ctx.fillRect(0, 0, W, H); }
			if (ty === "затемнение" && d < 0.2) { ctx.fillStyle = `rgba(0,0,0,${0.9 * (1 - d / 0.2)})`; ctx.fillRect(0, 0, W, H); }
			if (ty === "глитч" && d < 0.12) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = .5; ctx.drawImage(cv, 0, 0, cv.width, cv.height, 16, 0, W, H); ctx.drawImage(cv, 0, 0, cv.width, cv.height, -16, 6, W, H); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
			if (ty === "свайп" && d < 0.1) { cheapBlur(ctx, cv, 0, 0, cv.width, cv.height, 0, 0, W, H, 0); }
		}
		drawInserts(ctx, t, W, H, TOP);
		drawTexts(ctx, t);
		drawBrand(ctx, t, TOP);
	}
	const T = S.субтитры, sub = T.включить ? subAt(t) : null;
	if (sub) {
		const style = T.стиль || "классика", one = style === "по слову" && sub.ws;
		const parts = one ? [sub.words[sub.hl]] : sub.words;
		const age = one ? (sub.t - sub.ws[sub.hl].s) : sub.age;
		const px = T.размер * 0.8 * (one ? 1.45 : 1), y = TOP + (+T.сдвиг_от_шва);
		let k = 1;
		if (T.анимация && age != null && age < 0.16) k = one ? (age < 0.08 ? 0.6 + 0.52 * age / 0.08 : 1.12 - 0.12 * Math.min(1, (age - 0.08) / 0.06)) : (age < 0.09 ? 0.7 + 0.38 * age / 0.09 : 1.08 - 0.08 * (age - 0.09) / 0.07);
		ctx.save(); ctx.translate(W / 2, y); ctx.scale(k, k);
		ctx.font = `${px}px '${T.шрифт || "Montserrat ExtraBold"}'`; ctx.textBaseline = "middle";
		const sp = ctx.measureText(" ").width, widths = parts.map(p => ctx.measureText(p).width);
		let x = -(widths.reduce((a, b) => a + b, 0) + sp * (parts.length - 1)) / 2;
		const sh = Math.max(4, Math.floor(T.размер / 9));
		parts.forEach((p, i) => {
			ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(p, x + sh, sh);
			if (T.обводка > 0) { ctx.lineWidth = T.обводка * 2; ctx.strokeStyle = "#000"; ctx.strokeText(p, x, 0); }
			if (one) { const w = sub.ws[sub.hl]; ctx.fillStyle = (w.l > S.зумы.чувствительность || /!$/.test(w.raw) || w.t.length >= 7) ? T.цвет_слова : T.цвет; ctx.fillText(p, x, 0); }
			else if (style === "караоке" && sub.ws) {
				const w = sub.ws[i], nx = sub.ws[i + 1], end = nx ? nx.s : Math.max(w.e, w.s + 0.1);
				const pr = i < sub.hl ? 1 : i > sub.hl ? 0 : Math.max(0, Math.min(1, (sub.t - w.s) / Math.max(0.05, end - w.s)));
				ctx.fillStyle = T.цвет; ctx.fillText(p, x, 0);
				if (pr > 0) { ctx.save(); ctx.beginPath(); ctx.rect(x - 2, -px, widths[i] * pr + 2, px * 2); ctx.clip(); ctx.fillStyle = T.цвет_слова; ctx.fillText(p, x, 0); ctx.restore(); }
			}
			else { ctx.fillStyle = i === sub.hl ? T.цвет_слова : T.цвет; ctx.fillText(p, x, 0); }
			x += widths[i] + sp;
		});
		ctx.restore();
	}
}
function circleXY(L, D) {
	const w = L.кружок_где || "слева сверху", m = 50;
	const x = w.startsWith("слева") ? m : w.startsWith("справа") ? 1080 - D - m : (1080 - D) / 2;
	return [x, w.includes("сверху") ? 170 : 1920 - D - 420];
}
let textBoxes = [];
function drawTexts(ctx, t) {
	textBoxes = [];
	for (const x of ED.texts || []) {
		if (t < x.start || t >= x.start + x.dur) continue;
		const age = t - x.start, size = x.size || 80;
		let k = 1, al = 1;
		if (x.anim === "pop" && age < 0.2) k = age < 0.12 ? 0.6 + 0.48 * age / 0.12 : 1.08 - 0.08 * (age - 0.12) / 0.08;
		if (x.anim === "fade") al = Math.min(1, age / 0.2, (x.start + x.dur - t) / 0.2);
		ctx.save(); ctx.globalAlpha = Math.max(0, al); ctx.translate(x.x, x.y); ctx.scale(k, k);
		const fam = x.family || (x.font === "bold" ? "Rubik Mono One" : S.субтитры.шрифт || "Montserrat ExtraBold"); if (x.family) ensureFont(x.family);
		ctx.font = `${size * 0.8}px '${fam}', sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
		const lines = String(x.text || "").split("\n"), lh = size * 0.95, w = Math.max(...lines.map(l => ctx.measureText(l).width));
		const h = lines.length * lh, y0 = -h / 2 + lh / 2;
		if (x.bg) { ctx.fillStyle = x.bg + "D0"; const p = size * 0.2; ctx.fillRect(-w / 2 - p, -h / 2 - p, w + 2 * p, h + 2 * p); }
		lines.forEach((l, i) => {
			if (!x.bg) { ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(l, size / 10, y0 + i * lh + size / 10); ctx.lineWidth = Math.max(3, size / 14) * 2; ctx.strokeStyle = "#000"; ctx.strokeText(l, 0, y0 + i * lh); }
			ctx.fillStyle = x.color || "#fff"; ctx.fillText(l, 0, y0 + i * lh);
		});
		ctx.restore();
		textBoxes.push({ x, bx: x.x - w / 2, by: x.y - h / 2, bw: w, bh: h });
		if (isSelK("text", x.id)) { ctx.strokeStyle = "#b46cff"; ctx.lineWidth = 5; ctx.setLineDash([16, 10]); ctx.strokeRect(x.x - w / 2 - 12, x.y - h / 2 - 12, w + 24, h + 24); ctx.setLineDash([]); }
	}
}
const BRAND = new Image(); let brandSrc = "";
function drawBrand(ctx, t, TOP) {
	const W = S.оформление || {};
	if (W.прогресс) { const hh = +W.высота_прогресса || 10, y = W.прогресс_где === "сверху" ? 0 : 1920 - hh; ctx.fillStyle = W.цвет_прогресса || "#8A2BE2"; ctx.fillRect(0, y, 1080 * t / Math.max(0.1, dur()), hh); }
	if (W.значок && brandSrc !== W.значок) { brandSrc = W.значок; BRAND.onload = () => dirty = true; BRAND.src = fileUrl(W.значок.replace(/\\/g, "/")); }
	if (W.водяной_знак) {
		const sz = +W.размер_значка || 64, where = W.где || "слева сверху";
		const y = { "слева сверху": 70, "справа сверху": 70, "над швом": TOP - 50, "слева снизу": 1700 }[where] ?? 70, x = where === "справа сверху" ? 1080 - 60 - sz - 260 : 50;
		ctx.save(); ctx.globalAlpha = +W.прозрачность || .85;
		if (W.значок && BRAND.complete && BRAND.naturalWidth) ctx.drawImage(BRAND, x, y - sz / 2, sz, sz);
		ctx.font = `${(+W.размер_ника || 44) * 0.8}px '${S.субтитры.шрифт || "Montserrat ExtraBold"}'`; ctx.textBaseline = "middle"; ctx.fillStyle = "rgba(0,0,0,.6)";
		const tx = x + (W.значок ? sz + 14 : 0); ctx.fillText(W.ник || "", tx + 4, y + 4); ctx.fillStyle = "#fff"; ctx.fillText(W.ник || "", tx, y);
		ctx.restore();
	}
}
const MEDIA = {};
function mediaFor(ins) {
	if (MEDIA[ins.file]) return MEDIA[ins.file];
	let el;
	if (ins.kind === "image") { el = new Image(); el.src = fileUrl(ins.file); }
	else if (ins.kind === "video") { el = document.createElement("video"); el.src = fileUrl(ins.file); el.preload = "auto"; el.playsInline = true; }
	else { el = new Audio(fileUrl(ins.file)); el.preload = "auto"; }
	return MEDIA[ins.file] = el;
}
let insBoxes = [];
function drawInserts(ctx, t, W, H, TOP) {
	insBoxes = [];
	for (const ins of ED.inserts || []) {
		if (ins.kind !== "image" && ins.kind !== "video") continue;
		const on = t >= ins.start && t < ins.start + ins.dur, el = mediaFor(ins);
		if (ins.kind === "video") {
			if (on) {
				const want = t - ins.start; if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
				el.muted = ins.sound === false || !P.playing; el.volume = Math.min(1, ins.vol ?? 1);
				if (P.playing && el.paused) el.play().catch(() => {}); if (!P.playing && !el.paused) el.pause();
			} else if (!el.paused) el.pause();
		}
		if (!on) continue;
		const iw = el.videoWidth || el.naturalWidth, ih = el.videoHeight || el.naturalHeight; if (!iw) continue;
		if (ins.mode === "full") {
			const s2 = Math.max(W / iw, H / ih), sw = W / s2, sh = H / s2; cheapBlur(ctx, el, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H, 0.25);
			const h = W * ih / iw; ctx.drawImage(el, 0, (H - h) / 2, W, h);
		} else {
			const w = ins.w, h = w * ih / iw, x = ins.x - w / 2, y = ins.y - h / 2;
			ctx.drawImage(el, x, y, w, h); insBoxes.push({ ins, x, y, w, h });
			if (isSelK("ins", ins.id)) { ctx.strokeStyle = "#b46cff"; ctx.lineWidth = 6; ctx.setLineDash([18, 10]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]); }
		}
	}
}
let lastT = 0;
function playInsertSounds(t, playing) {
	for (const ins of ED.inserts || []) {
		if (ins.kind === "sound" && playing && lastT <= ins.start && t > ins.start && t - ins.start < 0.3) { const a = mediaFor(ins); a.currentTime = 0; a.volume = Math.min(1, ins.vol ?? 1); a.play().catch(() => {}); }
		if (ins.kind === "music") {
			const a = mediaFor(ins); a.volume = Math.min(1, ins.vol ?? .12); a.loop = true;
			if (playing && a.paused) { a.currentTime = (t % (a.duration || 1e9)) || 0; a.play().catch(() => {}); }
			if (!playing && !a.paused) a.pause();
		}
	}
	lastT = t;
}

// ================================================================== главный экран
function renderMain() {
	const md = $("#modal");
	if (mode === "stream" || mode === "layout" || mode === "autocut") { md.classList.add("on"); return mode === "stream" ? viewStream($("#modalBody")) : mode === "autocut" ? viewAutocut($("#modalBody")) : viewLayout($("#modalBody")); }
	md.classList.remove("on"); $("#modalBody").innerHTML = "";
	renderHeader();
	const has = mode === "edit" && ED;
	$("#pempty").classList.toggle("on", !has || !ED.clips.length);
	$("#pempty").innerHTML = has ? "Добавь клип из «Медиа» слева кнопкой ＋" : `<div><span class="mc" style="font-size:18px;color:#fff">CUTFOX</span><br><br>1. Слева в «Медиа» вставь ссылку на клип или запись стрима (или перетащи .mp4).<br>2. На карточке нажми «Новый монтаж».<br>3. Режь на таймлайне, «🧠 Субтитры», вставки, «🎬 Экспорт».</div>`;
	if (!has) { $("#tlwrap").innerHTML = `<div class="hintbig">Выбери монтаж вверху или создай новый из клипа слева.</div>`; $("#panel").innerHTML = ""; dirty = true; return; }
	$("#tlwrap").innerHTML = `<div class="tbar">
		<button class="btn" id="bSplit" title="Разрезать в точке курсора (S)">✂ Разрезать</button>
		<button class="btn" id="bFrz" title="Стоп-кадр (F)">❄ Стоп-кадр</button>
		<button class="btn" id="bDel" title="Удалить выбранное (Delete)">🗑</button>
		<button class="btn" id="bUndo" title="Отменить (Ctrl+Z)">⟲</button><button class="btn" id="bRedo" title="Вернуть (Ctrl+Y)">⟳</button>
		<select id="bSpeed" title="Скорость выбранных кусков"><option value="">скорость</option>${[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map(v => `<option value="${v}">${v}×</option>`).join("")}</select>
		<span class="sep"></span>
		<button class="btn" id="bSil" title="Разрезать по тишине и удалить паузы">🔇 Тишина авто</button>
		<button class="btn" id="bZoomA" title="Зумы на громкие места">🔍 Зумы авто</button>
		<button class="btn" id="bZoom" title="Зум в точке курсора">＋ Зум</button>
		<button class="btn main" id="recBtn" title="Распознать речь только в оставленных кусках">🧠 Субтитры</button>
		<div class="sp"></div>
		<label class="sw" style="margin:0;gap:6px" title="Края и вставки прилипают к словам, кускам и курсору"><span>🧲</span><input type="checkbox" id="snap" ${snapOn ? "checked" : ""}></label>
		<button class="btn" id="zOut" title="Ctrl+колёсико">−</button><button class="btn" id="zIn">＋</button>
	</div><div id="tlscroll"><div id="tl"></div></div>`;
	$("#bSplit").onclick = split; $("#bDel").onclick = delSel; $("#bFrz").onclick = freezeHere; $("#bUndo").onclick = undo; $("#bRedo").onclick = redo;
	$("#bSpeed").onchange = () => { const v = +$("#bSpeed").value; $("#bSpeed").value = ""; if (!v) return; setSpeed(v); };
	$("#bSil").onclick = async () => { pause(); startJob(await api("/api/edit/auto", { id: ED.id, what: "silence" })); };
	$("#bZoomA").onclick = async () => { pause(); startJob(await api("/api/edit/auto", { id: ED.id, what: "zooms" })); };
	$("#bZoom").onclick = () => { pushHist(); const z = { id: uid(), start: Math.floor(P.t * 100) / 100, dur: 0.9, amount: S.зумы.сила, shake: false, manual: true }; ED.zooms = (ED.zooms || []).concat(z).sort((a, b) => a.start - b.start); selectOnly({ type: "zoom", id: z.id }); afterChange(); };
	$("#recBtn").onclick = async () => { await api("/api/edit/save", { edit: ED }); startJob(await api("/api/edit/recognize", { id: ED.id })); toast("Распознаю речь в оставленных кусках…"); };
	$("#snap").onchange = e => snapOn = e.target.checked;
	$("#zOut").onclick = () => setZoom(pxps / 1.4); $("#zIn").onclick = () => setZoom(pxps * 1.4);
	$("#tlscroll").addEventListener("scroll", drawClipCanvasesSoon);
	computeTW(); renderTimeline(); renderPanel(); seek(P.t); renderJobs(); dirty = true;
}
function bindShell() {
	$("#pbtn").onclick = toggle;
	$("#safeT").onchange = e => $("#safe").classList.toggle("on", e.target.checked);
	$$("#props .ptabs .tab").forEach(t => t.onclick = () => { panel = t.dataset.p; renderPanelTabs(); renderPanel(); });
	$("#expBtn").onclick = () => { if (!ED) return toast("Сначала открой монтаж"); panel = "export"; renderPanelTabs(); renderPanel(); };
	$("#setBtn").onclick = () => $("#drawer").classList.toggle("on");
	$("#drClose").onclick = () => $("#drawer").classList.remove("on");
	$("#layBtn").onclick = () => { pause(); mode = "layout"; renderMain(); };
	$("#jobsBtn").onclick = () => $("#jobsPop").classList.toggle("on");
	$("#edSel").onchange = () => { const v = $("#edSel").value; if (v) openEdit(v); };
	$("#edDel").onclick = async () => { if (!ED || !confirm(`Удалить монтаж «${ED.name}»? Клипы останутся.`)) return; await api("/api/edit/delete", { id: ED.id }); pause(); ED = null; mode = "empty"; await refresh(true); renderMain(); };
	document.addEventListener("pointerdown", e => { if (!e.target.closest("#jobsPop,#jobsBtn")) $("#jobsPop").classList.remove("on"); });
	bindPhone();
	renderLibrary();
}
function setZoom(v, anchorT) {
	const sc = $("#tlscroll"); const at = anchorT ?? (sc.scrollLeft + sc.clientWidth / 2 - 70) / pxps;
	const scr = at * pxps - sc.scrollLeft;
	pxps = clamp(v, 8, 600); renderTimeline();
	sc.scrollLeft = at * pxps - scr;
}

// ================================================================== таймлайн
const thumbImg = {};
function thumbFor(src) {
	const s = SRC[src]; if (!s || !s.thumbs) return null;
	if (!thumbImg[src]) { const im = new Image(); im.onload = () => drawClipCanvases(); im.src = fileUrl(s.thumbs.file); thumbImg[src] = im; }
	return thumbImg[src].complete ? thumbImg[src] : null;
}
function lanesFor(items) {
	const lanes = [];
	for (const it of items.slice().sort((a, b) => a.start - b.start)) {
		let l = lanes.findIndex(end => end <= it.start + 1e-3); if (l < 0) { l = lanes.length; lanes.push(0); }
		lanes[l] = it.start + it.dur; it._lane = l;
	}
	return Math.max(1, lanes.length);
}
function renderTimeline() {
	const tl = $("#tl"); if (!tl || !ED) return;
	CH = chunksTW();
	ED.texts = ED.texts || [];
	const D = dur(), W = Math.max(D * pxps + 300, $("#tlscroll").clientWidth);
	const st = starts();
	const ins = (ED.inserts || []).filter(i => i.kind !== "music"), music = (ED.inserts || []).find(i => i.kind === "music");
	const nl = lanesFor(ins), ntl = lanesFor(ED.texts);
	const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]; const step = steps.find(s => s * pxps >= 70) || 60;
	let ticks = ""; for (let t = 0; t <= D + step; t += step) ticks += `<span class="tk" style="left:${t * pxps}px">${t < 60 ? (step < 1 ? t.toFixed(step < 0.5 ? 2 : 1) : Math.round(t)) + "с" : fmt(t)}</span>`;
	for (const m of ED.marks || []) ticks += `<span class="mk" style="left:${m * pxps}px" title="метка ${tc(m)}"></span>`;
	const sc = (type, id) => isSelK(type, id) ? "sel" : "";
	const joins = ED.clips.slice(0, -1).map((c, i) => { const B = st[i] + clen(c), ty = (c.trans && c.trans.type) || "нет";
		return `<span class="jn ${ty !== "нет" ? "on" : ""} ${sc("trans", c.id)}" data-id="${c.id}" style="left:${B * pxps}px" title="Переход: ${ty}">${ty !== "нет" ? "◆" : "◇"}</span>`; }).join("");
	tl.style.width = (W + 70) + "px";
	tl.innerHTML = `
	<div class="row r-ruler"><div class="lab"></div><div class="lane" id="ruler">${ticks}</div></div>
	<div class="row r-text" style="height:${ntl * 24 + 6}px"><div class="lab">Текст</div><div class="lane tr-lane" id="lt">${ED.texts.map(x => `<div data-notr class="tb ${sc("text", x.id)}" data-id="${x.id}" style="left:${x.start * pxps}px;width:${Math.max(6, x.dur * pxps)}px;top:${3 + x._lane * 24}px">T ${esc(String(x.text).replace(/\n/g, " "))}<i class="hr"></i></div>`).join("") || `<span class="lh">T — текст в точке курсора (или слева вкладка «Текст»)</span>`}</div></div>
	<div class="row r-video"><div class="lab">Видео</div><div class="lane tr-lane" id="lv">${ED.clips.map((c, i) => `<div class="cb ${sc("clip", c.id)} ${c.kind === "freeze" ? "frz" : ""}" data-id="${c.id}" style="left:${st[i] * pxps}px;width:${Math.max(4, clen(c) * pxps)}px">
		<canvas></canvas><span data-notr class="cl">${c.kind === "freeze" ? "❄ " : ""}${c.reverse ? "⟲ " : ""}${esc(c.src.replace(/\.[^.]+$/, "").slice(0, 40))}</span><span class="bd">${c.speed !== 1 && c.kind !== "freeze" ? `<b class="spd">${c.speed}×</b>` : ""}${c.mute ? "<b>🔇</b>" : (c.vol != null && c.vol !== 1 ? `<b>🔊${Math.round(c.vol * 100)}%</b>` : "")}${c.filter && c.filter !== "нет" ? `<b>🎨</b>` : ""}${c.layout && c.layout !== "разделить" ? `<b>▣</b>` : ""}${c.voice && c.voice !== "нет" ? `<b>🎙</b>` : ""}</span><i class="hl"></i><i class="hr"></i></div>`).join("")}${joins}</div></div>
	<div class="row r-subs"><div class="lab">Субтитры</div><div class="lane" id="ls">${CH.map(ch => `<div data-notr class="sb ${sc("sub", ch.key)}" data-k="${esc(ch.key)}" style="left:${ch.s * pxps}px;width:${Math.max(3, (Math.min(ch.e, D) - ch.s) * pxps - 1)}px">${esc(ch.words.map(w => w.t).join(" "))}</div>`).join("") || `<span class="lh">нажми «🧠 Субтитры», когда закончишь резать</span>`}</div></div>
	<div class="row r-ins" style="height:${nl * 26 + 6}px"><div class="lab">Вставки</div><div class="lane tr-lane" id="li">${ins.map(i => `<div class="ib k-${i.kind} ${sc("ins", i.id)}" data-id="${i.id}" style="left:${i.start * pxps}px;width:${Math.max(6, i.dur * pxps)}px;top:${3 + i._lane * 26}px">${{ sound: "🔊", image: "🖼", video: "🎬" }[i.kind]} ${esc(i.title)}<i class="hr"></i></div>`).join("") || `<span class="lh">слева: Звуки · ГИФ · Мем-видео — «＋» ставит в точку курсора</span>`}</div></div>
	<div class="row r-zoom"><div class="lab">Зумы</div><div class="lane tr-lane" id="lz">${(ED.zooms || []).map(z => `<div class="zb ${sc("zoom", z.id)}" data-id="${z.id}" style="left:${z.start * pxps}px;width:${Math.max(6, z.dur * pxps)}px">🔍${z.shake ? "⚡" : ""}<i class="hr"></i></div>`).join("")}</div></div>
	<div class="row r-music"><div class="lab">Музыка</div><div class="lane" id="lm">${music ? `<div class="mb ${sc("ins", music.id)}" data-id="${music.id}" style="left:0;width:${D * pxps}px">🎵 ${esc(music.title)} · ${Math.round((music.vol ?? .12) * 100)}%${S.звук.музыка_тише_под_голос ? " · тише под голос" : ""}</div>` : `<span class="lh">музыку добавь слева во вкладке 🎵 Музыка</span>`}</div></div>
	<div id="playhead" style="left:${P.t * pxps}px"><b></b></div><div id="marq"></div>`;
	drawClipCanvases();
	bindTimeline();
}
const drawClipCanvasesSoon = debounce(() => drawClipCanvases(), 120);
function drawClipCanvases() {
	if (!ED) return;
	const sc = $("#tlscroll"); if (!sc) return;
	const vx0 = sc.scrollLeft - 70 - 200, vx1 = sc.scrollLeft + sc.clientWidth + 200;
	$$("#lv .cb").forEach(el => {
		const c = ED.clips.find(x => x.id === el.dataset.id); if (!c) return;
		const left = parseFloat(el.style.left), wpx = Math.max(4, Math.round(clen(c) * pxps));
		const key = [c.src, c.in, c.out, c.speed, c.reverse, c.kind, c.hold, c.vol, c.mute, pxps].join("|");
		if (left + wpx < vx0 || left > vx1 || el._key === key) return;
		el._key = key;
		const cv = el.querySelector("canvas"), w = Math.min(wpx, 4000), h = 56;
		cv.width = w; cv.height = h; cv.style.width = w + "px";
		const ctx = cv.getContext("2d"), s = SRC[c.src];
		ctx.fillStyle = c.kind === "freeze" ? "#1f3550" : "#2a1f3d"; ctx.fillRect(0, 0, w, h);
		const im = thumbFor(c.src), th = s && s.thumbs;
		if (im && th) {
			const tw = 64, thh = 36;
			for (let x = 0; x < w; x += tw) {
				const ts = c.kind === "freeze" ? c.in : srcTime(c, (x + tw / 2) / pxps), idx = clamp(Math.floor(ts / th.step), 0, th.n - 1);
				ctx.drawImage(im, (idx % th.cols) * 160, Math.floor(idx / th.cols) * 90, 160, 90, x, 0, tw, thh);
			}
		}
		if (s && s.rms && s.rms.length && c.kind !== "freeze" && !c.mute) {
			ctx.fillStyle = "rgba(180,108,255,.85)";
			const vk = Math.min(2, c.vol ?? 1);
			for (let x = 0; x < w; x += 2) {
				const ts = srcTime(c, x / pxps), i = Math.floor(ts / s.hop), v = (s.rms[i] || 0) * vk;
				const hh = Math.min(18, Math.sqrt(v) * 60); ctx.fillRect(x, h - 1 - hh, 2, hh);
			}
		}
	});
}
function layoutClips() {
	const st = starts();
	ED.clips.forEach((c, i) => { const el = document.querySelector(`#lv .cb[data-id="${c.id}"]`); if (el) { el.style.left = st[i] * pxps + "px"; el.style.width = Math.max(4, clen(c) * pxps) + "px"; } });
	$$("#lv .jn").forEach(j => { const i = ED.clips.findIndex(c => c.id === j.dataset.id); if (i >= 0) j.style.left = (st[i] + clen(ED.clips[i])) * pxps + "px"; });
	const tm = $("#tcode"); if (tm) tm.textContent = tc(P.t) + " / " + tc(dur());
}
function tFromX(clientX) { const lane = $("#ruler").getBoundingClientRect(); return clamp((clientX - lane.left) / pxps, 0, dur()); }
function snapT(t, exclude) {
	if (!snapOn) return t;
	const st = starts();
	const pts = [P.t, 0, dur(), ...st, ...ED.clips.map((c, i) => st[i] + clen(c)), ...TW.map(w => w.s), ...(ED.marks || [])];
	for (const i of (ED.inserts || []).concat(ED.texts || [], ED.zooms || [])) if (!exclude.has(i.id) && i.kind !== "music") pts.push(i.start, i.start + i.dur);
	let best = t, bd = 8 / pxps;
	for (const p of pts) { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } }
	return best;
}
const LIST = { ins: () => ED.inserts || [], zoom: () => ED.zooms || [], text: () => ED.texts || [] };
function clickSelect(e, x) {
	if (e.ctrlKey || e.metaKey) selectToggle(x);
	else if (e.shiftKey && sel && sel.type === x.type) {
		if (x.type === "clip") { const a = ED.clips.findIndex(c => c.id === sel.id), b = ED.clips.findIndex(c => c.id === x.id); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) msel.add("clip:" + ED.clips[i].id); }
		else if (LIST[x.type]) { const l = LIST[x.type](), a = l.find(i => i.id === sel.id), b = l.find(i => i.id === x.id); const lo = Math.min(a.start, b.start), hi = Math.max(a.start, b.start); l.forEach(i => { if (i.start >= lo && i.start <= hi) msel.add(x.type + ":" + i.id); }); }
		sel = x;
	}
	else if (!isSelK(x.type, x.id)) selectOnly(x);
	else sel = x;
	paintSel(); renderPanel();
}
function paintSel() {
	$$("#tl .sel").forEach(e => e.classList.remove("sel"));
	const map = { clip: "#lv .cb", ins: "#li .ib, #lm .mb", zoom: "#lz .zb", text: "#lt .tb", trans: "#lv .jn" };
	for (const k of msel) { const [type, ...r] = k.split(":"), id = r.join(":");
		if (type === "sub") { const e = document.querySelector(`#ls .sb[data-k="${CSS.escape(id)}"]`); if (e) e.classList.add("sel"); continue; }
		const e = map[type] && document.querySelector(map[type].split(", ").map(q => `${q}[data-id="${id}"]`).join(", ")); if (e) e.classList.add("sel"); }
}
function bindTimeline() {
	// линейка — перемотка; пустое место дорожек — рамка выделения
	$("#ruler").onpointerdown = e => {
		pause(); seek(tFromX(e.clientX));
		const mv = m => seek(tFromX(m.clientX)); const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
		addEventListener("pointermove", mv); addEventListener("pointerup", up);
	};
	$("#tl").onpointerdown = e => {
		if (e.target.closest(".cb,.ib,.zb,.sb,.mb,.tb,.jn,#ruler,.lab")) return;
		const tlr = $("#tl").getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY, mq = $("#marq"); let moved = false;
		const add = e.ctrlKey || e.shiftKey, before = new Set(msel);
		const mv = m => {
			if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) > 5) moved = true; if (!moved) return;
			const L = Math.min(x0, m.clientX), R = Math.max(x0, m.clientX), T = Math.min(y0, m.clientY), B = Math.max(y0, m.clientY);
			Object.assign(mq.style, { display: "block", left: L - tlr.left + "px", top: T - tlr.top + "px", width: R - L + "px", height: B - T + "px" });
			msel = new Set(add ? before : []);
			$$("#lv .cb, #li .ib, #lz .zb, #lt .tb, #lm .mb").forEach(el => { const r = el.getBoundingClientRect(); if (r.right > L && r.left < R && r.bottom > T && r.top < B) {
				const type = el.classList.contains("cb") ? "clip" : el.classList.contains("zb") ? "zoom" : el.classList.contains("tb") ? "text" : "ins"; msel.add(type + ":" + el.dataset.id); } });
			paintSel();
		};
		const up = () => {
			removeEventListener("pointermove", mv); removeEventListener("pointerup", up); mq.style.display = "none";
			if (!moved) { if (!add) { selectOnly(null); paintSel(); } pause(); seek(tFromX(x0)); renderPanel(); return; }
			const first = [...msel][0]; sel = first ? { type: first.split(":")[0], id: first.split(":").slice(1).join(":") } : null; renderPanel();
		};
		addEventListener("pointermove", mv); addEventListener("pointerup", up);
	};
	$("#tlscroll").onwheel = e => {
		if (e.ctrlKey) { e.preventDefault(); setZoom(pxps * (e.deltaY < 0 ? 1.15 : 0.87), tFromX(e.clientX)); }
		else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); $("#tlscroll").scrollLeft += e.deltaY; }
	};
	// куски видео: обрезка краёв, перестановка (одного или всех выделенных)
	$$("#lv .cb").forEach(el => el.onpointerdown = e => {
		e.stopPropagation(); pause();
		const id = el.dataset.id, i0 = ED.clips.findIndex(c => c.id === id), c = ED.clips[i0];
		const edge = e.target.classList.contains("hl") ? "l" : e.target.classList.contains("hr") ? "r" : null;
		if (!edge) clickSelect(e, { type: "clip", id }); else { if (!isSelK("clip", id)) selectOnly({ type: "clip", id }); paintSel(); renderPanel(); }
		if (e.ctrlKey || e.shiftKey) return;
		const x0 = e.clientX, snap0 = JSON.stringify(ED), orig = { ...c }, s = SRC[c.src];
		let moved = false;
		const group = ED.clips.filter(x => isSelK("clip", x.id));
		const srcWordEdges = s && s.words ? s.words.flatMap(w => [w.s, w.e]) : [];
		const snapSrc = v => { if (!snapOn) return v; let b = v, bd = 8 / pxps * c.speed; for (const p of srcWordEdges) { const d = Math.abs(p - v); if (d < bd) { bd = d; b = p; } } return b; };
		const mv = m => {
			const dx = (m.clientX - x0) / pxps; if (Math.abs(m.clientX - x0) > 3) moved = true; if (!moved) return;
			if (edge && c.kind === "freeze") { c.hold = +Math.max(0.2, orig.hold + (edge === "r" ? dx : -dx)).toFixed(2); layoutClips(); return; }
			if (edge === "l") { if (c.reverse) c.out = +clamp(snapSrc(orig.out - dx * c.speed), c.in + 0.1, s ? s.info.dur : 1e9).toFixed(3); else c.in = +clamp(snapSrc(orig.in + dx * c.speed), 0, c.out - 0.1).toFixed(3); layoutClips(); seek(starts()[ED.clips.indexOf(c)]); }
			else if (edge === "r") { if (c.reverse) c.in = +clamp(snapSrc(orig.in - dx * c.speed), 0, c.out - 0.1).toFixed(3); else c.out = +clamp(snapSrc(orig.out + dx * c.speed), c.in + 0.1, s ? s.info.dur : 1e9).toFixed(3); layoutClips(); seek(starts()[ED.clips.indexOf(c)] + clen(c) - 0.02); }
			else {
				$$("#lv .cb").forEach(x => { if (isSelK("clip", x.dataset.id)) { x.style.transform = `translateX(${m.clientX - x0}px)`; x.style.zIndex = 5; x.style.opacity = .85; } });
				const rest = ED.clips.filter(x => !isSelK("clip", x.id)); let t = 0; const centre = starts()[i0] + clen(c) / 2 + dx;
				let ni = rest.length; for (let j = 0; j < rest.length; j++) { if (centre < t + clen(rest[j]) / 2) { ni = j; break; } t += clen(rest[j]); }
				el._ni = ni;
			}
		};
		const up = () => {
			removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
			if (!moved) { if (!edge) seek(tFromX(x0)); return; }
			if (!edge && el._ni != null) { const rest = ED.clips.filter(x => !isSelK("clip", x.id)); rest.splice(el._ni, 0, ...group); ED.clips = rest; }
			hist.push(snap0); fut = []; afterChange();
		};
		addEventListener("pointermove", mv); addEventListener("pointerup", up);
	});
	// стыки: переход
	$$("#lv .jn").forEach(el => el.onpointerdown = e => { e.stopPropagation(); clickSelect(e, { type: "trans", id: el.dataset.id }); panel = "props"; renderPanelTabs(); renderPanel(); });
	// вставки, зумы, текст: двигать вместе все выделенные, правый край — длина
	const dragItem = (type, el) => el.onpointerdown = e => {
		e.stopPropagation();
		const it = LIST[type]().find(x => x.id === el.dataset.id);
		clickSelect(e, { type, id: it.id }); panel = "props"; renderPanelTabs();
		if (e.ctrlKey || e.shiftKey) return;
		const x0 = e.clientX, rs = e.target.classList.contains("hr"), snap0 = JSON.stringify(ED); let moved = false;
		const group = []; for (const t of ["ins", "zoom", "text"]) for (const x of LIST[t]()) if (isSelK(t, x.id) && x.kind !== "music") group.push([x, x.start]);
		const ex = new Set(group.map(g => g[0].id)); const o = { start: it.start, dur: it.dur };
		const mv = m => {
			const dx = (m.clientX - x0) / pxps; if (Math.abs(m.clientX - x0) > 3) moved = true; if (!moved) return;
			if (rs) { it.dur = +Math.max(0.1, snapT(o.start + o.dur + dx, ex) - o.start).toFixed(2); }
			else { const ns = clamp(snapT(o.start + dx, ex), 0, Math.max(0, dur() - 0.1)), d = ns - o.start; for (const [x, s0] of group) x.start = +clamp(s0 + d, 0, Math.max(0, dur() - 0.1)).toFixed(2); }
			for (const [x] of group.length ? group : [[it]]) { const e2 = document.querySelector(`#li [data-id="${x.id}"], #lz [data-id="${x.id}"], #lt [data-id="${x.id}"]`); if (e2) { e2.style.left = x.start * pxps + "px"; e2.style.width = Math.max(6, x.dur * pxps) + "px"; } }
			dirty = true;
		};
		const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (moved) { hist.push(snap0); fut = []; if (type === "zoom") it.manual = true; afterChange(); } else { seek(it.start); renderPanel(); } };
		addEventListener("pointermove", mv); addEventListener("pointerup", up);
	};
	$$("#li .ib").forEach(el => dragItem("ins", el));
	$$("#lz .zb").forEach(el => dragItem("zoom", el));
	$$("#lt .tb").forEach(el => dragItem("text", el));
	$$("#ls .sb").forEach(el => el.onpointerdown = e => { e.stopPropagation(); clickSelect(e, { type: "sub", id: el.dataset.k }); const ch = CH.find(c => c.key === el.dataset.k); if (ch) seek(ch.s + 0.01); panel = "props"; renderPanelTabs(); renderPanel(); });
	$$("#lm .mb").forEach(el => el.onpointerdown = e => { e.stopPropagation(); clickSelect(e, { type: "ins", id: el.dataset.id }); panel = "props"; renderPanelTabs(); renderPanel(); });
}
function renderPanelTabs() { $$("#props .ptabs .tab").forEach(x => x.classList.toggle("on", x.dataset.p === panel)); }
function highlightSub() {
	const k = (CH.find(c => P.t >= c.s && P.t < c.e) || {}).key;
	if (k === highlightSub.k) return; highlightSub.k = k;
	$$("#ls .sb.cur").forEach(e => e.classList.remove("cur"));
	if (k) { const e = document.querySelector(`#ls .sb[data-k="${CSS.escape(k)}"]`); if (e) e.classList.add("cur"); }
}

// ================================================================== правки
function findSel() {
	if (!sel || !ED) return null;
	if (sel.type === "clip" || sel.type === "trans") return ED.clips.find(c => c.id === sel.id);
	if (LIST[sel.type]) return LIST[sel.type]().find(c => c.id === sel.id);
	if (sel.type === "sub") return CH.find(c => c.key === sel.id);
}
function split() {
	if (!ED || !ED.clips.length) return;
	const a = clipAt(P.t); if (!a) return;
	const within = P.t - a.T;
	if (within < 0.05 || clen(a.c) - within < 0.05) return toast("Курсор на краю куска");
	pushHist();
	if (a.c.kind === "freeze") { const right = { ...a.c, id: uid(), hold: +(a.c.hold - within).toFixed(2) }; a.c.hold = +within.toFixed(2); ED.clips.splice(a.i + 1, 0, right); afterChange(); return; }
	const at = srcTime(a.c, within);
	const right = { ...a.c, id: uid(), trans: a.c.trans };
	if (a.c.reverse) { right.out = +at.toFixed(3); a.c.in = +at.toFixed(3); } else { right.in = +at.toFixed(3); a.c.out = +at.toFixed(3); }
	a.c.trans = null;
	ED.clips.splice(a.i + 1, 0, right);
	selectOnly({ type: "clip", id: right.id });
	afterChange();
}
function freezeHere() {
	const a = clipAt(P.t); if (!a) return;
	const ts = srcTime(a.c, P.t - a.T);
	pushHist();
	const within = P.t - a.T;
	const fr = { id: uid(), kind: "freeze", src: a.c.src, in: +ts.toFixed(3), out: +(ts + 0.04).toFixed(3), hold: 1.0, speed: 1, layout: a.c.layout, filter: a.c.filter };
	if (a.c.kind !== "freeze" && within > 0.05 && clen(a.c) - within > 0.05) {
		const right = { ...a.c, id: uid() };
		if (a.c.reverse) { right.out = +ts.toFixed(3); a.c.in = +ts.toFixed(3); } else { right.in = +ts.toFixed(3); a.c.out = +ts.toFixed(3); }
		ED.clips.splice(a.i + 1, 0, fr, right);
	} else ED.clips.splice(within < 0.05 ? a.i : a.i + 1, 0, fr);
	selectOnly({ type: "clip", id: fr.id }); afterChange(); toast("Стоп-кадр 1 с — тяни край, чтобы изменить длину");
}
function delSel() {
	if (!msel.size) return toast("Сначала выбери кусок, вставку, текст или зум");
	pushHist();
	const has = t => [...msel].some(k => k.startsWith(t + ":"));
	if ([...msel].every(k => k.startsWith("sub:"))) { hist.pop(); return toast("Субтитр удаляется, если стереть его слова в «Свойствах»"); }
	if ([...msel].every(k => k.startsWith("trans:"))) { for (const id of selItems("trans")) { const c = ED.clips.find(x => x.id === id); if (c) c.trans = null; } selectOnly(null); return afterChange(); }
	const st0 = has("clip") ? starts()[ED.clips.findIndex(c => isSelK("clip", c.id))] : P.t;
	ED.clips = ED.clips.filter(c => !isSelK("clip", c.id));
	ED.inserts = (ED.inserts || []).filter(x => !isSelK("ins", x.id));
	ED.zooms = (ED.zooms || []).filter(x => !isSelK("zoom", x.id));
	ED.texts = (ED.texts || []).filter(x => !isSelK("text", x.id));
	selectOnly(null); afterChange(); if (has("clip")) seek(Math.min(st0, dur()));
}
function selClips() { const l = ED.clips.filter(c => isSelK("clip", c.id)); if (l.length) return l; const a = clipAt(P.t); return a ? [a.c] : []; }
function setSpeed(v) { const l = selClips().filter(c => c.kind !== "freeze"); if (!l.length) return; pushHist(); l.forEach(c => c.speed = v); afterChange(); toast(`Скорость ${l.length > 1 ? l.length + " кусков" : "куска"}: ${v}×`); }
function copySel() {
	const items = [];
	for (const t of ["ins", "zoom", "text"]) for (const x of LIST[t]()) if (isSelK(t, x.id) && x.kind !== "music") items.push([t, JSON.parse(JSON.stringify(x))]);
	const clips = ED.clips.filter(c => isSelK("clip", c.id)).map(c => JSON.parse(JSON.stringify(c)));
	if (!items.length && !clips.length) return toast("Нечего копировать");
	clip = { items, clips }; toast(`Скопировано: ${clips.length + items.length}`);
}
function pasteSel() {
	if (!clip) return toast("Буфер пуст — сначала Ctrl+C");
	pushHist(); msel = new Set();
	if (clip.clips.length) {
		const a = clipAt(P.t); let idx = a ? (P.t - a.T > clen(a.c) / 2 ? a.i + 1 : a.i) : ED.clips.length;
		const nc = clip.clips.map(c => ({ ...c, id: uid() })); ED.clips.splice(idx, 0, ...nc); nc.forEach(c => msel.add("clip:" + c.id));
	}
	if (clip.items.length) {
		const min = Math.min(...clip.items.map(([, x]) => x.start));
		for (const [t, x] of clip.items) { const n = { ...x, id: uid(), start: +(P.t + x.start - min).toFixed(2) }; if (t === "ins") ED.inserts.push(n); if (t === "zoom") ED.zooms.push(n); if (t === "text") ED.texts.push(n); msel.add(t + ":" + n.id); }
	}
	const f = [...msel][0]; sel = f ? { type: f.split(":")[0], id: f.split(":")[1] } : null;
	afterChange(); toast("Вставлено");
}
function dupSel() { copySel(); if (clip) { const keep = clip; pasteSel(); clip = keep; } }
function addText(pre) {
	if (!ED) return;
	pushHist(); ED.texts = ED.texts || [];
	const x = Object.assign({ id: uid(), start: Math.floor(P.t * 100) / 100, dur: 2, text: "ТЕКСТ", x: 540, y: 300, size: 90, color: "#FFFFFF", bg: "", font: "mc", anim: "pop" }, pre || {}, { id: uid() });
	ED.texts.push(x); selectOnly({ type: "text", id: x.id }); panel = "props"; renderPanelTabs(); afterChange();
	setTimeout(() => { const i = $("#txT"); if (i) { i.focus(); i.select(); } }, 50);
}
function addMark() { ED.marks = (ED.marks || []).concat(Math.floor(P.t * 100) / 100).sort((a, b) => a - b); saveEdit(); renderTimeline(); toast("Метка " + tc(P.t)); }
function jumpMark(dir) { const m = (ED.marks || []).concat(starts()).sort((a, b) => a - b); const t = dir > 0 ? m.find(x => x > P.t + 0.02) : [...m].reverse().find(x => x < P.t - 0.02); if (t != null) { pause(); seek(t); } }

// ================================================================== панель свойств
const LAYOUTS = ["разделить", "кружок", "игра", "аватар", "весь кадр"], LAYNAME = { "аватар": "камера крупно", "разделить": "игра + камера", "кружок": "кружок", "игра": "только игра", "весь кадр": "весь кадр" }, FILTERS = ["нет", "ярче", "драма", "ч/б", "тёплый", "холодный", "VHS"], VOICES = ["нет", "эхо", "бурундук", "низкий", "радио", "рация"], TRANS = ["нет", "вспышка", "затемнение", "зум", "глитч", "свайп"];
const opts = (list, v) => list.map(o => `<option value="${o}" ${o === (v ?? list[0]) ? "selected" : ""}>${LAYNAME[o] && list === LAYOUTS ? LAYNAME[o] : o}</option>`).join("");
function renderPanel() {
	const box = $("#panel"); if (!box || !ED) return;
	if (panel === "export") return viewExport(box);
	const clipsSel = ED.clips.filter(c => isSelK("clip", c.id));
	if (clipsSel.length > 1 || (msel.size > 1 && !clipsSel.length)) return groupPanel(box, clipsSel);
	const it = findSel();
	if (!it) {
		box.innerHTML = `<div class="f"><label>Название монтажа</label><input type="text" id="ename" value="${esc(ED.name)}"></div><div class="hint">Выбери что-нибудь на таймлайне. Несколько — <b>Ctrl+клик</b>, <b>Shift+клик</b> или <b>рамкой</b> мышкой по пустому месту.<br><br>
		<b>Пробел</b> — плей · <b>S</b> — разрезать · <b>F</b> — стоп-кадр · <b>T</b> — текст · <b>M</b> — метка, <b>[ ]</b> — к меткам/стыкам · <b>Delete</b> — удалить<br>
		<b>Ctrl+C / Ctrl+V / Ctrl+D</b> — копировать / вставить / дубль · <b>Ctrl+A</b> — выделить все куски · <b>Ctrl+Z / Ctrl+Y</b><br>
		<b>←/→</b> — кадр, <b>Shift</b> — секунда · <b>Ctrl+колёсико</b> — масштаб<br><br>
		Ромбик <b>◇</b> между кусками — переход. Длина монтажа: <b>${tc(dur())}</b>${dur() > 60 ? " — для Shorts/TikTok лучше до минуты" : ""}.</div>`;
		$("#ename").onchange = () => { ED.name = $("#ename").value.trim() || ED.name; saveEdit(); setTimeout(() => refresh(true), 600); };
		$("#ename").onkeydown = e => e.stopPropagation();
		return;
	}
	if (sel.type === "clip") return clipPanel(box, it);
	if (sel.type === "trans") return transPanel(box, it);
	if (sel.type === "zoom") {
		const z = it;
		box.innerHTML = `<div class="title">Зум</div><div class="grid2">
		<span>Начало, с</span><input type="number" step="0.05" id="zS" value="${z.start}"><span>Длина, с</span><input type="number" step="0.05" id="zD" value="${z.dur}">
		<span>Сила</span><input type="range" id="zA" min="0.03" max="0.6" step="0.01" value="${z.amount ?? S.зумы.сила}">
		<span>Тряска</span><label class="sw" style="margin:0"><span></span><input type="checkbox" id="zSh" ${z.shake ? "checked" : ""}></label></div>
		<div class="row" style="margin-top:10px"><button class="btn" id="zDel">🗑 Удалить</button></div>`;
		const ch = () => { pushHist(); z.start = +$("#zS").value; z.dur = Math.max(0.1, +$("#zD").value); z.amount = +$("#zA").value; z.shake = $("#zSh").checked; z.manual = true; afterChange(); };
		["#zS", "#zD", "#zA", "#zSh"].forEach(q => $(q).onchange = ch); $("#zDel").onclick = delSel;
		return;
	}
	if (sel.type === "text") return textPanel(box, it);
	if (sel.type === "sub") return subPanel(box, it);
	if (sel.type === "ins") return insPanel(box, it);
}
function clipFields(c, multi) {
	return `<div class="grid2">
		${multi ? "" : c.kind === "freeze" ? `<span>Длина стоп-кадра, с</span><input type="number" step="0.1" min="0.2" data-c="hold" value="${c.hold}">`
			: `<span>Начало в исходнике</span><input type="number" step="0.05" data-c="in" value="${c.in}"><span>Конец в исходнике</span><input type="number" step="0.05" data-c="out" value="${c.out}">`}
		${c.kind === "freeze" ? "" : `<span>Скорость</span><div class="row"><input type="range" data-c="speed" min="0.25" max="3" step="0.05" value="${c.speed}"><b class="vv" style="width:44px">${c.speed}×</b></div>
		<span>Громкость</span><div class="row"><input type="range" data-c="vol" min="0" max="2" step="0.05" value="${c.vol ?? 1}"><b class="vv" style="width:44px">${Math.round((c.vol ?? 1) * 100)}%</b></div>
		<span>Без звука</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-cb="mute" ${c.mute ? "checked" : ""}></label>
		<span>Реверс (назад)</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-cb="reverse" ${c.reverse ? "checked" : ""}></label>
		<span>Голос</span><select data-c="voice">${opts(VOICES, c.voice)}</select>
		<span>Звук: появление, с</span><input type="number" step="0.1" min="0" max="3" data-c="fadein" value="${c.fadein || 0}">
		<span>Звук: затухание, с</span><input type="number" step="0.1" min="0" max="3" data-c="fadeout" value="${c.fadeout || 0}">`}
		<span>Раскладка</span><select data-c="layout">${opts(LAYOUTS, c.layout)}</select>
		<span>Фильтр</span><select data-c="filter">${opts(FILTERS, c.filter)}</select>
	</div>`;
}
function bindClipFields(list) {
	let snap = null;
	$$("#panel [data-c]").forEach(inp => {
		inp.onfocus = inp.onpointerdown = () => { if (!snap) snap = JSON.stringify(ED); };
		inp.oninput = () => { const f = inp.dataset.c, v = inp.tagName === "SELECT" ? inp.value : +inp.value; const vv = inp.parentNode.querySelector(".vv"); if (vv) vv.textContent = f === "vol" ? Math.round(v * 100) + "%" : v + "×";
			for (const c of list) { if (f === "in") c.in = clamp(v, 0, c.out - 0.1); else if (f === "out") c.out = clamp(v, c.in + 0.1, SRC[c.src] ? SRC[c.src].info.dur : 1e9); else if (f === "speed" && c.kind === "freeze") continue; else c[f] = v; }
			if (f === "vol") for (const k in VID) { const a = clipAt(P.t); if (a) VID[a.c.src].volume = a.c.mute ? 0 : Math.min(1, a.c.vol ?? 1); } };
		inp.onchange = () => { if (snap) { hist.push(snap); fut = []; } snap = null; afterChange(); };
	});
	$$("#panel [data-cb]").forEach(inp => inp.onchange = () => { pushHist(); for (const c of list) if (c.kind !== "freeze") c[inp.dataset.cb] = inp.checked; afterChange(); });
}
function clipPanel(box, c) {
	box.innerHTML = `<div class="title">${c.kind === "freeze" ? "❄ Стоп-кадр" : "Кусок видео"} · ${tc(clen(c))}</div><div class="hint" style="margin-top:0">${esc(c.src)}</div>
		${clipFields(c, false)}
		<div class="row" style="margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="cSplit">✂ Разрезать</button><button class="btn sm" id="cFrz">❄ Стоп-кадр</button><button class="btn sm" id="cDup">⧉ Дубль</button><button class="btn sm" id="cAll">Настройки → всем кускам</button><button class="btn sm" id="cDel">🗑</button></div>`;
	bindClipFields([c]);
	$("#cSplit").onclick = split; $("#cDel").onclick = delSel; $("#cFrz").onclick = freezeHere; $("#cDup").onclick = dupSel;
	$("#cAll").onclick = () => { pushHist(); for (const x of ED.clips) if (x !== c && x.kind !== "freeze") { for (const f of ["speed", "vol", "mute", "voice", "layout", "filter", "fadein", "fadeout"]) if (c[f] != null) x[f] = c[f]; } afterChange(); toast("Применено ко всем кускам"); };
}
function groupPanel(box, clipsSel) {
	const other = msel.size - clipsSel.length;
	box.innerHTML = `<div class="title">Выделено: ${clipsSel.length ? clipsSel.length + " кусков" : ""}${other ? (clipsSel.length ? " + " : "") + other + " элементов" : ""}</div>
		${clipsSel.length ? `<div class="hint" style="margin-top:0">Изменения применяются ко всем выделенным кускам.</div>${clipFields(clipsSel[0], true)}` : ""}
		<div class="row" style="margin-top:10px;flex-wrap:wrap"><button class="btn sm" id="gCopy">Ctrl+C</button><button class="btn sm" id="gDup">⧉ Дубль</button><button class="btn sm" id="gDel">🗑 Удалить все</button></div>`;
	if (clipsSel.length) bindClipFields(clipsSel);
	$("#gCopy").onclick = copySel; $("#gDup").onclick = dupSel; $("#gDel").onclick = delSel;
}
function transPanel(box, c) {
	const ty = (c.trans && c.trans.type) || "нет";
	box.innerHTML = `<div class="title">Переход после «${esc(c.src.replace(/\.[^.]+$/, "").slice(0, 30))}»</div>
		<div class="kinds">${TRANS.map(t => `<div class="kind ${t === ty ? "on" : ""}" data-t="${t}">${t}</div>`).join("")}</div>
		<div class="row" style="margin-top:8px"><button class="btn" id="tAll">Этот переход → всем стыкам</button><button class="btn" id="tRnd">🎲 Случайные</button></div>
		<div class="hint">Переходы не меняют длину ролика: вспышка, затемнение, зум-рывок, глитч и свайп-размытие на стыке.</div>`;
	$$("#panel .kind").forEach(k => k.onclick = () => { pushHist(); c.trans = { type: k.dataset.t }; afterChange(); seek(Math.max(0, starts()[ED.clips.indexOf(c)] + clen(c) - 0.5)); });
	$("#tAll").onclick = () => { pushHist(); ED.clips.slice(0, -1).forEach(x => x.trans = { type: ty }); afterChange(); toast("Переход на всех стыках: " + ty); };
	$("#tRnd").onclick = () => { pushHist(); ED.clips.slice(0, -1).forEach(x => x.trans = { type: TRANS[1 + Math.floor(Math.random() * (TRANS.length - 1))] }); afterChange(); };
}
function textPanel(box, x) {
	box.innerHTML = `<div class="title">Текст</div>
		<textarea data-notr id="txT" rows="2">${esc(x.text)}</textarea>
		<div class="grid2">
		<span>Начало / длина, с</span><div class="row"><input type="number" step="0.05" data-t="start" value="${x.start}"><input type="number" step="0.05" min="0.2" data-t="dur" value="${x.dur}"><button class="btn sm" id="xNow">сюда</button></div>
		<span>Размер</span><input type="range" min="30" max="220" step="2" data-t="size" value="${x.size}">
		<span>Цвет</span><div class="row color"><input type="color" data-ts="color" value="${x.color}"><label class="sw" style="margin:0 0 0 10px;gap:6px"><span>плашка</span><input type="checkbox" id="xBgOn" ${x.bg ? "checked" : ""}></label><input type="color" data-ts="bg" value="${x.bg || "#000000"}"></div>
		<span>Шрифт</span><select data-ts="family"><option value="">как у субтитров</option>${FONTS.map(f => `<option value="${esc(f.family)}" ${(x.family || (x.font === "bold" ? "Rubik Mono One" : "")) === f.family ? "selected" : ""}>${esc(f.family)}</option>`).join("")}</select>
		<span>Появление</span><select data-ts="anim">${["pop", "fade", "нет"].map(a => `<option value="${a}" ${x.anim === a ? "selected" : ""}>${{ pop: "выпрыгивает", fade: "плавно", "нет": "сразу" }[a]}</option>`).join("")}</select>
		</div><div class="hint">Положение — двигай текст мышкой прямо на телефоне. Новая строка — Enter.</div>
		<div class="row" style="margin-top:8px"><button class="btn sm" id="xDel">🗑 Удалить</button></div>`;
	let snap = null; const beg = () => { if (!snap) snap = JSON.stringify(ED); }, end = () => { if (snap) { hist.push(snap); fut = []; } snap = null; afterChange(); };
	$("#txT").onfocus = beg; $("#txT").oninput = () => { x.text = $("#txT").value; renderTimelineSoon(); }; $("#txT").onchange = end; $("#txT").onkeydown = e => e.stopPropagation();
	$$("#panel [data-t]").forEach(i => { i.onfocus = i.onpointerdown = beg; i.oninput = () => { x[i.dataset.t] = +i.value; }; i.onchange = end; });
	$$("#panel [data-ts]").forEach(i => { i.onfocus = i.onpointerdown = beg; i.oninput = () => { if (i.dataset.ts === "bg" && !$("#xBgOn").checked) return; x[i.dataset.ts] = i.value; if (i.dataset.ts === "family") { x.font = "mc"; ensureFont(i.value); } }; i.onchange = end; });
	$("#xBgOn").onchange = () => { pushHist(); x.bg = $("#xBgOn").checked ? $("[data-ts=bg]").value : ""; afterChange(); };
	$("#xNow").onclick = () => { pushHist(); x.start = Math.floor(P.t * 100) / 100; afterChange(); };
	$("#xDel").onclick = delSel;
}
const renderTimelineSoon = debounce(() => renderTimeline(), 250);
function subPanel(box, ch) {
	box.innerHTML = `<div class="title">Субтитр · ${tc(ch.s)}</div>
		<div class="hint" style="margin-top:0">Исправь слова. Пробел внутри — разбить на два, пусто — удалить слово. <b>↵</b> — начать с этого слова новую строку.</div>
		<div data-notr class="words">${ch.words.map((w, i) => `<span class="w"><input data-i="${i}" value="${esc(w.raw)}" style="width:${Math.max(3, w.raw.length) + 1.5}ch"><b data-br="${i}" class="${w.br ? "on" : ""}" title="новая строка">↵</b></span>`).join("")}</div>
		<div class="row" style="margin-top:10px"><button class="btn" id="sZoom">🔍 Зум на этот субтитр</button><button class="btn" id="sText">T Сделать текстом</button></div>`;
	const srcWord = w => { const s = SRC[w.src]; return s.words.find(x => Math.abs(x.s - w.so) < 1e-3); };
	const save = async (src) => { await api("/api/words", { src, words: SRC[src].words }); computeTW(); renderTimeline(); flashSaved(); };
	$$(".words input").forEach(inp => {
		inp.oninput = () => inp.style.width = (Math.max(3, inp.value.length) + 1.5) + "ch";
		inp.onchange = async () => {
			const w = ch.words[+inp.dataset.i], sw = srcWord(w); if (!sw) return;
			const s = SRC[w.src], parts = inp.value.trim().split(/\s+/).filter(Boolean), idx = s.words.indexOf(sw);
			if (!parts.length) s.words.splice(idx, 1);
			else if (parts.length === 1) { sw.w = parts[0]; sw.p = 1; }
			else { const d = (sw.e - sw.s) / parts.length; s.words.splice(idx, 1, ...parts.map((p, k) => ({ ...sw, w: p, p: 1, s: +(sw.s + d * k).toFixed(3), e: +(sw.s + d * (k + 1)).toFixed(3) }))); }
			await save(w.src); const nk = (CH.find(c => c.s <= P.t + 0.01 && P.t < c.e) || {}).key || sel.id; selectOnly({ type: "sub", id: nk }); renderPanel();
		};
		inp.onkeydown = e => { if (e.key === "Enter") inp.blur(); e.stopPropagation(); };
	});
	$$(".words [data-br]").forEach(b => b.onclick = async () => { const w = ch.words[+b.dataset.br], sw = srcWord(w); if (!sw) return; sw.br = !sw.br; await save(w.src); renderPanel(); });
	$("#sZoom").onclick = () => { pushHist(); const z = { id: uid(), start: +ch.s.toFixed(2), dur: +Math.max(0.6, Math.min(2, ch.e - ch.s)).toFixed(2), amount: S.зумы.сила, shake: false, manual: true }; ED.zooms = (ED.zooms || []).concat(z).sort((a, b) => a.start - b.start); afterChange(); toast("Зум добавлен"); };
	$("#sText").onclick = () => { pushHist(); ED.texts = ED.texts || []; const x = { id: uid(), start: +ch.s.toFixed(2), dur: +Math.max(0.8, Math.min(3, ch.e - ch.s)).toFixed(2), text: ch.words.map(w => w.t).join(" "), x: 540, y: 300, size: 90, color: "#FFD43B", bg: "", font: "mc", anim: "pop" }; ED.texts.push(x); selectOnly({ type: "text", id: x.id }); afterChange(); };
}
const KIND_ICON = { sound: "🔊", image: "🖼", video: "🎬", music: "🎵" };
function insPanel(box, ins) {
	box.innerHTML = `<div class="title">${KIND_ICON[ins.kind]} ${esc(ins.title)}</div>${ins.credit ? `<div class="hint" style="margin-top:0">${esc(ins.credit)}</div>` : ""}
	<div class="grid2">
		${ins.kind !== "music" ? `<span>Начало, с</span><div class="row"><input type="number" step="0.05" data-f="start" value="${ins.start}"><button class="btn sm" id="iNow">сюда</button></div>
		<span>Длина, с</span><input type="number" step="0.05" min="0.1" data-f="dur" value="${ins.dur}">` : ""}
		${ins.kind !== "image" ? `<span>Громкость</span><input type="range" min="0" max="${ins.kind === "music" ? 0.6 : 2}" step="0.01" data-f="vol" value="${ins.vol ?? 1}">` : ""}
		${ins.kind === "music" ? `<span>Тише, когда говорю</span><label class="sw" style="margin:0"><span></span><input type="checkbox" id="iDuck" ${S.звук.музыка_тише_под_голос ? "checked" : ""}></label>` : ""}
		${ins.kind === "image" || (ins.kind === "video" && ins.mode !== "full") ? `<span>Размер</span><input type="range" min="80" max="1080" step="10" data-f="w" value="${ins.w}">` : ""}
		${ins.kind === "video" ? `<span>Вид</span><select data-f="mode"><option value="full" ${ins.mode === "full" ? "selected" : ""}>на весь экран</option><option value="overlay" ${ins.mode !== "full" ? "selected" : ""}>окошком поверх</option></select>
			<span>Звук мема</span><label class="sw" style="margin:0"><span>клип станет тише</span><input type="checkbox" data-b="sound" ${ins.sound !== false ? "checked" : ""}></label>` : ""}
	</div>
	${ins.kind === "image" || ins.kind === "video" ? `<div class="hint">На телефоне вставку можно двигать мышкой, колёсиком — размер.</div>` : ""}
	<div class="row" style="margin-top:10px"><button class="btn" id="iDel">🗑 Удалить</button></div>`;
	let snap = null;
	$$("#panel [data-f]").forEach(inp => {
		inp.onfocus = inp.onpointerdown = () => { if (!snap) snap = JSON.stringify(ED); };
		inp.oninput = () => { const f = inp.dataset.f; ins[f] = f === "mode" ? inp.value : +inp.value; if (f !== "vol") renderTimelineSoon(); };
		inp.onchange = () => { if (snap) { hist.push(snap); fut = []; } snap = null; afterChange(); };
	});
	$$("#panel [data-b]").forEach(inp => inp.onchange = () => { pushHist(); ins[inp.dataset.b] = inp.checked; afterChange(); });
	const dk = $("#iDuck"); if (dk) dk.onchange = () => { S.звук.музыка_тише_под_голос = dk.checked; saveSettings(); };
	const now = $("#iNow"); if (now) now.onclick = () => { pushHist(); ins.start = Math.floor(P.t * 100) / 100; afterChange(); };
	$("#iDel").onclick = delSel;
}
function bindPhone() {
	const cv = $("#ph");
	const toC = e => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * 1080, y: (e.clientY - r.top) / r.height * 1920 }; };
	const hitAt = p => {
		const t = [...textBoxes].reverse().find(b => p.x >= b.bx - 20 && p.x <= b.bx + b.bw + 20 && p.y >= b.by - 20 && p.y <= b.by + b.bh + 20);
		if (t) return { obj: t.x, type: "text" };
		const b = [...insBoxes].reverse().find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
		return b ? { obj: b.ins, type: "ins" } : null;
	};
	cv.onpointerdown = e => {
		const p = toC(e), hit = hitAt(p);
		if (!hit) return toggle();
		selectOnly({ type: hit.type, id: hit.obj.id }); panel = "props"; renderPanelTabs(); renderPanel(); paintSel();
		const x0 = hit.obj.x, y0 = hit.obj.y, snap = JSON.stringify(ED); cv.setPointerCapture(e.pointerId);
		cv.onpointermove = m => { const q = toC(m); hit.obj.x = Math.round(x0 + q.x - p.x); hit.obj.y = Math.round(y0 + q.y - p.y); };
		cv.onpointerup = () => { cv.onpointermove = null; hist.push(snap); fut = []; saveEdit(); };
	};
	cv.onwheel = e => {
		const hit = hitAt(toC(e)); if (!hit) return; e.preventDefault();
		if (hit.type === "text") hit.obj.size = clamp(Math.round(hit.obj.size * (e.deltaY < 0 ? 1.06 : 0.94)), 30, 220);
		else hit.obj.w = clamp(Math.round(hit.obj.w * (e.deltaY < 0 ? 1.08 : 0.93)), 80, 1080);
		saveEdit();
	};
}

// ================================================================== вставки (поиск)
let insKind = "sound", lastResults = [], previewAudio = null;
const QUICK = {
	sound: ["bruh", "vine boom", "wow", "fail", "скример", "ахаха", "сюрприз", "ding", "emotional damage", "minecraft oof"],
	image: ["shock", "cat meme", "clown", "skull", "thinking", "suspicious", "emotional damage", "minecraft"],
	video: ["wait what meme", "fail meme", "мем ахахах", "sad violin meme", "to be continued", "minecraft meme"],
	music: ["phonk", "lofi", "epic", "funny", "chill", "action"], local: [],
};
const KIND_NAMES = { sound: "🔊 Звуки", image: "🖼 GIF", video: "🎬 Мем-видео", music: "🎵 Музыка", local: "📁 Мои" };
function viewInsPanel(box) {
	box.innerHTML = `<div class="row"><input id="iq" type="text" placeholder="${insKind === "local" ? "Фильтр по названию" : "Что искать: bruh, shock, phonk…"}"><button class="btn main" id="isearch">Найти</button></div>
		<div class="chips">${QUICK[insKind].map(q => `<span class="chip">${esc(q)}</span>`).join("")}</div>
		<div class="drop" id="idrop" style="padding:6px;font-size:12px">Свой звук / картинку / GIF / видео — перетащи сюда</div>
		<div class="hint" style="margin:6px 0 0">«＋» ставит вставку в точку курсора на таймлайне.</div>
		<div id="ires" class="res"></div>`;
	$$("#libBody .chip").forEach(e => e.onclick = () => { $("#iq").value = e.textContent; doSearch(e.textContent); });
	$("#isearch").onclick = () => doSearch($("#iq").value);
	$("#iq").onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") doSearch($("#iq").value); };
	const idrop = $("#idrop");
	idrop.ondragover = e => { e.preventDefault(); e.stopPropagation(); idrop.classList.add("over"); };
	idrop.ondragleave = () => idrop.classList.remove("over");
	idrop.ondrop = async e => {
		e.preventDefault(); e.stopPropagation(); idrop.classList.remove("over");
		for (const f of e.dataTransfer.files) { const r = await fetch("/api/insert/upload?name=" + encodeURIComponent(f.name), { method: "POST", body: f }).then(r => r.json()); if (r.error) toast(r.error); else addInsert(r); }
	};
	renderResults();
}
async function doSearch(q) {
	if (insKind !== "local" && !q.trim()) return;
	$("#ires").innerHTML = `<div class="hint">Ищу…</div>`;
	const r = await api("/api/search?kind=" + insKind + "&q=" + encodeURIComponent(q));
	lastResults = r.results || [];
	if (insKind === "local" && q.trim()) lastResults = lastResults.filter(x => x.title.toLowerCase().includes(q.toLowerCase()));
	renderResults(r.errors);
}
const pendingIns = {};
function renderResults(errors) {
	const box = $("#ires"); if (!box) return;
	if (!lastResults.length) { box.innerHTML = errors && errors.length ? `<div class="hint" style="color:var(--bad)">${esc(errors.join("; "))}</div>` : (insKind === "image" ? `<div class="hint">Лучшие мем-GIF — из GIPHY/Tenor: бесплатный ключ вставь в настройках «Вставки и ключи».</div>` : ""); return; }
	box.innerHTML = lastResults.map((r, i) => {
		const isA = r.type === "sound" || r.type === "music", th = r.local && r.type === "image" ? fileUrl(r.local) : r.thumb;
		return `<div class="ri"><div class="th" data-i="${i}" style="${th ? `background-image:url('${esc(th)}')` : ""}">${isA ? "▶" : ""}${r.dur ? `<span class="d">${fmt(r.dur)}</span>` : ""}</div>
		<div data-notr class="tt">${esc(r.title || "без названия")}</div><div class="src" title="${esc(r.credit || "")}">${esc(r.src)}${r.credit ? " · " + esc(r.credit) : ""}</div>
		<button class="btn" data-a="${i}">＋ Добавить</button></div>`;
	}).join("") + (errors && errors.length ? `<div class="hint" style="grid-column:1/-1;color:var(--bad)">${esc(errors.join("; "))}</div>` : "");
	$$("#ires .th").forEach(e => e.onclick = () => {
		const r = lastResults[+e.dataset.i];
		if (r.type === "sound" || r.type === "music") { if (previewAudio) previewAudio.pause(); previewAudio = new Audio(r.local ? fileUrl(r.local) : r.preview || r.url); previewAudio.play().catch(() => toast("Не проигрывается")); }
		else if (r.type === "video" && !r.local) window.open(r.url, "_blank");
	});
	$$("#ires [data-a]").forEach(b => b.onclick = async () => {
		const r = lastResults[+b.dataset.a]; b.disabled = true; b.textContent = "Скачиваю…";
		if (!ED) { b.disabled = false; b.textContent = "＋ Добавить"; return toast("Сначала открой монтаж"); }
		const at = P.t, j = await api("/api/insert/fetch", { item: r });
		if (j.state === "готово") { addInsert(j.result, at); b.textContent = "＋ Ещё раз"; b.disabled = false; return; }
		if (j.error) { toast(j.error); b.disabled = false; b.textContent = "＋ Добавить"; return; }
		startJob(j); pendingIns[j.id] = { at, btn: b };
	});
}
function addInsert(d, at) {
	const I = S.вставки, TOP = +S.раскладка.высота_игры;
	pushHist();
	const ins = { id: uid(), kind: d.kind, file: d.file, title: d.title, credit: d.credit || null, audio: d.audio, start: +(at ?? P.t).toFixed(2) };
	if (d.kind === "music") { ED.inserts = (ED.inserts || []).filter(x => x.kind !== "music"); ins.vol = I.громкость_музыки; ins.start = 0; ins.dur = 0; }
	else if (d.kind === "sound") { ins.dur = +Math.min(d.dur || 2, 8).toFixed(2); ins.vol = I.громкость_звука; }
	else if (d.kind === "image") { ins.dur = d.dur && d.dur > 0.3 ? +Math.min(d.dur, 4).toFixed(2) : I.длина_картинки; ins.w = I.размер_картинки; ins.x = 540; ins.y = Math.round(TOP / 2); }
	else { ins.dur = +Math.min(d.dur || 3, 15).toFixed(2); ins.w = 760; ins.x = 540; ins.y = Math.round(TOP / 2); ins.mode = "full"; ins.sound = true; ins.vol = 1; }
	ED.inserts = (ED.inserts || []).concat(ins);
	sel = { type: "ins", id: ins.id };
	afterChange(); toast("Вставка добавлена на " + tc(ins.start));
}

// ================================================================== экспорт
function viewExport(box) {
	const done = EDITS.find(e => e.id === ED.id && e.done);
	const vurl = lastVideo ? fileUrl(lastVideo) + "?v=" + Date.now() : null;
	box.innerHTML = `<div class="exp">
		<div><button class="btn main" id="doFinal" style="width:100%">🎬 Собрать видео 1080×1920</button>
			<div class="bar" id="expBar" style="display:none;margin-top:6px"><i></i></div>
			<div class="hint">Перед сборкой сами распознаются субтитры, если ещё нет. Длина: ${tc(dur())}.</div>
			${vurl ? `<video id="fv" controls playsinline src="${vurl}" style="width:100%;max-height:300px;background:#000;border-radius:10px;margin-top:8px"></video>` : ""}</div>
		<div><div class="title">Подпись для TikTok</div><textarea data-notr id="cap" rows="5">${esc(ED.caption || capText || "")}</textarea>
			<div class="row" style="margin-top:6px"><button class="btn" id="copy">📋 Копировать</button><button class="btn" id="capAuto">Из речи заново</button></div>
			<div class="row" style="margin-top:10px"><button class="btn main" id="toTT" style="flex:1" ${vurl || done ? "" : "disabled"}>📲 TikTok</button><button class="btn main yt" id="toYT" style="flex:1" ${vurl || done ? "" : "disabled"}>▶ YouTube Shorts</button></div>
			<div class="hint">${vurl || done ? "Откроется TikTok Studio / YouTube Studio, файл выделен в папке — перетащи его. Подпись (для YouTube — название с #shorts) уже в буфере: Ctrl+V." : "Сначала собери видео."}</div></div></div>`;
	$("#doFinal").onclick = async () => { pause(); await api("/api/edit/save", { edit: ED }); startJob(await api("/api/edit/render", { id: ED.id })); toast("Собираю видео…"); };
	if (!ED.caption && !capText) api("/api/edit/caption", { id: ED.id }).then(r => { capText = r.caption; if ($("#cap") && !$("#cap").value) $("#cap").value = r.caption; });
	$("#cap").oninput = debounce(() => { ED.caption = $("#cap").value; saveEdit(); }, 500);
	$("#cap").onkeydown = e => e.stopPropagation();
	$("#capAuto").onclick = async () => { ED.caption = null; const r = await api("/api/edit/caption", { id: ED.id }); capText = r.caption; $("#cap").value = r.caption; saveEdit(); };
	$("#copy").onclick = async () => { try { await navigator.clipboard.writeText($("#cap").value); } catch (e) { $("#cap").select(); document.execCommand("copy"); } toast("Подпись скопирована"); };
	$("#toYT").onclick = async () => { const r = await api("/api/edit/publish", { target: "youtube", id: ED.id, caption: $("#cap").value }); if (r.error) toast(r.error); else toast("Открываю YouTube — название с #shorts в буфере"); };
	$("#toTT").onclick = async () => { const r = await api("/api/edit/publish", { target: "tiktok", id: ED.id, caption: $("#cap").value }); if (r.error) toast(r.error); else toast("Открываю TikTok Studio — подпись в буфере"); };
	renderJobs();
}

// ================================================================== автонарезка
let AC_PRE = {}, AC_RES = null;
function openAutocut(pre) { pause(); stopLoop && stopLoop(); AC_PRE = pre || {}; AC_RES = null; mode = "autocut"; renderMain(); }
function viewAutocut(m) {
	const A = S.автонарезка || {}, sw = (id, label, on) => `<label class="sw" style="margin:0;gap:6px"><span>${label}</span><input type="checkbox" id="${id}" ${on ? "checked" : ""}></label>`;
	m.innerHTML = `<div class="wiz" style="max-width:720px">
		<div class="row" style="margin-bottom:10px"><div class="logo mc" style="padding:0;font-size:18px;flex:1">⚡ АВТОНАРЕЗКА</div><button class="btn" id="acBack">← назад</button></div>
		<div class="hint" style="margin-top:0">Cutfox сам найдёт лучшие моменты в записи стрима или длинном видео и сделает из каждого шортс: вырежет паузы, сделает субтитры и зумы.</div>
		<div class="card">
			<div class="f"><label>Ссылка на запись стрима или видео</label><input id="acUrl" type="text" placeholder="twitch.tv/videos/… или youtube.com/watch?v=…" value="${esc(AC_PRE.url || "")}"></div>
			<div class="f"><label>…или видео из «Медиа»</label><select id="acSrc"><option value="">—</option>${SOURCES.map(c => `<option value="${esc(c.name)}" ${c.name === AC_PRE.src ? "selected" : ""}>${esc(c.name.replace(/\.[^.]+$/, ""))} · ${tc(c.dur || 0)}</option>`).join("")}</select></div>
			<div class="f"><label>Сколько шортсов<em id="acNv">${A.сколько || 6}</em></label><input type="range" id="acN" min="1" max="15" step="1" value="${A.сколько || 6}"></div>
			<div class="f"><label>Длина шортса, с<em id="acLv">${A.длина || 35}</em></label><input type="range" id="acL" min="15" max="90" step="5" value="${A.длина || 35}"></div>
			<div class="lsec">Как искать моменты</div>
			<div class="row" style="flex-wrap:wrap;gap:14px">${sw("acChat", "💬 по чату", A.чат !== false)}${sw("acLoud", "🔊 по громкости", A.громкость !== false)}${sw("acWords", "🗣 по словам (долго)", A.слова)}${sw("acClips", "🎬 по клипам", A.клипы)}</div>
			<div class="lsec">Что получить</div>
			<label class="sw"><span>Сразу собрать видео (иначе — только монтажи, проверишь и соберёшь сам)</span><input type="checkbox" id="acRender" ${A.собирать ? "checked" : ""}></label>
			<button class="btn main" id="acGo" style="width:100%;margin-top:10px">⚡ Нарезать</button>
			<div class="hint">Чат и клипы работают только для записей Twitch. Скачиваются только нужные куски, не весь стрим.</div>
		</div><div id="acRes" style="margin-top:12px"></div></div>`;
	$("#acBack").onclick = () => { mode = ED ? "edit" : "empty"; renderMain(); };
	$("#acN").oninput = e => $("#acNv").textContent = e.target.value; $("#acL").oninput = e => $("#acLv").textContent = e.target.value;
	$("#acUrl").oninput = () => { if ($("#acUrl").value.trim()) $("#acSrc").value = ""; };
	$("#acSrc").onchange = () => { if ($("#acSrc").value) $("#acUrl").value = ""; };
	m.querySelectorAll("input[type=text]").forEach(i => i.onkeydown = e => e.stopPropagation());
	$("#acGo").onclick = async () => {
		const url = $("#acUrl").value.trim(), src = $("#acSrc").value;
		if (!url && !src) return toast("Вставь ссылку или выбери видео");
		const body = { url, src, count: +$("#acN").value, length: +$("#acL").value, chat: $("#acChat").checked, loud: $("#acLoud").checked, words: $("#acWords").checked, clips: $("#acClips").checked, render: $("#acRender").checked };
		S.автонарезка = { сколько: body.count, длина: body.length, собирать: body.render, чат: body.chat, громкость: body.loud, слова: body.words, клипы: body.clips };
		const j = await api("/api/autocut", body); if (j.error) return toast(j.error);
		startJob(j); $("#acRes").innerHTML = `<div class="hint">Нарезаю… Прогресс — в «задачах» вверху. Можно закрыть это окно и работать дальше.</div>`;
	};
	if (AC_RES) drawAcRes();
}
function drawAcRes() {
	const box = $("#acRes"); if (!box || !AC_RES) return;
	const ids = AC_RES.edits || [], byId = Object.fromEntries(EDITS.map(e => [e.id, e]));
	box.innerHTML = `<div class="card"><div class="title">Готово: ${ids.length} шортсов</div>${ids.map(id => { const e = byId[id] || { name: id }; return `<div class="mo"><span data-notr>${esc(e.name)}</span><b>${tc(e.dur || 0)}</b><button class="btn sm" data-open="${id}">Открыть</button></div>`; }).join("")}
		${(AC_RES.videos || []).length ? `<button class="btn main" id="acOut" style="margin-top:8px">📂 Открыть папку с видео</button>` : ""}</div>`;
	box.querySelectorAll("[data-open]").forEach(b => b.onclick = () => openEdit(b.dataset.open));
	const o = $("#acOut"); if (o) o.onclick = () => api("/api/open", { folder: "exports" });
}

// ================================================================== раскладка
function viewLayout(m) {
	const src = ED && ED.clips.length ? ED.clips[0].src : (SOURCES[0] || {}).name;
	if (!src) { mode = ED ? "edit" : "empty"; return renderMain(); }
	const file = ED && SRC[src] ? SRC[src].file : (SOURCES.find(s => s.name === src) || {}).src;
	m.innerHTML = `<div class="layoutv"><div>
		<div class="row" style="margin-bottom:8px"><button class="btn main" id="lDone">✓ Готово</button><div class="title" style="margin:0 0 0 8px">Двигай рамки: <b style="color:var(--acc2)">игра</b> и <b style="color:var(--gold)">камера</b>. Уголок — размер.</div></div>
		<div class="srcwrap" id="sw"><video id="lsrc" src="${fileUrl(file)}" preload="auto" playsinline muted></video>
			<div class="rect g" id="rg"><span>ИГРА</span><div class="h"></div></div><div class="rect a" id="ra"><span>КАМЕРА</span><div class="h"></div></div></div>
		<div class="ctrl"><button class="btn" id="lpp">▶</button><input type="range" id="lseek" min="0" max="1000" value="0"></div>
		<div class="row" style="margin-top:8px"><button class="btn main" id="findCam">🎯 Найти камеру автоматически</button><button class="btn" id="resetL">Вернуть рамки по умолчанию</button></div>
	</div><div class="phone" style="width:300px"><canvas id="lph" width="540" height="960" style="width:100%"></canvas></div></div>`;
	const v = $("#lsrc");
	v.addEventListener("loadeddata", () => { v.currentTime = Math.min(1, v.duration / 3); placeRects(); });
	window.onresize = placeRects;
	$("#lDone").onclick = () => { mode = ED ? "edit" : "empty"; renderMain(); dirty = true; };
	$("#lpp").onclick = () => v.paused ? v.play() : v.pause();
	$("#lseek").oninput = e => v.currentTime = e.target.value / 1000 * (v.duration || 0);
	$("#resetL").onclick = () => { S.раскладка.игра = { ...DEF.раскладка.игра }; S.раскладка.аватар = { ...DEF.раскладка.аватар }; placeRects(); saveSettings(); };
	dragRect($("#rg"), "игра"); dragRect($("#ra"), "аватар");
	$("#findCam").onclick = async () => { startJob(await api("/api/camera/find", { src })); toast("Ищу камеру на кадре…"); };
	const loop = () => { if (mode !== "layout") return; drawPhone($("#lph"), v, 0); if (v.duration) $("#lseek").value = v.currentTime / v.duration * 1000; requestAnimationFrame(loop); };
	loop();
}
function placeRects() {
	const sw = $("#sw"); if (!sw) return;
	const W = sw.clientWidth, H = sw.clientHeight;
	for (const [id, key] of [["#rg", "игра"], ["#ra", "аватар"]]) { const r = S.раскладка[key], e = $(id); Object.assign(e.style, { left: r.x * W + "px", top: r.y * H + "px", width: r.w * W + "px", height: r.h * H + "px" }); }
}
function dragRect(el, key) {
	el.onpointerdown = e => {
		e.preventDefault(); el.setPointerCapture(e.pointerId);
		const sw = $("#sw"), W = sw.clientWidth, H = sw.clientHeight, r0 = { ...S.раскладка[key] }, x0 = e.clientX, y0 = e.clientY, resize = e.target.classList.contains("h");
		el.onpointermove = m => {
			const dx = (m.clientX - x0) / W, dy = (m.clientY - y0) / H, r = S.раскладка[key];
			if (resize) { r.w = clamp(r0.w + dx, .05, 1 - r0.x); r.h = clamp(r0.h + dy, .05, 1 - r0.y); } else { r.x = clamp(r0.x + dx, 0, 1 - r0.w); r.y = clamp(r0.y + dy, 0, 1 - r0.h); }
			for (const k of ["x", "y", "w", "h"]) r[k] = Math.round(r[k] * 1000) / 1000; placeRects();
		};
		el.onpointerup = () => { el.onpointermove = null; saveSettings(); };
	};
}

// ================================================================== клавиши
document.addEventListener("keydown", e => {
	if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && e.key !== "Escape") return;
	if (mode !== "edit" || !ED) return;
	const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
	if (e.code === "Space") { e.preventDefault(); toggle(); }
	else if (ctrl && (k === "z" || k === "я") && !e.shiftKey) { e.preventDefault(); undo(); }
	else if (ctrl && (k === "y" || k === "н" || ((k === "z" || k === "я") && e.shiftKey))) { e.preventDefault(); redo(); }
	else if (!ctrl && (k === "s" || k === "ы")) { e.preventDefault(); split(); }
	else if (!ctrl && (k === "f" || k === "а")) { e.preventDefault(); freezeHere(); }
	else if (!ctrl && (k === "t" || k === "е")) { e.preventDefault(); addText(); }
	else if (k === "escape" && $("#drawer").classList.contains("on")) { $("#drawer").classList.remove("on"); }
	else if (!ctrl && (k === "m" || k === "ь")) { e.preventDefault(); addMark(); }
	else if (!ctrl && (k === "[" || k === "х")) { e.preventDefault(); jumpMark(-1); }
	else if (!ctrl && (k === "]" || k === "ъ")) { e.preventDefault(); jumpMark(1); }
	else if (ctrl && (k === "c" || k === "с")) { e.preventDefault(); copySel(); }
	else if (ctrl && (k === "v" || k === "м")) { e.preventDefault(); pasteSel(); }
	else if (ctrl && (k === "d" || k === "в")) { e.preventDefault(); dupSel(); }
	else if (ctrl && (k === "a" || k === "ф")) { e.preventDefault(); msel = new Set(ED.clips.map(c => "clip:" + c.id)); sel = ED.clips[0] ? { type: "clip", id: ED.clips[0].id } : null; paintSel(); renderPanel(); }
	else if (k === "delete" || k === "backspace") { e.preventDefault(); delSel(); }
	else if (k === "arrowleft") { e.preventDefault(); pause(); seek(P.t - (e.shiftKey ? 1 : 1 / 30)); }
	else if (k === "arrowright") { e.preventDefault(); pause(); seek(P.t + (e.shiftKey ? 1 : 1 / 30)); }
	else if (k === "home") { seek(0); } else if (k === "end") { seek(dur()); }
	else if (k === "=" || k === "+") setZoom(pxps * 1.3); else if (k === "-") setZoom(pxps / 1.3);
	else if (k === "escape") { selectOnly(null); paintSel(); renderPanel(); }
});

// ================================================================== ссылки и файлы
const isVod = u => /twitch\.tv\/videos\/|twitch\.tv\/[^/]+\/v\/|youtube\.com\/(watch|live)|youtu\.be\//i.test(u);
let dropBound = false;
function bindAdd() {
	$("#addLink").onclick = async () => {
		const url = $("#link").value.trim(); if (!url) return; $("#link").value = "";
		if (isVod(url)) { openStreamView(url); return; }
		startJob(await api("/api/link", { url })); toast("Скачиваю клип…");
	};
	$("#link").onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") $("#addLink").click(); };
	$("#openStream").onclick = () => openStreamView("");
	if (dropBound) return; dropBound = true;
	["dragenter", "dragover"].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
	document.addEventListener("drop", async e => {
		e.preventDefault();
		for (const f of e.dataTransfer.files) {
			toast("Загружаю " + f.name + "…");
			const r = await fetch("/api/upload?name=" + encodeURIComponent(f.name), { method: "POST", body: f }).then(r => r.json());
			if (r.error) toast(r.error); else { await refresh(true); toast("Исходник добавлен — нажми «Новый монтаж» или «＋ в монтаж»"); }
		}
	});
}

