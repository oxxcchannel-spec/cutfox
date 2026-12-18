const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let S = null, DEF = null, SOURCES = [], EDITS = [], jobs = {}, STATE = {};
let ED = null, SRC = {}, TW = [], CH = [], sel = null, mode = "empty", panel = "props";
let msel = new Set(), clip = null;  // msel: «тип:id» выделенных; clip: буфер Ctrl+C
const keyOf = x => x.type + ":" + x.id;
function selectOnly(x) { sel = x; msel = new Set(x ? [keyOf(x)] : []); if (window.TL) TL.needStatic = true; }
function selectToggle(x) { const k = keyOf(x); if (msel.has(k)) { msel.delete(k); if (sel && keyOf(sel) === k) sel = null; } else { msel.add(k); sel = x; } }
const isSelK = (type, id) => msel.has(type + ":" + id);
function selItems(type) { return [...msel].filter(k => k.startsWith(type + ":")).map(k => k.slice(type.length + 1)); }
const P = { t: 0, playing: false, cur: null, rate: 1 };
let hist = [], fut = [];
const api = async (u, body) => { const r = await fetch(u, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-Cutfox": "1" }, body: JSON.stringify(body) } : {}); return r.json(); };
const upload = (u, f) => fetch(u, { method: "POST", headers: { "X-Cutfox": "1" }, body: f }).then(r => r.json());
const toast = t => { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 2600); };
const flashSaved = () => { const e = $("#saved"); if (!e) return; e.classList.add("on"); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove("on"), 1200); };
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = t => t == null ? "" : (Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0"));
const tc = t => { t = Math.max(0, t || 0); return Math.floor(t / 60) + ":" + (t % 60).toFixed(1).padStart(4, "0"); };
const fileUrl = rel => "/file/" + String(rel).replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/");
const uid = () => Math.random().toString(36).slice(2, 10);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
const FMT = { "9:16": [1080, 1920], "1:1": [1080, 1080], "4:5": [1080, 1350], "16:9": [1920, 1080] };
const fmtWH = () => FMT[(ED && ED.format) || (S && S.общее.формат) || "9:16"] || FMT["9:16"];
let FXCAT = {}, FXLIST = [], TRANS_X = [], TRANS_P = [], TEXT_IN = [], TEXT_OUT = [], VOICES = ["нет"], FILTERS = ["нет"], PROFILES = {};

// ================================================================== состояние
async function refresh(keep) {
	const st = await api("/api/state"); STATE = st;
	const ed = await api("/api/edits");
	SOURCES = st.clips; EDITS = ed.edits; DEF = st.defaults;
	FXLIST = st.fx || []; FXCAT = Object.fromEntries(FXLIST.map(f => [f.id, f])); TRANS_X = (st.trans || {}).xfade || []; TRANS_P = (st.trans || {}).punch || [];
	TEXT_IN = st.text_in || []; TEXT_OUT = st.text_out || []; VOICES = st.voices || VOICES; FILTERS = st.filters || FILTERS; PROFILES = st.profiles || {};
	if (!keep || !S) {
		S = st.settings;
		for (const k in st.defaults) if (S[k] == null) S[k] = JSON.parse(JSON.stringify(st.defaults[k]));
		for (const k in st.defaults) if (typeof st.defaults[k] === "object" && !Array.isArray(st.defaults[k])) for (const kk in st.defaults[k]) if (S[k][kk] == null) S[k][kk] = st.defaults[k][kk];
		try { buildSettings(st); } catch (e) { console.error(e); }
	}
	for (const j of st.jobs) if (!jobs[j.id]) jobs[j.id] = j;
	renderSide(); renderJobs();
	if (mode === "empty" && !keep) renderMain();
}
let libTab = "media", lastSrcJSON = "";
const LIBT = [["media", "🎞 Медиа"], ["fx", "✨ Эффекты"], ["trans", "◆ Переходы"], ["text", "T Текст"], ["sound", "🔊 Звуки"], ["music", "🎵 Музыка"], ["image", "🖼 ГИФ"], ["video", "🎬 Мемы"], ["local", "📁 Мои"], ["tpl", "🧩 Шаблоны"]];
function renderSide() { renderHeader(); const js = JSON.stringify(SOURCES.map(s => [s.name, s.dur, s.thumb, s.proxy])); if (libTab === "media" && js !== lastSrcJSON) { lastSrcJSON = js; renderLibrary(); } }
function renderHeader() {
	const s = $("#edSel");
	s.innerHTML = `<option value="">${EDITS.length ? "— выбери монтаж —" : "— монтажей пока нет —"}</option>` + EDITS.map(e => `<option value="${e.id}" ${ED && ED.id === e.id ? "selected" : ""}>✂ ${esc(e.name)} · ${tc(e.dur)}${e.done ? " ✓" : ""}</option>`).join("");
	$("#edDel").style.display = ED ? "" : "none";
	const f = $("#fmtSel"); f.style.display = ED ? "" : "none"; if (ED) f.value = ED.format || "9:16";
}
const dragData = (el, d) => { el.draggable = true; el.ondragstart = e => { e.dataTransfer.setData("application/x-cutfox", JSON.stringify(d)); e.dataTransfer.effectAllowed = "copy"; }; };
function renderLibrary() {
	$("#ltabs").innerHTML = LIBT.map(([k, n]) => `<div class="ltab ${k === libTab ? "on" : ""}" data-k="${k}">${n}</div>`).join("");
	$$("#ltabs .ltab").forEach(t => t.onclick = () => { libTab = t.dataset.k; lastResults = []; renderLibrary(); if (libTab === "local") doSearch(""); });
	const box = $("#libBody");
	if (libTab === "media") return viewMedia(box);
	if (["sound", "music", "image", "video", "local"].includes(libTab)) { insKind = libTab; return viewInsPanel(box); }
	if (libTab === "text") return viewTextPresets(box);
	if (libTab === "trans") return viewTransLib(box);
	if (libTab === "fx") return viewFxLib(box);
	if (libTab === "tpl") return viewProfiles(box);
}
function viewMedia(box) {
	box.innerHTML = `<div class="row"><input id="link" type="text" placeholder="Ссылка на клип, видео или запись стрима"><button class="btn main" id="addLink">＋</button></div>
		<div class="row" style="margin-top:6px"><button class="btn" style="flex:1" id="openStream">🎥 Клип из записи стрима</button><button class="btn" id="openOut" title="Папка с готовыми видео">📂</button></div>
		<button class="btn" style="width:100%;margin-top:6px" id="pickFiles">📂 Открыть видео с компьютера</button>
		<button class="btn main" style="width:100%;margin-top:6px" id="openAC">⚡ Автонарезка: длинное видео → шортсы</button>
		<div class="hint" style="margin-top:6px">Перетащи карточку на таймлайн: на <b>V1</b> — основной кусок, на <b>V2+</b> — картинка в картинке. <b>＋</b> — в конец монтажа.</div>
		<div class="mgrid">${SOURCES.map(c => {
			const th = c.thumb ? `background-image:url('${fileUrl(c.thumb)}');background-size:${c.cols * 100}% auto;background-position:0 0` : "";
			return `<div class="mcard" data-s="${esc(c.name)}"><div class="mt" style="${th}" title="Перетащи на таймлайн"><button class="add" data-add>＋</button>${c.dur ? `<span class="d">${tc(c.dur)}</span>` : ""}${c.proxy ? `<span class="px" title="Есть лёгкая копия для плавного просмотра">⚡</span>` : ""}</div>
			<div data-notr class="mn">${esc(c.name.replace(/\.[^.]+$/, ""))}</div><div class="mb2"><button class="btn" data-new>Новый монтаж</button>${c.dur > 90 ? `<button class="btn" data-ac title="Автонарезка этого видео">⚡</button>` : ""}<button class="btn" data-rm title="Убрать из «Медиа»">🗑</button></div></div>`; }).join("") || `<div class="hint">Пока пусто.</div>`}</div>`;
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
		const name = el.dataset.s; dragData(el, { kind: "src", name });
		const mk = async () => { const r = await api("/api/edit/new", { src: name }); if (r.state === "готово") { await refresh(true); openEdit(r.result); } else { startJob(r); toast("Готовлю видео…"); } };
		el.querySelector("[data-new]").onclick = mk;
		el.querySelector("[data-add]").onclick = e => { e.stopPropagation(); ED ? addSourceToEdit(name) : mk(); };
		el.querySelector("[data-rm]").onclick = async e => { e.stopPropagation(); if (!confirm(`Убрать «${name}» из «Медиа»? Файл попадёт в корзину Cutfox.`)) return; await api("/api/source/delete", { src: name }); refresh(true); };
		el.querySelector(".mt").ondblclick = () => ED ? addSourceToEdit(name) : mk();
	});
}
const TPRESETS = [
	["Обычный", { color: "#FFFFFF", size: 90, anim: "выпрыгивание" }],
	["Жёлтый", { color: "#FFD43B", size: 100, anim: "выпрыгивание" }],
	["На плашке", { color: "#FFFFFF", bg: "#000000", size: 80, anim: "наплыв" }],
	["Фиолетовая плашка", { color: "#FFFFFF", bg: "#8A2BE2", size: 80, anim: "выезд слева" }],
	["Неон", { color: "#F3E5FF", size: 110, glow: true, glow_color: "#B46CFF", anim: "размытие" }],
	["3D объём", { color: "#FFD43B", size: 120, d3: true, d3_color: "#8A2BE2", anim: "переворот 3D" }],
	["Красный крик", { color: "#FF3B3B", size: 130, family: "Rubik Mono One", anim: "дрожь" }],
	["Печатная машинка", { color: "#FFFFFF", size: 70, anim: "печать" }],
	["По словам", { color: "#FFFFFF", size: 90, anim: "по словам" }],
	["Глитч", { color: "#FFFFFF", size: 110, family: "Rubik Glitch", anim: "глитч" }],
	["Качание 3D", { color: "#FFFFFF", size: 100, anim: "качание 3D" }],
	["Волна", { color: "#7DF9FF", size: 100, anim: "волна" }],
	["Заголовок сверху", { color: "#FFFFFF", bg: "#000000", size: 70, anim: "выезд сверху", yk: 0.08 }],
	["Подпись снизу", { color: "#FFFFFF", bg: "#000000", size: 60, anim: "наплыв", yk: 0.8 }],
];
function viewTextPresets(box) {
	box.innerHTML = `<div class="hint" style="margin-top:0">Клик — текст в точку курсора, или перетащи на дорожку V2+. Двигай текст мышкой прямо на экране, колёсико — размер.</div>
		<div class="pgrid">${TPRESETS.map(([n, p], i) => `<div class="pbtn" data-i="${i}"><b style="font-family:'${p.family || S.субтитры.шрифт}';color:${p.color};${p.bg ? `background:${p.bg};padding:0 4px;border-radius:4px` : p.glow ? `text-shadow:0 0 8px ${p.glow_color}` : p.d3 ? `text-shadow:3px 3px 0 ${p.d3_color}` : "text-shadow:2px 2px 0 #000"}">Аа</b>${n}</div>`).join("")}</div>`;
	$$("#libBody .pbtn").forEach(b => { const p = TPRESETS[+b.dataset.i][1]; dragData(b, { kind: "text", pre: p }); b.onclick = () => { if (!ED) return toast("Сначала открой монтаж"); addText(p); }; });
}
function viewTransLib(box) {
	const ic = { "вспышка": "⚡", "затемнение": "◐", "зум": "🔍", "глитч": "▦", "свайп": "≋", "вращение": "↻", "тряска": "〰", "засвет": "☀", "переворот 3D": "⟲", "пиксели удар": "▩" };
	box.innerHTML = `<div class="hint" style="margin-top:0">Перетащи на стык ◇ двух кусков на V1 или выбери стык/кусок и нажми. Shift+клик — на все стыки.</div>
		<div class="lsec">Наплыв — кадры смешиваются (как в Премьере)</div>
		<div class="pgrid">${TRANS_X.map(t => `<div class="pbtn" data-t="${esc(t)}"><b>⧉</b>${esc(t)}</div>`).join("")}</div>
		<div class="lsec">Удар — эффект прямо на стыке</div>
		<div class="pgrid">${TRANS_P.map(t => `<div class="pbtn" data-t="${esc(t)}"><b>${ic[t] || "◆"}</b>${esc(t)}</div>`).join("")}</div>
		<div class="row" style="margin-top:8px"><button class="btn" id="trRnd">🎲 Случайные на все стыки</button><button class="btn" id="trNone">Убрать все</button></div>`;
	$$("#libBody .pbtn").forEach(b => { dragData(b, { kind: "trans", type: b.dataset.t }); b.onclick = e => applyTrans(b.dataset.t, e.shiftKey); });
	$("#trRnd").onclick = () => { if (!ED) return; pushHist(); const all = TRANS_X.concat(TRANS_P); joinsJS().forEach(([i]) => { const ty = all[Math.floor(Math.random() * all.length)]; ED.clips[i].trans = { type: ty, dur: TRANS_X.includes(ty) ? 0.5 : 0.3 }; }); afterChange(); };
	$("#trNone").onclick = () => { if (!ED) return; pushHist(); ED.clips.forEach(c => c.trans = null); afterChange(); };
}
function applyTrans(ty, all) {
	if (!ED) return toast("Сначала открой монтаж");
	const js = joinsJS(); if (!js.length) return toast("Нужно два куска встык на V1");
	pushHist();
	let targets = all ? js.map(([i]) => ED.clips[i]) : js.map(([i]) => ED.clips[i]).filter(c => isSelK("trans", c.id) || isSelK("clip", c.id));
	if (!targets.length) { const j = js.slice().sort((a, b) => Math.abs(a[1] - P.t) - Math.abs(b[1] - P.t))[0]; targets = [ED.clips[j[0]]]; }
	targets.forEach(c => c.trans = { type: ty, dur: (c.trans && c.trans.dur) || (TRANS_X.includes(ty) ? 0.5 : 0.3) }); afterChange(); toast(`Переход «${ty}»: ${targets.length} шт.`);
}
function viewFxLib(box) {
	const cats = [...new Set(FXLIST.map(f => f.cat))];
	box.innerHTML = `<div class="hint" style="margin-top:0">Клик — к выделенным кускам V1 (или к куску под курсором). Перетащи на кусок — добавить ему, на пустую дорожку V2+ — <b>слой-эффект</b> на время (как корректирующий слой в Премьере).</div>
		${cats.map(c => `<div class="lsec">${esc(c)}</div><div class="pgrid">${FXLIST.filter(f => f.cat === c).map(f => `<div class="pbtn fxb" data-fx="${f.id}"><b class="fxi" style="${fxIconCss(f.id)}"></b>${esc(f.name)}</div>`).join("")}</div>`).join("")}
		<div class="lsec">Голос</div><div class="pgrid">${VOICES.map(v => `<div class="pbtn" data-voice="${esc(v)}"><b>🎙</b>${esc(v)}</div>`).join("")}</div>
		<div class="hint">Точный вид эффекта — кнопка «◎ Точный кадр» под видео (собирается как в готовом ролике).</div>`;
	$$("#libBody [data-fx]").forEach(b => { dragData(b, { kind: "fx", id: b.dataset.fx }); b.onclick = e => applyFx(b.dataset.fx, e.shiftKey); });
	$$("#libBody [data-voice]").forEach(b => b.onclick = e => { if (!ED) return; const l = e.shiftKey ? ED.clips : selClips(); if (!l.length) return; pushHist(); l.forEach(c => c.voice = b.dataset.voice); afterChange(); toast(`Голос «${b.dataset.voice}» → ${l.length}`); });
}
function fxIconCss(id) { const f = FXPREV[id]; return f && f.css ? `filter:${f.css}` : ""; }
function applyFx(id, all) {
	if (!ED) return toast("Сначала открой монтаж");
	const lay = selected().filter(x => x.type === "fx");
	if (lay.length) { pushHist(); lay.forEach(x => (x.o.fx = x.o.fx || []).push({ id, k: (FXCAT[id].p || {}).k ?? 0.7 })); afterChange(); return toast("Эффект добавлен в слой"); }
	const l = all ? ED.clips : selClips(); if (!l.length) return addFxLayer(id, P.t);
	pushHist(); l.forEach(c => (c.fx = c.fx || []).push(Object.assign({ id }, FXCAT[id].p || {}))); afterChange(); toast(`«${FXCAT[id].name}» → ${l.length} кусков`);
}
function viewProfiles(box) {
	box.innerHTML = `<div class="hint" style="margin-top:0">Шаблон под твой контент: раскладка, субтитры, зумы, паузы, стартовые эффекты. Потом всё можно поменять.</div>
		<div class="plist">${Object.entries(PROFILES).map(([id, p]) => `<div class="prof ${S.общее.профиль === id ? "on" : ""}" data-p="${id}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></div>`).join("")}</div>
		<label class="sw" style="margin-top:10px"><span>Применить и к открытому монтажу</span><input type="checkbox" id="pEd" checked></label>`;
	$$("#libBody .prof").forEach(el => el.onclick = async () => {
		const r = await api("/api/profile/apply", { id: el.dataset.p, edit: ED && $("#pEd").checked ? (await saveNow(), ED.id) : null });
		S = r.settings; buildSettings(STATE); if (r.edit) { pushHist(); ED = r.edit; afterChange(false); }
		renderLibrary(); dirty = true; toast("Шаблон: " + PROFILES[el.dataset.p].name);
	});
}

// ================================================================== задачи
function startJob(j) { if (!j || !j.id) { if (j && j.error) toast(j.error); return; } jobs[j.id] = j; renderJobs(); poll(j.id); }
async function poll(id) {
	const j = await api("/api/job?id=" + id);
	jobs[id] = j; renderJobs();
	if (j.state === "идёт" || j.state === "ждёт") return setTimeout(() => poll(id), 600);
	if (j.state === "готово") onJobDone(j);
	else if (j.state === "отменено") { toast(`Отменено: ${j.kind}`); const p = pendingIns[j.id]; if (p) { p.btn.disabled = false; p.btn.textContent = "＋ Добавить"; delete pendingIns[j.id]; } if (j.kind === "автонарезка" || j.kind === "новый монтаж") refresh(true); }
	else if (j.state === "ошибка") { toast("Ошибка: " + (j.error || "").slice(0, 160)); const p = pendingIns[j.id]; if (p) { p.btn.disabled = false; p.btn.textContent = "＋ Добавить"; delete pendingIns[j.id]; } }
}
function renderJobs() {
	const run = Object.values(jobs).filter(j => j.state === "идёт" || j.state === "ждёт");
	const jb = $("#jobsBtn"); if (jb) { $("#jobsN").textContent = run.length ? run.map(j => j.kind + " " + Math.round((j.progress || 0) * 100) + "%").join(", ") : "задачи"; jb.classList.toggle("main", run.length > 0); }
	const list = Object.values(jobs).sort((a, b) => b.t - a.t).slice(0, 10);
	const live = j => j.state === "идёт" || j.state === "ждёт";
	$("#jobs").innerHTML = (list.length ? `<div class="row" style="justify-content:space-between;margin-bottom:6px"><b style="font-size:12px">Задачи</b><span class="row" style="gap:4px">${run.length ? `<button class="btn sm" data-jstopall>⏹ Остановить все</button>` : ""}<button class="btn sm" data-jclear>Очистить</button></span></div>` : `<div class="hint" style="margin:0">Задач нет</div>`)
		+ list.map(j => `<div class="job ${j.state === "ошибка" ? "err" : ""} ${j.state === "отменено" ? "off" : ""}"><div class="row" style="gap:6px"><span style="flex:1"><b>${esc(j.kind)}</b> · ${esc(j.state)}${live(j) ? " " + Math.round((j.progress || 0) * 100) + "%" : ""}</span>${live(j) ? `<button class="btn sm jx" data-jcancel="${j.id}" title="Остановить задачу">✕</button>` : ""}</div>${j.state === "ошибка" ? `<div>${esc((j.error || "").slice(0, 200))}</div>` : ""}
		<div style="opacity:.8">${esc((j.log || []).slice(-1)[0] || "")}</div>
		${live(j) ? `<div class="bar"><i style="width:${Math.round((j.progress || 0) * 100)}%"></i></div>` : ""}</div>`).join("");
	$$("#jobs [data-jcancel]").forEach(b => b.onpointerdown = async e => { e.stopPropagation(); b.disabled = true; await api("/api/job/cancel", { id: b.dataset.jcancel }); });
	const sa = $("#jobs [data-jstopall]"); if (sa) sa.onpointerdown = async e => { e.stopPropagation(); for (const j of run) await api("/api/job/cancel", { id: j.id }); };
	const cl = $("#jobs [data-jclear]"); if (cl) cl.onpointerdown = async e => { e.stopPropagation(); await api("/api/jobs/clear", {}); for (const k in jobs) if (!live(jobs[k])) delete jobs[k]; renderJobs(); };
	const b = $("#recBtn"); if (b) { const r = Object.values(jobs).find(j => j.kind === "субтитры" && live(j)); b.textContent = r ? `🧠 ${Math.round((r.progress || 0) * 100)}%` : "🧠 Субтитры"; }
	for (const kind of ["сборка", "загрузка"]) { const e = $(kind === "сборка" ? "#expBar" : "#upBar"); if (e) { const r = Object.values(jobs).find(j => j.kind === kind && live(j)); e.style.display = r ? "" : "none"; if (r) e.querySelector("i").style.width = Math.round((r.progress || 0) * 100) + "%"; } }
}
const pendingAdd = {};
async function onJobDone(j) {
	if (j.kind === "ссылка") { toast("Видео скачано"); await refresh(true); return; }
	if (j.kind === "новый монтаж") { const st = await api("/api/state"); S.раскладка = st.settings.раскладка; await refresh(true); openEdit(j.result); return; }
	if (j.kind === "подготовка") { await refresh(true); const p = pendingAdd[j.clip]; if (p) { delete pendingAdd[j.clip]; if (p.t != null) { SRC[j.clip] = await api("/api/source?src=" + encodeURIComponent(j.clip)); placeSource(j.clip, p.t, p.row); } else addSourceToEdit(j.clip); } return; }
	if (j.kind === "прокси") { await refresh(true); if (ED && SRC[j.clip]) { SRC[j.clip] = await api("/api/source?src=" + encodeURIComponent(j.clip)); } return; }
	if (j.kind === "кусок стрима") {
		toast("Кусок вырезан из стрима — он в «Медиа»"); await refresh(true);
		if (j.result && ED && mode === "stream" && $("#toEdit") && $("#toEdit").checked) { pendingAdd[j.result] = {}; startJob(await api("/api/source/prepare", { src: j.result })); }
		return;
	}
	if (j.kind === "автонарезка") {
		const st = await api("/api/state"); S.раскладка = st.settings.раскладка; await refresh(true); const r = j.result || {}; AC_RES = r;
		toast(`Автонарезка готова: ${(r.edits || []).length} шортсов`);
		if (mode === "autocut") drawAcRes(); else if ((r.edits || []).length) openEdit(r.edits[0]);
		return;
	}
	if (j.kind === "камера") { const r = j.result || {}; if (r.settings) S.раскладка = r.settings.раскладка; toast(r.found ? "Камера найдена — рамка выставлена" : "Камеру не нашёл — выставь рамку руками"); if (mode === "layout") placeRects(); dirty = true; return; }
	if (j.kind === "моменты") { if (ST && ST.moJob === j.id) { ST.moments = j.result || []; if (ST.drawMo) ST.drawMo(); toast(`Найдено моментов: ${ST.moments.length}`); } return; }
	if (j.kind === "вставка") { const p = pendingIns[j.id]; delete pendingIns[j.id]; if (j.result && ED) { addInsert(j.result, p ? p.at : undefined, p ? p.track : null); if (p) { p.btn.disabled = false; p.btn.textContent = "＋ Ещё раз"; } } return; }
	if (j.kind === "авто" && ED && j.clip === ED.id) { pushHist(); ED = j.result.edit; await reloadSources(); afterChange(false); toast(j.result.msg); return; }
	if (j.kind === "субтитры" && ED && j.clip === ED.id) { await reloadSources(); afterChange(false); toast("Субтитры готовы"); return; }
	if (j.kind === "сборка" && ED && j.clip === ED.id) { lastVideo = j.result.video; if (!ED.caption) capText = j.result.caption; panel = "export"; renderPanelTabs(); renderPanel(); refresh(true); toast("Видео готово!"); return; }
	if (j.kind === "загрузка") { const r = j.result || {}; const ok = (r.results || []).filter(x => x.ok).length, bad = (r.results || []).filter(x => !x.ok).length; LAST_UP = r; toast(ok ? `Загружено: ${ok}${bad ? `, ошибок: ${bad}` : ""}` : r.saved ? "Сохранено на компьютер" : "Не загрузилось"); if (panel === "export") renderPanel(); return; }
}
let lastVideo = null, capText = null, LAST_UP = null;

// ================================================================== монтаж: открыть / сохранить / история
async function openEdit(id) {
	pause();
	const r = await api("/api/edit?id=" + id);
	if (r.error) return toast(r.error);
	ED = r.edit; normEdit(); SRC = r.sources; lastVideo = r.video; capText = null; LAST_UP = null; selectOnly(null); hist = []; fut = []; P.t = 0; P.cur = null; FRAME.img = null;
	mode = "edit"; renderSide(); renderMain(); if (libTab === "media") renderLibrary(); zoomFit();
}
function normEdit() {
	for (const k of ["clips", "inserts", "zooms", "texts", "fxl", "marks"]) ED[k] = ED[k] || [];
	ED.marks = ED.marks.map(m => typeof m === "number" ? { t: m, name: "" } : m);
	let t = 0; for (const c of ED.clips) { if (c.start == null) c.start = t; t = c.start + clen(c); c.speed = c.speed || 1; }
	ED.clips.sort((a, b) => a.start - b.start);
}
async function reloadSources() {
	const names = [...new Set(ED.clips.map(c => c.src).concat(ED.inserts.filter(x => x.kind === "clip").map(x => x.src)))];
	for (const n of names) SRC[n] = await api("/api/source?src=" + encodeURIComponent(n));
}
async function addSourceToEdit(name) {
	if (!ED) return;
	let s = SRC[name] || await api("/api/source?src=" + encodeURIComponent(name));
	if (!s.ready) { pendingAdd[name] = {}; startJob(await api("/api/source/prepare", { src: name })); toast("Готовлю исходник…"); return; }
	SRC[name] = s; const end = ED.clips.reduce((m, c) => Math.max(m, c.start + clen(c)), 0);
	placeSource(name, end, "V1");
}
const saveEdit = debounce(async () => { await api("/api/edit/save", { edit: ED }); flashSaved(); }, 400);
async function saveNow() { if (ED) { await api("/api/edit/save", { edit: ED }); flashSaved(); } }
function pushHist() { hist.push(JSON.stringify(ED)); if (hist.length > 150) hist.shift(); fut = []; }
function undo() { if (!hist.length) return toast("Нечего отменять"); fut.push(JSON.stringify(ED)); ED = JSON.parse(hist.pop()); afterChange(); toast("Отменено"); }
function redo() { if (!fut.length) return; hist.push(JSON.stringify(ED)); ED = JSON.parse(fut.pop()); afterChange(); toast("Возвращено"); }
function afterChange(save = true) {
	normEdit();
	const ok = new Set([...ED.clips.map(c => "clip:" + c.id), ...ED.clips.map(c => "trans:" + c.id), ...ED.inserts.map(x => "ins:" + x.id), ...(ED.zooms || []).map(x => "zoom:" + x.id), ...ED.texts.map(x => "text:" + x.id), ...ED.fxl.map(x => "fx:" + x.id)]);
	msel = new Set([...msel].filter(k => ok.has(k) || k.startsWith("sub:")));
	if (sel && !msel.has(keyOf(sel))) { const f = [...msel][0]; sel = f ? { type: f.split(":")[0], id: f.slice(f.indexOf(":") + 1) } : null; }
	computeTW(); P.t = clamp(P.t, 0, Math.max(dur(), 0)); if (!P.playing) seek(P.t); dirty = true; FRAME.img = null;
	renderTimeline(); renderPanel(); renderHeader(); if (save) saveEdit();
}

// ================================================================== время таймлайна
const clen = c => c.kind === "freeze" ? (c.hold || 1) : Math.max(0, (c.out - c.in) / (c.speed || 1));
function dur() {
	if (!ED) return 0; let m = 0;
	for (const c of ED.clips) m = Math.max(m, c.start + clen(c));
	for (const x of ED.inserts) if (VK(x)) m = Math.max(m, x.start + (x.dur || 0));
	for (const x of ED.texts.concat(ED.fxl)) m = Math.max(m, x.start + x.dur);
	return m;
}
function clipAt(t) {
	for (let i = 0; i < ED.clips.length; i++) { const c = ED.clips[i]; if (t >= c.start - 1e-4 && t < c.start + clen(c) - 1e-4) return { i, c, T: c.start }; }
	return null;
}
function joinsJS() { const out = []; for (let i = 0; i < ED.clips.length - 1; i++) { const a = ED.clips[i], b = ED.clips[i + 1], B = a.start + clen(a); if (Math.abs(b.start - B) < 1 / 60) out.push([i, B, a.trans]); } return out; }
function computeTW() {
	TW = []; if (!ED) return;
	for (const c of ED.clips) {
		const s = SRC[c.src]; if (!s || !s.words || c.kind === "freeze" || c.reverse || c.off) continue;
		for (const w of s.words) { const mid = (w.s + w.e) / 2; if (mid >= c.in && mid < c.out) TW.push({ ...w, s: c.start + (Math.max(w.s, c.in) - c.in) / c.speed, e: c.start + (Math.min(w.e, c.out) - c.in) / c.speed, src: c.src, so: w.s }); }
	}
	TW.sort((a, b) => a.s - b.s);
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
// ключевые кадры (как в render.py): keys = [[t, v, плавно], …], t — от начала элемента
function kfKeys(o, p) { return ((o.kf || {})[p] || []).slice().sort((a, b) => a[0] - b[0]); }
function kfAt(o, p, t, def) {
	const k = kfKeys(o, p); if (!k.length) return def;
	if (t <= k[0][0]) return k[0][1];
	for (let i = 0; i < k.length - 1; i++) if (t < k[i + 1][0]) { let u = (t - k[i][0]) / Math.max(1e-3, k[i + 1][0] - k[i][0]); if (k[i][2]) u = u * u * (3 - 2 * u); return k[i][1] + (k[i + 1][1] - k[i][1]) * u; }
	return k[k.length - 1][1];
}

// ================================================================== плеер
const VID = {};
function vidFor(src, key) {
	key = key || src;
	if (VID[key]) return VID[key];
	const s = SRC[src]; if (!s) return null;
	const v = document.createElement("video"); v.src = fileUrl(s.proxy || s.file); v.preload = "auto"; v.playsInline = true;
	v.addEventListener("seeked", () => dirty = true); v.addEventListener("loadeddata", () => dirty = true);
	$("#vids").appendChild(v); return VID[key] = v;
}
const clocked = c => c.kind === "freeze" || c.reverse || P.rate < 0;
function srcTime(c, within) { return c.kind === "freeze" ? c.in : c.reverse ? c.out - within * c.speed : c.in + within * c.speed; }
function seek(t) {
	if (!ED) return;
	P.t = clamp(t, 0, Math.max(0, dur())); FRAME.img = null;
	const a = clipAt(P.t); P.cur = a ? a.c.id : null;
	const v = a ? vidFor(a.c.src) : null;
	for (const k in VID) if (VID[k] !== v && !k.startsWith("o:")) VID[k].pause();
	if (a && v) {
		const want = srcTime(a.c, P.t - a.T);
		if (Math.abs(v.currentTime - want) > 0.04) v.currentTime = want;
		v.volume = (a.c.mute || !trackOn("A", 1)) ? 0 : Math.min(1, (a.c.vol ?? 1) * kfAt(a.c, "v", P.t - a.T, 1) * trackVol(1));
		if (P.playing && !clocked(a.c)) { v.playbackRate = a.c.speed * Math.abs(P.rate); v.play().catch(() => {}); } else v.pause();
	}
	lastT = P.t; dirty = true; if (window.TL) TL.needStatic = true;
}
function play() { if (!ED) return; if (P.t >= dur() - 0.05) P.t = 0; P.playing = true; seek(P.t); setPlayBtn(); }
function pause() { P.playing = false; P.rate = 1; for (const k in VID) VID[k].pause(); for (const k in MEDIA) if (MEDIA[k].pause) MEDIA[k].pause(); setPlayBtn(); if (window.TL) TL.needStatic = true; }
function toggle() { P.playing ? pause() : play(); }
function setPlayBtn() { const b = $("#pbtn"); if (b) b.textContent = P.playing ? "❚❚" : "▶"; }
function shuttle(dir) {
	if (dir === 0) return pause();
	if (!P.playing) { P.rate = dir; play(); }
	else if (Math.sign(P.rate) === dir) P.rate = clamp(P.rate * 2, -8, 8);
	else P.rate = dir;
	seek(P.t); toast((P.rate < 0 ? "◀◀ " : "▶▶ ") + Math.abs(P.rate) + "×");
}
const trackOn = (k, n) => { const t = ((ED.tracks || {})[k] || [])[n - 1] || {}; if (k === "V") return !t.hide; if (t.mute) return false; const solo = ((ED.tracks || {}).A || []).map((x, i) => x.solo ? i + 1 : 0).filter(Boolean); return !solo.length || solo.includes(n); };
const trackVol = n => +((((ED.tracks || {}).A || [])[n - 1] || {}).vol ?? 1);
let lastNow = performance.now(), dirty = true;
function tick() {
	const now = performance.now(), dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
	if (mode === "edit" && ED) {
		if (P.playing) {
			const a = clipAt(P.t); let t;
			if (a && !clocked(a.c) && P.cur === a.c.id) {
				const v = vidFor(a.c.src);
				if (v.paused && !v.seeking) v.play().catch(() => {});
				t = a.T + (v.currentTime - a.c.in) / a.c.speed;
				if (v.currentTime >= a.c.out - 0.035 || v.ended) t = a.T + clen(a.c);
				if (t < a.T) t = a.T;
			} else {
				t = P.t + dt * P.rate;
				if (a && clocked(a.c)) { const v = vidFor(a.c.src), w = srcTime(a.c, clamp(t - a.T, 0, clen(a.c))); if (v && Math.abs(v.currentTime - w) > 0.03) v.currentTime = w; }
			}
			if (t >= dur() - 0.001 && P.rate > 0) { P.t = dur(); pause(); }
			else if (t <= 0 && P.rate < 0) { P.t = 0; pause(); }
			else {
				const b = clipAt(t);
				if ((b ? b.c.id : null) !== P.cur) seek(t); else P.t = t;
			}
			if (window.TL) followPlayhead();
		}
		const cv = $("#ph");
		if (cv && (P.playing || dirty)) { dirty = false; drawPhone(cv, P.t); }
		syncMedia(P.t, P.playing);
		const tm = $("#tcode"); if (tm) tm.textContent = fmtTC(P.t, true) + " / " + fmtTC(dur(), true);
		drawTL();
	}
	requestAnimationFrame(tick);
}

// ================================================================== экран (превью кадра)
const CSSF = { "нет": "none", "ярче": "brightness(1.05) contrast(1.15) saturate(1.35)", "драма": "contrast(1.35) saturate(.75) brightness(.92)", "ч/б": "grayscale(1) contrast(1.2)", "тёплый": "sepia(.25) saturate(1.2)", "холодный": "hue-rotate(15deg) saturate(1.05) brightness(1.02)", "VHS": "saturate(1.4) contrast(1.1)" };
// приближения эффектов для превью: css-фильтр + что дорисовать сверху / как сдвинуть кадр
const FXPREV = {
	kino: { css: "contrast(1.12) saturate(1.12) hue-rotate(-6deg) sepia(.12)" }, vivid: { css: "saturate(1.5) contrast(1.08)" }, golden: { css: "sepia(.35) saturate(1.3) brightness(1.04)" },
	cold: { css: "hue-rotate(12deg) saturate(.95) brightness(1.02)" }, night: { css: "brightness(.85) saturate(.65) hue-rotate(20deg)" }, pastel: { css: "saturate(.7) brightness(1.08) contrast(.88)" },
	cyber: { css: "saturate(1.6) hue-rotate(-25deg) contrast(1.1)" }, matrix: { css: "sepia(.4) hue-rotate(60deg) saturate(1.4) contrast(1.15)" }, bw: { css: "grayscale(1) contrast(1.3)" },
	sepia: { css: "sepia(1)" }, duotone: { css: "grayscale(1) sepia(.6) hue-rotate(230deg) saturate(2)" }, thermal: { css: "invert(1) hue-rotate(180deg) saturate(3) contrast(1.4)" },
	negative: { css: "invert(1)" }, posterize: { css: "contrast(1.4) saturate(1.3)" }, exposure: { css: "brightness(1.15)" },
	glow: { glow: true }, soft: { css: "brightness(1.05) contrast(.95)", glow: true }, leak: { leak: true }, flare: { flare: true }, neon: { css: "contrast(1.2) saturate(1.3)" },
	vignette: { vig: true }, strobe: { strobe: true }, pulselight: { pulse: true }, card3d: { card: true }, fisheye: { zoom: 1.2 }, kenburns: { kb: true }, dolly: { dolly: true },
	handheld: { shake: 8 }, quake: { shake: 22 }, spin: { spin: true }, pulse: { beat: true }, mirror: { mirror: true }, kaleido: { kaleido: true }, split3: { split3: true },
	vhs: { css: "saturate(1.4) contrast(1.1)", scan: true, grain: true }, glitch: { glitch: true }, chroma: { chroma: true }, grain: { grain: true },
	oldfilm: { css: "sepia(1) contrast(1.1)", grain: true, vig: true }, nightvision: { css: "grayscale(1) sepia(1) hue-rotate(60deg) saturate(3)", grain: true, vig: true },
	comic: { css: "contrast(1.4) saturate(1.5)" }, pixel: { pixel: true }, blur: { css: "blur(6px)" }, sharp: { css: "contrast(1.08)" }, letterbox: { bars: true }, scan: { scan: true },
	trail: {}, mblur: {}, slowshutter: {},
};
const OFF = document.createElement("canvas"), OFFX = OFF.getContext("2d");
function cheapBlur(ctx, src, sx, sy, sw, sh, dx, dy, dw, dh, dark) {
	OFF.width = Math.max(4, Math.round(dw / 24)); OFF.height = Math.max(4, Math.round(dh / 24));
	OFFX.imageSmoothingEnabled = true; OFFX.drawImage(src, sx, sy, sw, sh, 0, 0, OFF.width, OFF.height);
	ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "low"; ctx.drawImage(OFF, dx, dy, dw, dh);
	if (dark) { ctx.fillStyle = `rgba(0,0,0,${dark})`; ctx.fillRect(dx, dy, dw, dh); }
}
function geomJS(W, H) {
	const L = S.раскладка;
	if (H > W * 1.2) { const top = Math.floor(+L.высота_игры / 1920 * H / 2) * 2; return { TOP: top, BOT: H - top, AVH: Math.min(H - top, +L.высота_аватара / 1920 * H), land: false }; }
	const top = Math.floor(H * 0.58 / 2) * 2; return { TOP: top, BOT: H - top, AVH: H * 0.42, land: W > H };
}
function zoomAt(t, c) {
	if (!ED) return 1;
	let z = 0;
	for (const [, B, tr] of joinsJS()) if (tr && tr.type === "зум") z += 0.35 * Math.max(0, 1 - Math.abs(t - B) / 0.25);
	for (const q of ED.zooms || []) { const a = clamp((t - q.start) / 0.12, 0, 1), b = clamp((q.start + q.dur - t) / 0.3, 0, 1); z += (q.amount ?? S.зумы.сила) * Math.min(a, b); }
	let k = 1 + z + S.зумы.плавный_наезд * (t / Math.max(0.1, dur()));
	if (c) k *= kfAt(c, "s", t - c.start, 100) / 100;
	return k;
}
function shakeAt(t, c) {
	if (!ED) return [0, 0];
	let x = 0, y = 0;
	for (const q of ED.zooms || []) if (q.shake && t >= q.start && t < q.start + 0.35) { const k = (q.start + 0.35 - t) / 0.35 * S.зумы.сила_тряски; x += k * Math.sin(t * 47); y += k * Math.sin(t * 39); }
	if (c) { x -= kfAt(c, "x", t - c.start, 0); y -= kfAt(c, "y", t - c.start, 0); }
	return [x, y];
}
let FRAME = { img: null, t: -1 };
function drawPhone(cv, t) {
	const [W, H] = fmtWH(); const k = Math.min(cv.width / W, cv.height / H);
	const ctx = cv.getContext("2d"); ctx.setTransform(k, 0, 0, k, 0, 0);
	if (FRAME.img && Math.abs(FRAME.t - t) < 0.02 && !P.playing) { ctx.drawImage(FRAME.img, 0, 0, W, H); ctx.fillStyle = "#ffd43b"; ctx.font = `600 ${W * 0.03}px Segoe UI`; ctx.fillText("◎ точный кадр", W * 0.03, H - W * 0.03); return; }
	ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
	if (!ED) return;
	const a = trackOn("V", 1) ? clipAt(t) : null;
	if (a && !a.c.off) {
		const v = vidFor(a.c.src);
		if (v && v.videoWidth) {
			ctx.save();
			const fx = (a.c.fx || []).filter(f => !f.off), css = [CSSF[a.c.filter || "нет"] || "none", ...fx.map(f => (FXPREV[f.id] || {}).css).filter(Boolean), colorCss(a.c.color)].filter(x => x && x !== "none").join(" ") || "none";
			preFx(ctx, fx, t - a.T, W, H, clen(a.c));
			drawLayout(ctx, v, a.c, t, W, H, css);
			ctx.restore();
			postFx(ctx, cv, fx, t - a.T, W, H, clen(a.c));
		}
	}
	// переходы на стыках (приближённо; точный вид — «Точный кадр»)
	for (const [, B, tr] of joinsJS()) {
		if (!tr || !tr.type) continue; const d = Math.abs(t - B), ty = tr.type, D = (tr.dur || 0.5) / 2;
		if (ty === "вспышка" && d < 0.15) { ctx.fillStyle = `rgba(255,255,255,${0.7 * (1 - d / 0.15)})`; ctx.fillRect(0, 0, W, H); }
		else if ((ty === "затемнение" || ty === "через чёрный") && d < D) { ctx.fillStyle = `rgba(0,0,0,${0.9 * (1 - d / D)})`; ctx.fillRect(0, 0, W, H); }
		else if (ty === "через белый" && d < D) { ctx.fillStyle = `rgba(255,255,255,${0.9 * (1 - d / D)})`; ctx.fillRect(0, 0, W, H); }
		else if (ty === "засвет" && d < 0.15) { ctx.fillStyle = `rgba(255,190,120,${0.55 * (1 - d / 0.15)})`; ctx.fillRect(0, 0, W, H); }
		else if (ty === "глитч" && d < 0.12) { ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = .5; ctx.drawImage(cv, 0, 0, cv.width, cv.height, 16, 0, W, H); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over"; }
		else if (TRANS_X.includes(ty) && d < D) { ctx.fillStyle = `rgba(0,0,0,${0.35 * (1 - d / D)})`; ctx.fillRect(0, 0, W, H); }
	}
	drawOverlays(ctx, cv, t, W, H);
	drawTexts(ctx, t, W, H);
	drawBrand(ctx, t, W, H);
	drawSubs(ctx, t, W, H);
	if (ED.io && (t < ED.io[0] || t > ED.io[1])) { ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.fillRect(0, 0, W, H); }
}
function colorCss(cc) { if (!cc) return ""; const f = []; if (cc.яркость) f.push(`brightness(${1 + cc.яркость * 0.6})`); if (cc.контраст) f.push(`contrast(${1 + +cc.контраст})`); if (cc.насыщенность) f.push(`saturate(${1 + +cc.насыщенность})`); if (cc.температура) f.push(`sepia(${Math.max(0, cc.температура) * 0.4}) hue-rotate(${-cc.температура * 12}deg)`); if (cc.оттенок) f.push(`hue-rotate(${cc.оттенок * 20}deg)`); return f.join(" "); }
function preFx(ctx, fx, lt, W, H, L) {
	for (const f of fx) {
		const p = FXPREV[f.id] || {}, k = f.k ?? 0.7;
		if (p.shake) { const a = p.shake * k * (W / 1080); ctx.translate(a * Math.sin(lt * 9.7) * Math.sin(lt * 3.1), a * Math.sin(lt * 7.3 + 1)); }
		if (p.spin) { ctx.translate(W / 2, H / 2); ctx.rotate(0.06 * k * Math.sin(lt * 2)); ctx.scale(1.18, 1.18); ctx.translate(-W / 2, -H / 2); }
		if (p.zoom || p.kb || p.dolly || p.beat) { const z = p.zoom ? 1 + 0.25 * k : p.kb ? 1 + 0.18 * k * lt / L : p.dolly ? 1 + 0.35 * k * Math.pow(clamp(lt / L, 0, 1), 1.5) : 1 + 0.07 * k * Math.pow(Math.abs(Math.cos(lt * Math.PI * (f.bpm || 120) / 60)), 6); ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); }
		if (p.card) { const sn = Math.sin(lt * 1.1); ctx.translate(W / 2, H / 2); ctx.transform(1 - 0.06 * k * Math.abs(sn), 0.08 * k * sn, 0, 0.86, 0, 0); ctx.scale(0.98, 1); ctx.translate(-W / 2, -H / 2); }
	}
}
function postFx(ctx, cv, fx, lt, W, H, L) {
	for (const f of fx) {
		const p = FXPREV[f.id] || {}, k = f.k ?? 0.7;
		if (p.glow) { ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.45 * k; cheapBlur(ctx, cv, 0, 0, cv.width, cv.height, 0, 0, W, H, 0); ctx.restore(); }
		if (p.leak) { const g = ctx.createRadialGradient(W * (0.2 + 0.25 * Math.sin(lt * 0.7)), H * (0.25 + 0.2 * Math.cos(lt * 0.5)), 0, W * 0.3, H * 0.3, W * 1.1); g.addColorStop(0, `rgba(255,120,30,${0.55 * k})`); g.addColorStop(0.5, `rgba(255,40,140,${0.3 * k})`); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore(); }
		if (p.flare) { const x = W * (0.15 + 0.1 * Math.sin(lt * 0.4)), g = ctx.createRadialGradient(x, H * 0.12, 0, x, H * 0.12, W * 0.7); g.addColorStop(0, `rgba(255,245,200,${0.7 * k})`); g.addColorStop(1, "rgba(0,0,0,0)"); ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore(); }
		if (p.vig) { const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, `rgba(0,0,0,${0.75 * k})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
		if (p.strobe && Math.sin(lt * (12 + 14 * k)) > 0.7) { ctx.fillStyle = `rgba(255,255,255,${0.28 * k})`; ctx.fillRect(0, 0, W, H); }
		if (p.pulse) { ctx.fillStyle = `rgba(255,255,255,${Math.max(0, 0.1 * k * Math.sin(lt * 4))})`; ctx.fillRect(0, 0, W, H); }
		if (p.bars) { const b = H * (0.06 + 0.08 * k); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, b); ctx.fillRect(0, H - b, W, b); }
		if (p.scan) { ctx.fillStyle = `rgba(0,0,0,${0.15 + 0.3 * k})`; for (let y = 0; y < H; y += 6) ctx.fillRect(0, y, W, 2); }
		if (p.grain) { ctx.save(); ctx.globalAlpha = 0.12 + 0.2 * k; for (let i = 0; i < 900; i++) { ctx.fillStyle = Math.random() < .5 ? "#fff" : "#000"; ctx.fillRect(Math.random() * W, Math.random() * H, 3, 3); } ctx.restore(); }
		if (p.chroma || (p.glitch && (lt * 7) % 1 < 0.38)) { const s = (p.glitch ? 18 : 8) * k * W / 1080; ctx.save(); ctx.globalCompositeOperation = "screen"; ctx.globalAlpha = 0.35; ctx.drawImage(cv, 0, 0, cv.width, cv.height, s, 0, W, H); ctx.drawImage(cv, 0, 0, cv.width, cv.height, -s, 0, W, H); ctx.restore(); }
		if (p.pixel) { const n = Math.round(6 + 24 * k); OFF.width = Math.max(2, Math.round(W / n / 4)); OFF.height = Math.max(2, Math.round(H / n / 4)); OFFX.imageSmoothingEnabled = false; OFFX.drawImage(cv, 0, 0, OFF.width, OFF.height); ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(OFF, 0, 0, W, H); ctx.restore(); }
		if (p.mirror) { ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(cv, 0, 0, cv.width / 2, cv.height, 0, 0, W / 2, H); ctx.restore(); }
		if (p.kaleido) { ctx.save(); ctx.drawImage(cv, 0, 0, cv.width / 2, cv.height / 2, 0, 0, W / 2, H / 2); ctx.translate(W, 0); ctx.scale(-1, 1); ctx.drawImage(cv, 0, 0, cv.width / 2, cv.height / 2, 0, 0, W / 2, H / 2); ctx.setTransform(cv.width / W, 0, 0, -cv.height / H, 0, cv.height); ctx.drawImage(cv, 0, 0, cv.width, cv.height / 2, 0, 0, W, H / 2); ctx.restore(); }
		if (p.split3) { OFF.width = cv.width; OFF.height = cv.height; OFFX.drawImage(cv, 0, 0); const h3 = H / 3, src = (cv.height - cv.height / 3) / 2; for (let i = 0; i < 3; i++) ctx.drawImage(OFF, 0, src, cv.width, cv.height / 3, 0, i * h3, W, h3); }
	}
}
function drawLayout(ctx, vid, c, t, W, H, css) {
	const L = S.раскладка, G = geomJS(W, H), TOP = G.TOP, BOT = G.BOT;
	const vw = vid.videoWidth, vh = vid.videoHeight, g = L.игра, a = L.аватар, lay = c.layout || "разделить";
	const z = zoomAt(t, c), [sx, sy] = shakeAt(t, c), rot = kfAt(c, "r", t - c.start, 0);
	if (rot) { ctx.translate(W / 2, H / 2); ctx.rotate(rot * Math.PI / 180); ctx.translate(-W / 2, -H / 2); }
	const blurBg = (y0, hh) => { const s2 = Math.max(W / vw, hh / vh), sw = W / s2, sh = hh / s2; cheapBlur(ctx, vid, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, y0, W, hh, +L.затемнение_фона); };
	const cover = (r, dx, dy, dw, dh, zz = true) => { const rw = r.w * vw, rh = r.h * vh; let cw = rw, ch = rw * dh / dw; if (ch > rh) { ch = rh; cw = rh * dw / dh; } const zk = zz ? z : 1; cw /= zk; ch /= zk;
		ctx.save(); ctx.beginPath(); ctx.rect(dx, dy, dw, dh); ctx.clip(); ctx.filter = css; ctx.drawImage(vid, r.x * vw + (rw - cw) / 2 + (zz ? sx * cw / dw : 0), r.y * vh + (rh - ch) / 2 + (zz ? sy * ch / dh : 0), cw, ch, dx, dy, dw, dh); ctx.restore(); };
	const fit = (r, dx, dy, dw, dh) => { ctx.save(); ctx.filter = css; ctx.drawImage(vid, r.x * vw, r.y * vh, r.w * vw, r.h * vh, dx, dy, dw, dh); ctx.restore(); };
	if (lay === "игра") cover(g, 0, 0, W, H);
	else if (lay === "аватар") { if (G.land) cover(a, 0, 0, W, H, false); else { blurBg(0, H); const aw = a.w * vw, ah = a.h * vh, h2 = H * 0.78, w2 = aw / ah * h2; fit(a, (W - w2) / 2, H - h2, w2, h2); } }
	else if (lay === "кружок") {
		cover(g, 0, 0, W, H);
		const D = +L.кружок_размер * Math.min(W, H) / 1080, [cx, cy] = circleXY(L, D, W, H), aw = a.w * vw, ah = a.h * vh, m = Math.min(aw, ah);
		ctx.save(); ctx.beginPath(); ctx.arc(cx + D / 2, cy + D / 2, D / 2, 0, 7); ctx.fillStyle = L.цвет_полоски; ctx.fill();
		ctx.beginPath(); ctx.arc(cx + D / 2, cy + D / 2, D / 2 - (+L.кружок_обводка || 0), 0, 7); ctx.clip(); ctx.filter = css;
		ctx.drawImage(vid, a.x * vw + (aw - m) / 2, a.y * vh + (ah - m) / 2, m, m, cx, cy, D, D); ctx.restore();
	}
	else if (lay === "весь кадр") { blurBg(0, H); const ar = vw / vh; let fw, fh; if (W / H < ar) { fw = W; fh = W / ar; } else { fh = H; fw = H * ar; } cover({ x: 0, y: 0, w: 1, h: 1 }, (W - fw) / 2, (H - fh) / 2, fw, fh); }
	else if (lay === "два спикера") { if (G.land) { cover(g, 0, 0, W / 2, H); cover(a, W / 2, 0, W / 2, H, false); } else { cover(g, 0, 0, W, TOP); cover(a, 0, TOP, W, BOT, false); } }
	else if (lay === "камера сверху" && !G.land) { cover(a, 0, 0, W, BOT, false); cover(g, 0, BOT, W, TOP); }
	else if (G.land) { cover(g, 0, 0, W, H); const ph = H * 0.34, aw = a.w * vw, ah = a.h * vh, pw = aw / ah * ph; ctx.fillStyle = L.цвет_полоски; ctx.fillRect(W - pw - W * .02 - 4, H - ph - H * .04 - 4, pw + 8, ph + 8); fit(a, W - pw - W * .02, H - ph - H * .04, pw, ph); }
	else {
		blurBg(TOP, BOT);
		const aw = a.w * vw, ah = a.h * vh, AVH = G.AVH, AVW = aw / ah * AVH;
		fit(a, (W - AVW) / 2, H - AVH, AVW, AVH);
		cover(g, 0, 0, W, TOP);
		if (L.полоска) { ctx.fillStyle = L.цвет_полоски; ctx.globalAlpha = .9; ctx.fillRect(0, TOP - 3, W, 6); ctx.globalAlpha = 1; }
	}
}
function circleXY(L, D, W, H) {
	const w = L.кружок_где || "слева сверху", m = 50 * W / 1080;
	const x = w.startsWith("слева") ? m : w.startsWith("справа") ? W - D - m : (W - D) / 2;
	return [x, w.includes("сверху") ? 170 * H / 1920 : H - D - 420 * H / 1920];
}
// ---------------------------------------------------------------- вставки поверх (V2…), слои-эффекты
const MEDIA = {};
function mediaFor(ins) {
	const key = ins.kind === "clip" ? "o:" + ins.id : ins.file;
	if (MEDIA[key]) return MEDIA[key];
	let el;
	if (ins.kind === "image") { el = new Image(); el.onload = () => dirty = true; el.src = fileUrl(ins.file); }
	else if (ins.kind === "video" || ins.kind === "clip") { el = document.createElement("video"); el.src = ins.kind === "clip" ? (SRC[ins.src] ? fileUrl(SRC[ins.src].proxy || SRC[ins.src].file) : "") : fileUrl(ins.file); el.preload = "auto"; el.playsInline = true; el.addEventListener("seeked", () => dirty = true); }
	else { el = new Audio(fileUrl(ins.file)); el.preload = "auto"; }
	return MEDIA[key] = el;
}
let boxes = [];
function drawOverlays(ctx, cv, t, W, H) {
	boxes = [];
	const items = ED.inserts.filter(x => VK(x)).map(x => ({ type: "ins", o: x })).concat(ED.fxl.map(x => ({ type: "fx", o: x })));
	items.sort((a, b) => (a.o.track || 2) - (b.o.track || 2) || a.o.start - b.o.start);
	for (const { type, o } of items) {
		if (o.off || !trackOn("V", o.track || 2)) continue;
		const on = t >= o.start && t < o.start + o.dur, lt = t - o.start;
		if (type === "fx") { if (on) { const fx = (o.fx || []).filter(f => !f.off); const css = fx.map(f => (FXPREV[f.id] || {}).css).filter(Boolean).join(" "); if (css) { OFF.width = cv.width; OFF.height = cv.height; OFFX.filter = css; OFFX.drawImage(cv, 0, 0); OFFX.filter = "none"; ctx.save(); ctx.globalAlpha = fadeK(o, lt); ctx.drawImage(OFF, 0, 0, W, H); ctx.restore(); } postFx(ctx, cv, fx, lt, W, H, o.dur); } continue; }
		const el = mediaFor(o);
		if (o.kind !== "image") syncVideoEl(el, o, on, lt);
		if (!on) continue;
		const iw = el.videoWidth || el.naturalWidth, ih = el.videoHeight || el.naturalHeight; if (!iw) continue;
		if (o.mode === "full") { const s2 = Math.max(W / iw, H / ih), sw = W / s2, sh = H / s2; cheapBlur(ctx, el, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, W, H, 0.25); const s3 = Math.min(W / iw, H / ih); ctx.drawImage(el, (W - iw * s3) / 2, (H - ih * s3) / 2, iw * s3, ih * s3); continue; }
		const cr = o.crop, sx0 = cr ? cr.x * iw : 0, sy0 = cr ? cr.y * ih : 0, sw0 = cr ? cr.w * iw : iw, sh0 = cr ? cr.h * ih : ih;
		const sc = kfAt(o, "s", lt, 100) / 100, w = (o.w || 600) * sc, h = o.shape === "круг" ? w : w * sh0 / sw0;
		const x = kfAt(o, "x", lt, o.x ?? W / 2), y = kfAt(o, "y", lt, o.y ?? H / 3), r = kfAt(o, "r", lt, o.rot || 0), op = kfAt(o, "o", lt, o.op ?? 1) * fadeK(o, lt, 0.12, 0.15);
		ctx.save(); ctx.globalAlpha = clamp(op, 0, 1); ctx.translate(x, y); ctx.rotate(r * Math.PI / 180);
		if (o.border) { ctx.fillStyle = o.border_color || "#fff"; const b = +o.border; if (o.shape === "круг") { ctx.beginPath(); ctx.arc(0, 0, w / 2 + b, 0, 7); ctx.fill(); } else ctx.fillRect(-w / 2 - b, -h / 2 - b, w + 2 * b, h + 2 * b); }
		if (o.shape === "круг") { ctx.beginPath(); ctx.arc(0, 0, w / 2, 0, 7); ctx.clip(); const m = Math.min(sw0, sh0); ctx.drawImage(el, sx0 + (sw0 - m) / 2, sy0 + (sh0 - m) / 2, m, m, -w / 2, -w / 2, w, w); }
		else ctx.drawImage(el, sx0, sy0, sw0, sh0, -w / 2, -h / 2, w, h);
		ctx.restore();
		boxes.push({ type: "ins", o, x: x - w / 2, y: y - h / 2, w, h });
		if (isSelK("ins", o.id)) selFrame(ctx, x - w / 2, y - h / 2, w, h, W);
	}
}
function fadeK(o, lt, dfi = 0, dfo = 0) { const fi = o.fi ?? dfi, fo = o.fo ?? dfo; let k = 1; if (fi > 0) k = Math.min(k, lt / fi); if (fo > 0) k = Math.min(k, (o.dur - lt) / fo); return clamp(k, 0, 1); }
function selFrame(ctx, x, y, w, h, W) { ctx.save(); ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = W / 216; ctx.setLineDash([W / 60, W / 108]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]); ctx.fillStyle = "#ffd43b"; const s = W / 90; for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) ctx.fillRect(cx - s / 2, cy - s / 2, s, s); ctx.restore(); }
function syncVideoEl(el, o, on, lt) {
	if (on) {
		const want = (o.in || 0) + lt; if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want;
		el.muted = o.sound === false || !P.playing || !trackOn("V", o.track || 2); el.volume = Math.min(1, o.vol ?? 1);
		if (P.playing && el.paused) el.play().catch(() => {}); if (!P.playing && !el.paused) el.pause();
	} else if (!el.paused) el.pause();
}
let lastT = 0;
function syncMedia(t, playing) {
	for (const ins of ED.inserts) {
		if (ins.kind !== "sound" && ins.kind !== "music") continue;
		const tr = ins.track || 2, a = mediaFor(ins);
		const end = ins.kind === "music" && ins.full ? dur() : ins.start + (ins.dur || 0);
		const on = playing && !ins.off && trackOn("A", tr) && t >= ins.start && t < end;
		if (!on) { if (!a.paused) a.pause(); continue; }
		const lt = t - ins.start; let want = (ins.in || 0) + lt; if (ins.kind === "music" && a.duration) want %= a.duration;
		a.volume = clamp((ins.vol ?? (ins.kind === "music" ? .12 : 1)) * trackVol(tr) * kfAt(ins, "v", lt, 1) * fadeK(ins, lt, ins.kind === "music" ? 0.8 : 0, ins.kind === "music" ? 1.5 : 0) * (ins.kind === "music" ? 2.5 : 1), 0, 1);
		if (a.paused) { a.currentTime = want; a.play().catch(() => {}); } else if (Math.abs(a.currentTime - want) > 0.35) a.currentTime = want;
	}
	lastT = t;
}
// ---------------------------------------------------------------- текст
let textBoxes = [];
function textAnim(x, t) {
	const age = t - x.start, left = x.start + x.dur - t, an = { pop: "выпрыгивание", fade: "наплыв" }[x.anim] || x.anim || "выпрыгивание", out = x.out || "нет";
	const r = { k: 1, al: 1, dx: 0, dy: 0, sy: 1, skew: 0, text: String(x.text || ""), blur: 0, glitch: false };
	const [W, H] = fmtWH(), u = clamp(age / 0.26, 0, 1);
	if (an === "выпрыгивание" && age < 0.2) r.k = age < 0.12 ? 0.6 + 0.48 * age / 0.12 : 1.08 - 0.08 * (age - 0.12) / 0.08;
	if ((an === "наплыв" || an === "появление") && age < 0.26) r.al = an === "появление" ? clamp(age / 0.08, 0, 1) : u;
	if (an === "увеличение" && age < 0.26) { r.k = 2.2 - 1.2 * u; r.al = u; }
	if (an === "размытие" && age < 0.26) { r.blur = 18 * (1 - u); r.al = u; }
	if (an === "переворот 3D" && age < 0.38) r.sy = Math.sin(clamp(age / 0.38, 0, 1) * Math.PI / 2);
	if (an === "качание 3D") r.skew = -0.35 * Math.exp(-age * 3) * Math.cos(age * 9);
	if (an === "прыжок" && age < 0.32) { const q = age / 0.32; r.sy = q < .4 ? 0.4 + 2 * q : q < .75 ? 1.2 - 0.8 * (q - .4) : 0.92 + 0.32 * (q - .75); r.k = 1; }
	const sl = { "выезд слева": [-W * .6, 0], "выезд справа": [W * .6, 0], "выезд снизу": [0, H * .3], "выезд сверху": [0, -H * .3] }[an];
	if (sl && age < 0.36) { const q = 1 - Math.pow(1 - clamp(age / 0.36, 0, 1), 3); r.dx = sl[0] * (1 - q); r.dy = sl[1] * (1 - q); }
	if (an === "печать") r.text = r.text.slice(0, Math.max(0, Math.floor(age * 1000 / Math.max(25, Math.min(90, 700 / Math.max(1, r.text.length)))) + 1));
	if (an === "по словам") { const ws = r.text.split(" "), st = Math.max(120, Math.min(400, 1400 / Math.max(1, ws.length))); r.text = ws.slice(0, Math.floor(age * 1000 / st) + 1).join(" "); }
	if (an === "волна") r.sy = 1 + 0.15 * Math.sin(age * 12);
	if (an === "дрожь" || an === "глитч") { const i = Math.floor(age / 0.05); r.dx = ((i * 7919) % 13 - 6) * (an === "дрожь" ? 1.2 : 3); r.dy = ((i * 104729) % 11 - 5); r.glitch = an === "глитч" && i % 3 === 0; }
	if (out === "исчезание" && left < 0.25) r.al *= clamp(left / 0.25, 0, 1);
	if (out === "уменьшение" && left < 0.22) r.k *= clamp(left / 0.22, 0, 1);
	if (out === "размытие" && left < 0.25) { r.blur = 18 * (1 - left / 0.25); r.al *= left / 0.25; }
	if (out === "переворот 3D" && left < 0.3) r.sy *= Math.max(0.02, left / 0.3);
	const os = { "уезд вверх": -H * .3, "уезд вниз": H * .3 }[out]; if (os && left < 0.28) r.dy += os * (1 - left / 0.28);
	return r;
}
function drawTexts(ctx, t, W, H) {
	textBoxes = [];
	const list = ED.texts.slice().sort((a, b) => (a.track || 3) - (b.track || 3));
	for (const x of list) {
		if (x.off || !trackOn("V", x.track || 3) || t < x.start || t >= x.start + x.dur) continue;
		const lt = t - x.start, A = textAnim(x, t), size = (x.size || 80) * kfAt(x, "s", lt, 100) / 100;
		const px = kfAt(x, "x", lt, x.x ?? W / 2) + A.dx, py = kfAt(x, "y", lt, x.y ?? H * .16) + A.dy, rot = kfAt(x, "r", lt, x.rot || 0), op = kfAt(x, "o", lt, 1);
		ctx.save(); ctx.globalAlpha = clamp(A.al * op, 0, 1); ctx.translate(px, py); ctx.rotate(rot * Math.PI / 180); ctx.transform(1, 0, A.skew, 1, 0, 0); ctx.scale(A.k, A.k * A.sy);
		const fam = x.family || (x.font === "bold" ? "Rubik Mono One" : S.субтитры.шрифт || "Montserrat ExtraBold"); if (x.family) ensureFont(x.family);
		ctx.font = `${x.bold ? "700 " : ""}${x.italic ? "italic " : ""}${size * 0.8}px '${fam}', sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
		if (A.blur) ctx.filter = `blur(${A.blur / 3}px)`;
		const lines = A.text.split("\n"), lh = size * 0.95, w = Math.max(10, ...lines.map(l => ctx.measureText(l).width)), h = lines.length * lh, y0 = -h / 2 + lh / 2;
		if (x.bg) { ctx.fillStyle = x.bg + "D0"; const p = size * 0.2; ctx.fillRect(-w / 2 - p, -h / 2 - p, w + 2 * p, h + 2 * p); }
		lines.forEach((l, i) => {
			const yy = y0 + i * lh;
			if (!x.bg) {
				if (x.d3) { const dep = x.d3_depth || Math.max(4, size / 8); ctx.fillStyle = x.d3_color || "#8A2BE2"; for (let d = dep; d > 0; d -= 2) ctx.fillText(l, d, yy + d); }
				else { ctx.fillStyle = "rgba(0,0,0,.6)"; const sh = x.shadow ?? size / 10; ctx.fillText(l, sh, yy + sh); }
				if (x.glow) { ctx.save(); ctx.shadowColor = x.glow_color || x.color || "#B46CFF"; ctx.shadowBlur = size / 3; ctx.fillStyle = x.glow_color || x.color; ctx.fillText(l, 0, yy); ctx.restore(); }
				const sw = x.stroke ?? Math.max(3, size / 14); if (sw > 0) { ctx.lineWidth = sw * 2; ctx.strokeStyle = x.stroke_color || "#000"; ctx.lineJoin = "round"; ctx.strokeText(l, 0, yy); }
			}
			ctx.fillStyle = A.glitch ? (Math.floor(lt / 0.05) % 2 ? "#0ff" : "#f0f") : (x.color || "#fff"); ctx.fillText(l, 0, yy);
		});
		ctx.restore();
		textBoxes.push({ type: "text", o: x, x: px - w * A.k / 2, y: py - h / 2, w: w * A.k, h });
		if (isSelK("text", x.id)) selFrame(ctx, px - w / 2 - 12, py - h / 2 - 12, w + 24, h + 24, W);
	}
}
const BRAND = new Image(); let brandSrc = "";
function drawBrand(ctx, t, W, H) {
	const Wd = S.оформление || {}, G = geomJS(W, H);
	if (Wd.прогресс) { const hh = +Wd.высота_прогресса || 10, y = Wd.прогресс_где === "сверху" ? 0 : H - hh; ctx.fillStyle = Wd.цвет_прогресса || "#8A2BE2"; ctx.fillRect(0, y, W * t / Math.max(0.1, dur()), hh); }
	if (Wd.значок && brandSrc !== Wd.значок) { brandSrc = Wd.значок; BRAND.onload = () => dirty = true; BRAND.src = fileUrl(Wd.значок); }
	if (Wd.водяной_знак) {
		const sz = +Wd.размер_значка || 64, where = Wd.где || "слева сверху";
		const y = { "слева сверху": 70 * H / 1920 + 40, "справа сверху": 70 * H / 1920 + 40, "над швом": G.TOP - 50, "слева снизу": H - 220 * H / 1920 }[where] ?? 70, x = where === "справа сверху" ? W - 60 - sz - 260 : 50;
		ctx.save(); ctx.globalAlpha = +Wd.прозрачность || .85;
		if (Wd.значок && BRAND.complete && BRAND.naturalWidth) ctx.drawImage(BRAND, x, y - sz / 2, sz, sz);
		ctx.font = `${(+Wd.размер_ника || 44) * 0.8}px '${S.субтитры.шрифт || "Montserrat ExtraBold"}'`; ctx.textBaseline = "middle"; ctx.fillStyle = "rgba(0,0,0,.6)";
		const tx = x + (Wd.значок ? sz + 14 : 0); ctx.fillText(Wd.ник || "", tx + 4, y + 4); ctx.fillStyle = "#fff"; ctx.fillText(Wd.ник || "", tx, y);
		ctx.restore();
	}
}
function subY(W, H) { if (ED && ED.sub_y != null) return +ED.sub_y; const G = geomJS(W, H); return H > W * 1.2 ? G.TOP + (+S.субтитры.сдвиг_от_шва || 0) : H * 0.8; }
function subAt(t) {
	for (const ch of CH) if (t >= ch.s && t < ch.e) { let hl = 0; ch.words.forEach((w, j) => { if (t >= w.s) hl = j; }); return { words: ch.words.map(w => w.t), ws: ch.words, hl, age: t - ch.s, t }; }
	if (!TW.length && mode === "layout") return { words: ["ПРИМЕР", "СУБТИТРОВ"], hl: 1 };
	return null;
}
function drawSubs(ctx, t, W, H) {
	const T = Object.assign({}, S.субтитры, ED && ED.sub_style || {}), sub = T.включить && !(ED && ED.subs_off) ? subAt(t) : null;
	if (!sub) return;
	const style = T.стиль || "классика", one = style === "по слову" && sub.ws;
	const parts = one ? [sub.words[sub.hl]] : sub.words, age = one ? (sub.t - sub.ws[sub.hl].s) : sub.age;
	const px = T.размер * 0.8 * (one ? 1.45 : 1), y = subY(W, H);
	let k = 1;
	if (T.анимация && age != null && age < 0.16) k = one ? (age < 0.08 ? 0.6 + 0.52 * age / 0.08 : 1.12 - 0.12 * Math.min(1, (age - 0.08) / 0.06)) : (age < 0.09 ? 0.7 + 0.38 * age / 0.09 : 1.08 - 0.08 * (age - 0.09) / 0.07);
	ctx.save(); ctx.translate(W / 2, y); ctx.scale(k, k);
	ctx.font = `${px}px '${T.шрифт || "Montserrat ExtraBold"}'`; ctx.textBaseline = "middle";
	const sp = ctx.measureText(" ").width, widths = parts.map(p => ctx.measureText(p).width);
	let x = -(widths.reduce((a, b) => a + b, 0) + sp * (parts.length - 1)) / 2;
	const sh = Math.max(4, Math.floor(T.размер / 9));
	parts.forEach((p, i) => {
		ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillText(p, x + sh, sh);
		if (T.обводка > 0) { ctx.lineWidth = T.обводка * 2; ctx.strokeStyle = "#000"; ctx.lineJoin = "round"; ctx.strokeText(p, x, 0); }
		if (one) { const w = sub.ws[sub.hl]; ctx.fillStyle = (w.l > S.зумы.чувствительность || /!$/.test(w.raw) || w.t.length >= 7) ? T.цвет_слова : T.цвет; ctx.fillText(p, x, 0); }
		else if (style === "караоке" && sub.ws) {
			const w = sub.ws[i], nx = sub.ws[i + 1], end = nx ? nx.s : Math.max(w.e, w.s + 0.1);
			const pr = i < sub.hl ? 1 : i > sub.hl ? 0 : clamp((sub.t - w.s) / Math.max(0.05, end - w.s), 0, 1);
			ctx.fillStyle = T.цвет; ctx.fillText(p, x, 0);
			if (pr > 0) { ctx.save(); ctx.beginPath(); ctx.rect(x - 2, -px, widths[i] * pr + 2, px * 2); ctx.clip(); ctx.fillStyle = T.цвет_слова; ctx.fillText(p, x, 0); ctx.restore(); }
		}
		else { ctx.fillStyle = i === sub.hl ? T.цвет_слова : T.цвет; ctx.fillText(p, x, 0); }
		x += widths[i] + sp;
	});
	ctx.restore();
}
// ---------------------------------------------------------------- мышь на экране: двигать, масштаб колёсиком (с ключами)
function setProp(o, p, v, lt) {
	// если у свойства есть ключи — ставим/обновляем ключ в текущем времени, иначе меняем значение
	const keys = (o.kf || {})[p];
	if (keys && keys.length) { const t = +lt.toFixed(3); const k = keys.find(k => Math.abs(k[0] - t) < 1 / 60); if (k) k[1] = v; else { keys.push([t, v]); keys.sort((a, b) => a[0] - b[0]); } }
	else if (p === "s") { if (o.size != null && o.w == null) o.size = clamp(Math.round(o.size * v / 100), 20, 400); else o.w = clamp(Math.round((o.w || 600) * v / 100), 40, 4000); }
	else if (p === "r") o.rot = v; else o[p] = v;
}
function bindPhone() {
	const cv = $("#ph");
	const toC = e => { const r = cv.getBoundingClientRect(), [W, H] = fmtWH(); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; };
	const hitAt = p => [...textBoxes, ...boxes].reverse().find(b => p.x >= b.x - 20 && p.x <= b.x + b.w + 20 && p.y >= b.y - 20 && p.y <= b.y + b.h + 20);
	cv.onpointerdown = e => {
		if (!ED) return; const p = toC(e), hit = hitAt(p);
		if (!hit) return toggle();
		selectOnly({ type: hit.type, id: hit.o.id }); panel = "props"; renderPanelTabs(); renderPanel();
		const o = hit.o, lt = P.t - o.start, [W, H] = fmtWH();
		const x0 = kfAt(o, "x", lt, o.x ?? W / 2), y0 = kfAt(o, "y", lt, o.y ?? H / 3), snap = JSON.stringify(ED); cv.setPointerCapture(e.pointerId); let moved = false;
		cv.onpointermove = m => { const q = toC(m); moved = true; let nx = Math.round(x0 + q.x - p.x), ny = Math.round(y0 + q.y - p.y); if (Math.abs(nx - W / 2) < W * 0.012) nx = W / 2; if (Math.abs(ny - H / 2) < H * 0.008) ny = H / 2; setProp(o, "x", nx, lt); setProp(o, "y", ny, lt); dirty = true; };
		cv.onpointerup = () => { cv.onpointermove = null; if (moved) { hist.push(snap); fut = []; saveEdit(); renderPanel(); } };
	};
	cv.onwheel = e => {
		const hit = hitAt(toC(e)); if (!hit) return; e.preventDefault();
		const o = hit.o, lt = P.t - o.start, f = e.deltaY < 0 ? 1.06 : 0.94;
		if ((o.kf || {}).s && o.kf.s.length) setProp(o, "s", clamp(kfAt(o, "s", lt, 100) * f, 5, 800), lt);
		else if (hit.type === "text") o.size = clamp(Math.round(o.size * f), 20, 400); else o.w = clamp(Math.round((o.w || 600) * f), 40, 4000);
		dirty = true; saveEdit(); renderPanelSoon();
	};
}
const renderPanelSoon = debounce(() => renderPanel(), 250);
async function exactFrame() {
	if (!ED) return; pause(); const t = P.t; toast("Собираю точный кадр…");
	const r = await api("/api/edit/frame", { edit: ED, t });
	if (r.error) return toast("Ошибка: " + r.error.slice(0, 140));
	const im = new Image(); im.onload = () => { FRAME = { img: im, t }; dirty = true; }; im.src = fileUrl(r.file) + "?v=" + r.v;
}

// ================================================================== правки
function selClips() { const l = ED.clips.filter(c => isSelK("clip", c.id)); if (l.length) return l; const a = clipAt(P.t); return a ? [a.c] : []; }
function setSpeed(v) {
	const l = selClips().filter(c => c.kind !== "freeze"); if (!l.length) return; pushHist();
	for (const c of l) { const e0 = c.start + clen(c); c.speed = v; const d = c.start + clen(c) - e0; if (magnet) rippleShift(e0, d); }
	if (!magnet) v1Overwrite(l); afterChange(); toast(`Скорость ${l.length > 1 ? l.length + " кусков" : "куска"}: ${v}×`);
}
function freezeHere() {
	const a = clipAt(P.t); if (!a) return toast("Под курсором нет куска на V1");
	const t = frameT(P.t), ts = srcTime(a.c, t - a.T); pushHist();
	const fr = { id: uid(), kind: "freeze", src: a.c.src, in: +ts.toFixed(3), out: +(ts + 0.04).toFixed(3), hold: 1.0, speed: 1, layout: a.c.layout, filter: a.c.filter, fx: a.c.fx ? JSON.parse(JSON.stringify(a.c.fx)) : undefined, start: t };
	const within = t - a.T;
	if (a.c.kind !== "freeze" && within > 0.05 && clen(a.c) - within > 0.05) { const r = JSON.parse(JSON.stringify(a.c)); r.id = uid(); trimTail(a.c, "clip", t); trimHead(r, "clip", t); ED.clips.push(r); }
	rippleShift(t, 1.0); fr.start = t; ED.clips.push(fr); sortClips();
	selectOnly({ type: "clip", id: fr.id }); afterChange(); toast("Стоп-кадр 1 с — тяни край, чтобы изменить длину");
}
function addMark() { pushHist(); ED.marks.push({ t: frameT(P.t), name: "" }); ED.marks.sort((a, b) => a.t - b.t); afterChange(); toast("Маркер " + fmtTC(P.t, true)); }
function jumpMark(dir) { const m = ED.marks.map(x => x.t).sort((a, b) => a - b); const t = dir > 0 ? m.find(x => x > P.t + 0.02) : [...m].reverse().find(x => x < P.t - 0.02); if (t != null) { pause(); seek(t); } }
function jumpEdit(dir) { const pts = [...new Set(ED.clips.flatMap(c => [c.start, c.start + clen(c)]).concat(ED.inserts.flatMap(x => [x.start, x.start + (x.dur || 0)])).map(x => +x.toFixed(3)))].sort((a, b) => a - b); const t = dir > 0 ? pts.find(x => x > P.t + 0.02) : [...pts].reverse().find(x => x < P.t - 0.02); if (t != null) { pause(); seek(t); } }
function setIO(which) {
	pushHist(); const t = frameT(P.t);
	if (which < 0) ED.io = null;
	else { const io = ED.io ? [...ED.io] : [0, dur()]; io[which] = t; if (io[0] >= io[1]) io[1 - which] = which ? Math.max(0, t - 1) : Math.min(dur(), t + 1); ED.io = io; }
	afterChange(); toast(ED.io ? `In–Out: ${fmtTC(ED.io[0], true)} – ${fmtTC(ED.io[1], true)}` : "In/Out убраны");
}
function copySel() {
	const items = selected(); if (!items.length) return toast("Нечего копировать");
	const t0 = Math.min(...items.map(x => x.o.start));
	clip = { t0, items: items.map(x => [x.type, JSON.parse(JSON.stringify(x.o))]) }; toast(`Скопировано: ${items.length}`);
}
function pasteSel() {
	if (!clip) return toast("Буфер пуст — сначала Ctrl+C");
	pushHist(); msel = new Set(); const nc = [];
	for (const [type, x] of clip.items) {
		const n = Object.assign(JSON.parse(JSON.stringify(x)), { id: uid(), start: +(P.t + x.start - clip.t0).toFixed(3) });
		if (type === "clip") { ED.clips.push(n); nc.push(n); } else if (type === "ins") ED.inserts.push(n); else if (type === "text") ED.texts.push(n); else if (type === "fx") ED.fxl.push(n); else if (type === "zoom") ED.zooms.push(n);
		msel.add(type + ":" + n.id);
	}
	if (nc.length) { if (magnet) magnetReorder(nc); else v1Overwrite(nc); }
	const f = [...msel][0]; sel = f ? { type: f.split(":")[0], id: f.slice(f.indexOf(":") + 1) } : null;
	afterChange(); toast("Вставлено");
}
function duplicateSel() {
	const out = [];
	for (const x of selected()) { const n = Object.assign(JSON.parse(JSON.stringify(x.o)), { id: uid() }); if (x.type === "clip") ED.clips.push(n); else if (x.type === "ins") ED.inserts.push(n); else if (x.type === "text") ED.texts.push(n); else if (x.type === "fx") ED.fxl.push(n); else if (x.type === "zoom") ED.zooms.push(n); out.push({ type: x.type, id: n.id, o: n }); }
	msel = new Set(out.map(x => x.type + ":" + x.id)); return out;
}
function dupSel() { const items = selected(); if (!items.length) return; pushHist(); const end = Math.max(...items.map(x => x.o.start + iDur(x.type, x.o))), s0 = Math.min(...items.map(x => x.o.start)); const out = duplicateSel(); out.forEach(x => x.o.start = +(x.o.start + end - s0).toFixed(3)); const cl = out.filter(x => x.type === "clip").map(x => x.o); if (cl.length) { if (magnet) magnetReorder(cl); else v1Overwrite(cl); } afterChange(); }
function freeV(t, d, from = 2) {
	// первая дорожка V≥from, где на [t, t+d] свободно
	for (let n = from; n <= 30; n++) { const busy = ED.inserts.filter(x => VK(x) && (x.track || 2) === n).concat(ED.texts.filter(x => (x.track || 3) === n), ED.fxl.filter(x => (x.track || 2) === n)).some(x => x.start < t + d && x.start + x.dur > t); if (!busy) { ensureTracks(); while (tracksV().length < n) tracksV().push({ name: "V" + (tracksV().length + 1) }); return n; } }
	return from;
}
function freeA(t, d) { for (let n = 2; n <= 30; n++) { const busy = ED.inserts.filter(x => !VK(x) && (x.track || 2) === n).some(x => x.start < t + d && (x.full ? 1e9 : x.start + x.dur) > t); if (!busy) { ensureTracks(); while (tracksA().length < n) tracksA().push({ name: "A" + (tracksA().length + 1) }); return n; } } return 2; }
function addText(pre, track) {
	if (!ED) return;
	pushHist(); const [W, H] = fmtWH(); pre = pre || {};
	const t = pre.start ?? frameT(P.t);
	const x = Object.assign({ id: uid(), start: t, dur: 2, text: "ТЕКСТ", x: Math.round(W / 2), y: Math.round(H * (pre.yk ?? 0.16)), size: 90, color: "#FFFFFF", bg: "", font: "mc", anim: "выпрыгивание", out: "нет" }, pre, { id: uid() });
	delete x.yk; x.track = track || freeV(t, x.dur, 2);
	ED.texts.push(x); selectOnly({ type: "text", id: x.id }); panel = "props"; renderPanelTabs(); afterChange();
	setTimeout(() => { const i = $("#txT"); if (i) { i.focus(); i.select(); } }, 50);
}
function addFxLayer(id, t, track) {
	if (!ED) return toast("Сначала открой монтаж"); pushHist();
	const d = 3, x = { id: uid(), start: frameT(t), dur: d, fx: [Object.assign({ id }, (FXCAT[id] || {}).p || {})], fi: 0.2, fo: 0.2 };
	x.track = track || freeV(x.start, d, 2); ED.fxl.push(x); selectOnly({ type: "fx", id: x.id }); panel = "props"; renderPanelTabs(); afterChange(); toast("Слой-эффект на " + d + " с — тяни края на таймлайне");
}
function addInsert(d, at, track) {
	if (!ED) return;
	const I = S.вставки, [W, H] = fmtWH(), G = geomJS(W, H);
	pushHist();
	const ins = { id: uid(), kind: d.kind, file: d.file, title: d.title, credit: d.credit || null, audio: d.audio, thumb: d.thumb || null, start: frameT(at ?? P.t) };
	if (d.kind === "music") { ins.vol = I.громкость_музыки; ins.dur = +Math.max(1, dur() - ins.start).toFixed(3); ins.full = true; ins.duck = true; }
	else if (d.kind === "sound") { ins.dur = +Math.min(d.dur || 2, 8).toFixed(2); ins.vol = I.громкость_звука; }
	else if (d.kind === "image") { ins.dur = d.dur && d.dur > 0.3 ? +Math.min(d.dur, 4).toFixed(2) : I.длина_картинки; ins.w = Math.round(I.размер_картинки * W / 1080); ins.x = Math.round(W / 2); ins.y = Math.round(G.TOP / 2); }
	else { ins.dur = +Math.min(d.dur || 3, 15).toFixed(2); ins.w = Math.round(760 * W / 1080); ins.x = Math.round(W / 2); ins.y = Math.round(G.TOP / 2); ins.mode = "full"; ins.sound = true; ins.vol = 1; }
	ins.track = VK(ins) ? (track && track > 1 ? track : freeV(ins.start, ins.dur, 2)) : (track && track > 1 ? track : freeA(ins.start, ins.dur));
	ED.inserts.push(ins); selectOnly({ type: "ins", id: ins.id });
	afterChange(); toast("Вставка на " + fmtTC(ins.start, true) + ` (${VK(ins) ? "V" : "A"}${ins.track})`);
}
function addKeyHere() {
	const it = sel && objOf(sel.type, sel.id); if (!it || !["clip", "ins", "text"].includes(sel.type)) return toast("Выбери кусок, вставку или текст");
	const lt = +(P.t - it.start).toFixed(3); if (lt < 0 || lt > iDur(sel.type, it)) return toast("Курсор вне элемента");
	pushHist(); const [W, H] = fmtWH(); it.kf = it.kf || {};
	const props = sel.type === "clip" ? { s: 100, x: 0, y: 0 } : { x: it.x ?? W / 2, y: it.y ?? H / 3, s: 100 };
	for (const p in props) { const keys = it.kf[p] = it.kf[p] || []; const v = kfAt(it, p, lt, props[p]); if (!keys.some(k => Math.abs(k[0] - lt) < 1 / 60)) keys.push([lt, +(+v).toFixed(2)]); keys.sort((a, b) => a[0] - b[0]); }
	afterChange(); toast("◆ Ключ движения в " + fmtTC(P.t, true));
}
function clickSelect(e, x) {
	if (e.ctrlKey || e.metaKey) selectToggle(x);
	else if (e.shiftKey && sel && sel.type === x.type && window.TL) {
		const a = objOf(sel.type, sel.id), b = objOf(x.type, x.id);
		if (a && b) { const lo = Math.min(a.start, b.start), hi = Math.max(a.start, b.start), row = rowOfObj(x.type, b); for (const it of TL.items) if (it.type === x.type && !it.linked && it.row === row && it.s >= lo - 1e-3 && it.s <= hi + 1e-3) msel.add(it.type + ":" + it.id); }
		sel = x;
	}
	else if (!isSelK(x.type, x.id)) selectOnly(x); else sel = x;
	if (window.TL) TL.needStatic = true; renderPanel();
}
function renderPanelTabs() { $$("#props .ptabs .tab").forEach(x => x.classList.toggle("on", x.dataset.p === panel)); }

// ================================================================== главный экран
function renderMain() {
	const md = $("#modal");
	if (mode === "stream" || mode === "layout" || mode === "autocut") { md.classList.add("on"); return mode === "stream" ? viewStream($("#modalBody")) : mode === "autocut" ? viewAutocut($("#modalBody")) : viewLayout($("#modalBody")); }
	md.classList.remove("on"); $("#modalBody").innerHTML = "";
	renderHeader();
	const has = mode === "edit" && ED;
	const [W, H] = fmtWH(); $("#phone").style.aspectRatio = `${W} / ${H}`; const cv = $("#ph"); const sc = 540 / Math.max(W, H) * 1.6; cv.width = Math.round(W * sc / 2) * 2; cv.height = Math.round(H * sc / 2) * 2;
	$("#pempty").classList.toggle("on", !has || (!ED.clips.length && !ED.inserts.length));
	$("#pempty").innerHTML = has ? "Перетащи видео из «Медиа» на таймлайн" : `<div><span class="mc" style="font-size:18px;color:#fff">CUTFOX</span><br><br>1. Слева в «Медиа» вставь ссылку или перетащи видео.<br>2. На карточке — «Новый монтаж».<br>3. Режь на таймлайне, добавляй эффекты, текст, субтитры.<br>4. «🎬 Экспорт» — собрать и загрузить заказчику.</div>`;
	if (!has) { $("#tlwrap").innerHTML = `<div class="hintbig">Выбери монтаж вверху или создай новый из видео слева.</div>`; $("#panel").innerHTML = ""; TL.cv = null; dirty = true; return; }
	tlMount($("#tlwrap"));
	computeTW(); renderTimeline(); renderPanel(); seek(P.t); renderJobs(); dirty = true;
}
function bindShell() {
	$("#pbtn").onclick = toggle;
	$("#frameBtn").onclick = exactFrame;
	$("#safeT").onchange = e => $("#safe").classList.toggle("on", e.target.checked);
	$$("#props .ptabs .tab").forEach(t => t.onclick = () => { panel = t.dataset.p; renderPanelTabs(); renderPanel(); });
	$("#expBtn").onclick = () => { if (!ED) return toast("Сначала открой монтаж"); panel = "export"; renderPanelTabs(); renderPanel(); };
	$("#setBtn").onclick = () => $("#drawer").classList.toggle("on");
	$("#drClose").onclick = () => $("#drawer").classList.remove("on");
	$("#layBtn").onclick = () => { pause(); mode = "layout"; renderMain(); };
	$("#keysBtn").onclick = openKeys;
	$("#cliBtn").onclick = () => openClients();
	$("#wsSel").onchange = () => { const v = $("#wsSel").value; $("#wsSel").value = ""; if (v === "клавиши") openKeys(); else if (v) setWorkspace(v); };
	$("#jobsBtn").onclick = () => $("#jobsPop").classList.toggle("on");
	$("#edSel").onchange = () => { const v = $("#edSel").value; if (v) openEdit(v); };
	$("#fmtSel").onchange = () => changeFormat($("#fmtSel").value);
	$("#edDel").onclick = async () => { if (!ED || !confirm(`Удалить монтаж «${ED.name}»? Видео в «Медиа» останутся.`)) return; await api("/api/edit/delete", { id: ED.id }); pause(); ED = null; mode = "empty"; await refresh(true); renderMain(); };
	document.addEventListener("pointerdown", e => { if (!e.target.closest("#jobsPop,#jobsBtn")) $("#jobsPop").classList.remove("on"); });
	bindPhone(); bindSplitters();
	renderLibrary();
}
function changeFormat(f) {
	if (!ED || f === ED.format) return;
	pushHist(); const [W0, H0] = fmtWH(); ED.format = f; const [W, H] = fmtWH(), kx = W / W0, ky = H / H0;
	const conv = o => { if (o.x != null) o.x = Math.round(o.x * kx); if (o.y != null) o.y = Math.round(o.y * ky); if (o.w != null) o.w = Math.round(o.w * Math.min(kx, ky)); if (o.kf) { for (const k of o.kf.x || []) k[1] = Math.round(k[1] * kx); for (const k of o.kf.y || []) k[1] = Math.round(k[1] * ky); } };
	ED.inserts.forEach(conv); ED.texts.forEach(conv); if (ED.sub_y != null) ED.sub_y = Math.round(ED.sub_y * ky);
	afterChange(); renderMain(); toast("Формат " + f + " — позиции пересчитаны");
}

// ================================================================== клавиши (ядро)
Object.assign(KEYFN, {
	play: toggle, shuttleL: () => shuttle(-1), shuttleK: () => shuttle(0), shuttleR: () => shuttle(1),
	frameL: () => { pause(); seek(P.t - 1 / 30); }, frameR: () => { pause(); seek(P.t + 1 / 30); }, secL: () => { pause(); seek(P.t - 5 / 30); }, secR: () => { pause(); seek(P.t + 5 / 30); },
	editPrev: () => jumpEdit(-1), editNext: () => jumpEdit(1), home: () => { pause(); seek(0); }, end: () => { pause(); seek(dur()); },
	markIn: () => setIO(0), markOut: () => setIO(1), clearIO: () => setIO(-1), marker: addMark, markerPrev: () => jumpMark(-1), markerNext: () => jumpMark(1),
	freeze: freezeHere, text: () => addText(), key: addKeyHere, copy: copySel, cut: () => { copySel(); delSel(false); }, paste: pasteSel, dup: dupSel,
	selAll: () => { msel = new Set(); for (const it of TL.items) if (!it.linked && it.type !== "sub") msel.add(it.type + ":" + it.id); const f = [...msel][0]; sel = f ? { type: f.split(":")[0], id: f.slice(f.indexOf(":") + 1) } : null; TL.needStatic = true; renderPanel(); },
	undo, redo, enable: () => { const it = selected(); if (!it.length) return; pushHist(); it.forEach(x => x.o.off = !x.o.off); afterChange(); },
	frame: exactFrame, save: async () => { await saveNow(); toast("Сохранено"); }, export: () => { panel = "export"; renderPanelTabs(); renderPanel(); },
	esc: () => { selectOnly(null); renderPanel(); },
});

// ================================================================== ссылки и файлы
const isVod = u => /twitch\.tv\/videos\/|twitch\.tv\/[^/]+\/v\/|youtube\.com\/(watch|live)|youtu\.be\//i.test(u);
let dropBound = false;
function bindAdd() {
	$("#addLink").onclick = async () => {
		const url = $("#link").value.trim(); if (!url) return; $("#link").value = "";
		if (isVod(url)) { openStreamView(url); return; }
		startJob(await api("/api/link", { url })); toast("Скачиваю…");
	};
	$("#link").onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") $("#addLink").click(); };
	$("#openStream").onclick = () => openStreamView("");
	if (dropBound) return; dropBound = true;
	["dragenter", "dragover"].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
	document.addEventListener("drop", async e => {
		if (e.target.closest && e.target.closest("#tlc")) return;
		e.preventDefault();
		for (const f of e.dataTransfer.files) {
			toast("Загружаю " + f.name + "…");
			const r = await upload("/api/upload?name=" + encodeURIComponent(f.name), f);
			if (r.error) toast(r.error); else { await refresh(true); toast("Видео в «Медиа» — перетащи его на таймлайн"); }
		}
	});
}
