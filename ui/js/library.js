// ================================================================== библиотека слева: меню-иконки + разделы
let libTab = "media", libSub = { mat: "video", audio: "sound", fx: "Все" };
const RAIL = [["media", "🎞", "Медиа"], ["mat", "🧩", "Материалы"], ["audio", "🎵", "Аудио"], ["text", "T", "Текст"], ["fx", "✨", "Эффекты"], ["trans", "◆", "Переходы"], ["tpl", "🎨", "Шаблоны"]];
const MAT_SUB = [["video", "Видео"], ["photo", "Фото"], ["gif", "GIF"], ["sticker", "Стикеры"], ["mine", "Мои файлы"]];
const AUD_SUB = [["sound", "Звуки"], ["music", "Музыка"], ["mine", "Мои звуки"]];
const QUICK = {
	video: ["wait what", "fail", "to be continued", "sad violin", "explosion green screen", "bruh moment", "ахахах", "оу май"],
	photo: ["drake", "distracted boyfriend", "cat", "skull", "fire", "arrow", "thinking"],
	gif: ["shock", "laugh", "clown", "facepalm", "dance", "cat", "thumbs up", "wow"],
	sticker: ["arrow", "fire", "heart", "wow", "laugh", "subscribe", "emoji"],
	sound: ["bruh", "vine boom", "wow", "fail", "скример", "ахаха", "ding", "whoosh", "emotional damage"],
	music: ["phonk", "lofi", "epic", "funny", "chill", "action", "sad"],
};
function renderLibrary() {
	$("#rail").innerHTML = RAIL.map(([k, ic, n]) => `<button class="rb ${k === libTab ? "on" : ""}" data-k="${k}" title="${n}"><b>${ic}</b><span>${n}</span></button>`).join("");
	$$("#rail .rb").forEach(b => b.onclick = () => { libTab = b.dataset.k; renderLibrary(); });
	const box = $("#libBody"), head = $("#libHead");
	const title = (RAIL.find(r => r[0] === libTab) || [])[2];
	const subs = libTab === "mat" ? MAT_SUB : libTab === "audio" ? AUD_SUB : libTab === "fx" ? [["Все", "Все"], ...[...new Set(FXLIST.map(f => f.cat))].map(c => [c, c]), ["Голос", "Голос"]] : null;
	head.innerHTML = `<div class="lh2">${esc(title)}</div>` + (subs ? `<div class="seg">${subs.map(([k, n]) => `<button class="${(libSub[libTab] || subs[0][0]) === k ? "on" : ""}" data-s="${esc(k)}">${esc(n)}</button>`).join("")}</div>` : "");
	$$("#libHead .seg button").forEach(b => b.onclick = () => { libSub[libTab] = b.dataset.s; renderLibrary(); });
	box.scrollTop = 0;
	if (libTab === "media") return viewMedia(box);
	if (libTab === "mat" || libTab === "audio") return viewSearch(box, libTab === "mat" ? libSub.mat : libSub.audio, libTab);
	if (libTab === "text") return viewTextPresets(box);
	if (libTab === "trans") return viewTransLib(box);
	if (libTab === "fx") return viewFxLib(box);
	if (libTab === "tpl") return viewProfiles(box);
}
// ---------------------------------------------------------------- Медиа
let linkOpen = false;
function viewMedia(box) {
	box.innerHTML = `<div class="imp">
			<button class="impb main" id="pickFiles"><b>＋</b><span>Импорт</span></button>
			<button class="impb" id="linkBtn"><b>🔗</b><span>По ссылке</span></button>
			<button class="impb" id="openStream"><b>🎥</b><span>Из стрима</span></button>
			<button class="impb" id="openAC"><b>⚡</b><span>Автонарезка</span></button></div>
		<div class="row linkrow" style="display:${linkOpen ? "flex" : "none"}"><input id="link" type="text" placeholder="Ссылка: клип, видео, запись стрима, канал Twitch"><button class="btn main" id="addLink">OK</button></div>
		<div class="mgrid2">${SOURCES.map(c => {
			const th = c.thumb ? `background-image:url('${fileUrl(c.thumb)}');background-size:${c.cols * 100}% auto;background-position:0 0` : "";
			return `<div class="mc2" data-s="${esc(c.name)}" title="${esc(c.name)}"><div class="mt2" style="${th}">${c.dur ? `<span class="d">${tc(c.dur)}</span>` : ""}${c.proxy ? `<span class="px" title="Лёгкая копия — смотрится плавно">⚡</span>` : ""}
				<div class="ov"><button class="plus" data-add title="${ED ? "Добавить в конец монтажа" : "Новый монтаж"}">＋</button><button class="more" data-more title="Ещё">⋯</button></div></div>
				<div class="mn2" data-notr>${esc(c.name.replace(/\.[^.]+$/, ""))}</div></div>`; }).join("")}</div>
		${SOURCES.length ? "" : `<div class="empty2"><b>Сюда попадут твои видео</b>Перетащи файлы в окно, нажми «Импорт» или вставь ссылку.</div>`}`;
	bindAdd();
	$("#linkBtn").onclick = () => { linkOpen = !linkOpen; $(".linkrow").style.display = linkOpen ? "flex" : "none"; if (linkOpen) $("#link").focus(); };
	$("#openAC").onclick = () => openAutocut({});
	$("#pickFiles").onclick = async () => {
		if (window.pywebview) { const paths = await pywebview.api.pick_videos(); if (!paths || !paths.length) return; toast("Добавляю…"); const r = await api("/api/import", { paths }); await refresh(true); return toast(`Добавлено: ${(r.names || []).length}`); }
		pickUpload("video/*", async f => { const r = await upload("/api/upload?name=" + encodeURIComponent(f.name), f); if (r.error) toast(r.error); else await refresh(true); });
	};
	$$("#libBody .mc2").forEach(el => {
		const name = el.dataset.s; dragData(el, { kind: "src", name });
		const mk = async () => { const r = await api("/api/edit/new", { src: name }); if (r.state === "готово") { await refresh(true); openEdit(r.result); } else { startJob(r); toast("Готовлю видео…"); } };
		el.querySelector("[data-add]").onclick = e => { e.stopPropagation(); ED ? addSourceToEdit(name) : mk(); };
		el.querySelector("[data-more]").onclick = e => { e.stopPropagation(); const s = SOURCES.find(x => x.name === name) || {};
			openCtx(e.clientX, e.clientY, [
				{ label: "＋ Добавить в конец монтажа", fn: () => addSourceToEdit(name), off: !ED },
				{ label: "✂ Новый монтаж из этого видео", fn: mk },
				{ label: "⚡ Автонарезка этого видео", fn: () => openAutocut({ src: name }), off: (s.dur || 0) < 60 },
				"-", { label: "🗑 Убрать из «Медиа»", fn: async () => { if (!confirm(`Убрать «${name}» из «Медиа»? Файл попадёт в корзину Cutfox.`)) return; await api("/api/source/delete", { src: name }); refresh(true); } }]); };
		el.ondblclick = () => ED ? addSourceToEdit(name) : mk();
	});
}
function pickUpload(accept, fn) { const i = document.createElement("input"); i.type = "file"; i.accept = accept; i.multiple = true; i.onchange = async () => { for (const f of i.files) await fn(f); }; i.click(); }
// ---------------------------------------------------------------- Материалы и Аудио: поиск + просмотр
const LIBRES = {}, pendingIns = {};
let previewAudio = null;
function viewSearch(box, kind, cat) {
	const key = cat + ":" + kind, st = LIBRES[key] || (LIBRES[key] = { q: "", res: null, err: null });
	const mine = kind === "mine";
	box.innerHTML = `<div class="sbar"><input id="iq" type="text" value="${esc(st.q)}" placeholder="${mine ? "Фильтр по названию" : "Поиск: " + (QUICK[kind] || [""])[0] + "…"}"><button class="btn main" id="isearch">🔍</button><button class="btn" id="iup" title="Добавить свой файл">📁</button></div>
		${mine ? "" : `<div class="chips1">${(QUICK[kind] || []).map(q => `<span class="chip">${esc(q)}</span>`).join("")}</div>`}
		<div id="ires" class="rgrid ${cat === "audio" ? "audio" : ""}"></div>`;
	$$("#libBody .chip").forEach(e => e.onclick = () => { $("#iq").value = e.textContent; doSearch(kind, cat); });
	$("#isearch").onclick = () => doSearch(kind, cat);
	$("#iq").onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") doSearch(kind, cat); };
	$("#iup").onclick = () => pickUpload(cat === "audio" ? "audio/*" : "image/*,video/*", async f => { const r = await upload("/api/insert/upload?name=" + encodeURIComponent(f.name), f); if (r.error) return toast(r.error); toast("Файл в «Мои файлы»"); if (ED) addInsert(r); if (mine) doSearch(kind, cat); });
	const ires = $("#ires");
	ires.ondragover = e => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); e.stopPropagation(); ires.classList.add("over"); } };
	ires.ondragleave = () => ires.classList.remove("over");
	ires.ondrop = async e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); ires.classList.remove("over"); for (const f of e.dataTransfer.files) { const r = await upload("/api/insert/upload?name=" + encodeURIComponent(f.name), f); if (r.error) toast(r.error); else if (ED) addInsert(r); } };
	if (mine && !st.res) return doSearch(kind, cat);
	renderResults(kind, cat);
}
async function doSearch(kind, cat) {
	const key = cat + ":" + kind, st = LIBRES[key]; st.q = $("#iq").value.trim();
	if (kind !== "mine" && !st.q) return;
	$("#ires").innerHTML = `<div class="hint" style="grid-column:1/-1">Ищу…</div>`;
	const r = await api("/api/search?kind=" + (kind === "mine" ? "local" : kind) + "&q=" + encodeURIComponent(st.q));
	let res = r.results || [];
	if (kind === "mine") { const want = cat === "audio" ? ["sound", "music"] : ["image", "video"]; res = res.filter(x => want.includes(x.type) && (!st.q || x.title.toLowerCase().includes(st.q.toLowerCase()))); }
	st.res = res; st.err = r.errors;
	if (libTab === cat && (cat === "mat" ? libSub.mat : libSub.audio) === kind) renderResults(kind, cat);
}
function renderResults(kind, cat) {
	const box = $("#ires"); if (!box) return;
	const st = LIBRES[cat + ":" + kind], res = st.res || [];
	if (!st.res) { box.innerHTML = `<div class="empty2" style="grid-column:1/-1"><b>${cat === "audio" ? "Найди звук или музыку" : "Найди видео, фото, GIF или стикер"}</b>Нажми на подсказку выше или напиши свой запрос. Клик по карточке — посмотреть прямо здесь.</div>`; return; }
	if (!res.length) { box.innerHTML = `<div class="hint" style="grid-column:1/-1;${st.err && st.err.length ? "color:var(--bad)" : ""}">${st.err && st.err.length ? esc(st.err.join("; ")) : "Ничего не нашлось."}${kind === "gif" || kind === "sticker" ? "<br>Совет: ключ GIPHY/Tenor в «⚙ Настройки → Вставки и ключи» даёт больше результатов." : ""}</div>`; return; }
	box.innerHTML = res.map((r, i) => {
		const isA = r.type === "sound" || r.type === "music", th = r.local && r.type === "image" ? fileUrl(r.local) : r.thumb;
		return `<div class="rc ${isA ? "aud" : ""}" data-i="${i}" title="${esc(r.title || "")}${r.credit ? "\n" + esc(r.credit) : ""}">
			<div class="rt" style="${th ? `background-image:url('${esc(th)}')` : ""}">${isA ? `<span class="pl">▶</span>` : r.type === "video" ? `<span class="pl">▶</span>` : ""}${r.dur ? `<span class="d">${fmt(r.dur)}</span>` : ""}
				<button class="plus" data-a="${i}" title="Добавить в точку курсора">＋</button></div>
			<div class="rn" data-notr>${esc(r.title || "без названия")}</div><div class="rs">${esc(r.src || "")}</div></div>`;
	}).join("");
	$$("#ires .rc").forEach(el => { const r = res[+el.dataset.i]; dragData(el, { kind: "insr", item: r }); el.onclick = e => { if (e.target.closest("[data-a]")) return; openPreview(r); }; });
	$$("#ires [data-a]").forEach(b => b.onclick = e => { e.stopPropagation(); if (!ED) return toast("Сначала открой монтаж"); dropInsertResult(res[+b.dataset.a], P.t, null, b); });
}
async function openPreview(r) {
	if (previewAudio) { previewAudio.pause(); previewAudio = null; }
	const isA = r.type === "sound" || r.type === "music", local = r.local ? fileUrl(r.local) : null;
	const pv = document.createElement("div"); pv.id = "pview";
	pv.innerHTML = `<div class="pvbox"><div class="pvm" id="pvm"><div class="hint">Загружаю…</div></div>
		<div class="pvt" data-notr>${esc(r.title || "")}</div><div class="hint" style="margin:2px 0 10px">${esc(r.src || "")}${r.credit ? " · " + esc(r.credit) : ""}${r.dur ? " · " + fmt(r.dur) : ""}</div>
		<div class="row"><button class="btn main" id="pvAdd" style="flex:1">＋ Добавить в монтаж (${fmtTC(P.t, true)})</button><button class="btn" id="pvClose">Закрыть</button></div></div>`;
	document.body.appendChild(pv);
	const close = () => { const m = $("#pvm video,#pvm audio"); if (m) m.pause(); pv.remove(); };
	pv.onclick = e => { if (e.target === pv) close(); };
	$("#pvClose").onclick = close;
	$("#pvAdd").onclick = () => { if (!ED) return toast("Сначала открой монтаж"); close(); dropInsertResult(r, P.t, null); };
	let url = local || r.preview || r.url;
	if (!local && (r.type === "video" || r.yt)) { const p = await api("/api/insert/preview", { item: r }); if (p.error) { $("#pvm").innerHTML = `<div class="hint" style="color:var(--bad)">Не открылось: ${esc(p.error)}</div>`; return; } url = p.url; }
	if (!document.body.contains(pv)) return;
	const m = $("#pvm");
	if (isA) m.innerHTML = `<div class="pvaud">${r.thumb ? `<img src="${esc(r.thumb)}">` : "🎵"}</div><audio src="${esc(url)}" controls autoplay></audio>`;
	else if (r.type === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(url)) m.innerHTML = `<video src="${esc(url)}" controls autoplay playsinline></video>`;
	else m.innerHTML = `<img src="${esc(url)}">`;
}
async function dropInsertResult(r, at, track, btn) {
	if (!ED) return toast("Сначала открой монтаж");
	if (r.local) { const d = await api("/api/insert/fetch", { item: Object.assign({}, r, { url: r.local }) }); if (d.state === "готово") return addInsert(d.result, at, track); }
	if (btn) { btn.disabled = true; btn.textContent = "…"; }
	const j = await api("/api/insert/fetch", { item: r });
	if (j.state === "готово") { addInsert(j.result, at, track); if (btn) { btn.textContent = "＋"; btn.disabled = false; } return; }
	if (j.error) { toast(j.error); if (btn) { btn.disabled = false; btn.textContent = "＋"; } return; }
	startJob(j); toast("Скачиваю…"); pendingIns[j.id] = { at, track, btn: btn || { set disabled(v) {}, set textContent(v) {} } };
}
// ---------------------------------------------------------------- Текст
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
	box.innerHTML = `<button class="btn main" id="tNew" style="width:100%;margin-bottom:8px">＋ Добавить текст</button>
		<div class="pgrid">${TPRESETS.map(([n, p], i) => `<div class="pbtn" data-i="${i}" title="Клик — добавить, или перетащи на таймлайн"><b style="font-family:'${p.family || S.субтитры.шрифт}';color:${p.color};${p.bg ? `background:${p.bg};padding:0 4px;border-radius:4px` : p.glow ? `text-shadow:0 0 8px ${p.glow_color}` : p.d3 ? `text-shadow:3px 3px 0 ${p.d3_color}` : "text-shadow:2px 2px 0 #000"}">Аа</b>${n}</div>`).join("")}</div>`;
	$("#tNew").onclick = () => { if (!ED) return toast("Сначала открой монтаж"); addText({}); };
	$$("#libBody .pbtn").forEach(b => { const p = TPRESETS[+b.dataset.i][1]; dragData(b, { kind: "text", pre: p }); b.onclick = () => { if (!ED) return toast("Сначала открой монтаж"); addText(p); }; });
}
// ---------------------------------------------------------------- Переходы
function viewTransLib(box) {
	const ic = { "вспышка": "⚡", "затемнение": "◐", "зум": "🔍", "глитч": "▦", "свайп": "≋", "вращение": "↻", "тряска": "〰", "засвет": "☀", "переворот 3D": "⟲", "пиксели удар": "▩" };
	box.innerHTML = `<div class="hint" style="margin-top:0">Клик — на стык рядом с курсором (или на выбранные). Можно перетащить на стык ◇ на таймлайне.</div>
		<div class="lsec">Плавные (кадры смешиваются)</div>
		<div class="pgrid">${TRANS_X.map(t => `<div class="pbtn" data-t="${esc(t)}"><b>⧉</b>${esc(t)}</div>`).join("")}</div>
		<div class="lsec">Резкие (эффект на стыке)</div>
		<div class="pgrid">${TRANS_P.map(t => `<div class="pbtn" data-t="${esc(t)}"><b>${ic[t] || "◆"}</b>${esc(t)}</div>`).join("")}</div>
		<div class="row" style="margin-top:8px"><button class="btn" id="trRnd">🎲 Случайные везде</button><button class="btn" id="trNone">Убрать все</button></div>`;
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
// ---------------------------------------------------------------- Эффекты
function viewFxLib(box) {
	const cat = libSub.fx || "Все";
	if (cat === "Голос") {
		box.innerHTML = `<div class="hint" style="margin-top:0">Голос для выделенных кусков (или куска под курсором). Shift+клик — всем.</div><div class="pgrid">${VOICES.map(v => `<div class="pbtn" data-voice="${esc(v)}"><b>🎙</b>${esc(v)}</div>`).join("")}</div>`;
		$$("#libBody [data-voice]").forEach(b => b.onclick = e => { if (!ED) return; const l = e.shiftKey ? ED.clips : selClips(); if (!l.length) return; pushHist(); l.forEach(c => c.voice = b.dataset.voice); afterChange(); toast(`Голос «${b.dataset.voice}» → ${l.length}`); });
		return;
	}
	const list = FXLIST.filter(f => cat === "Все" || f.cat === cat);
	box.innerHTML = `<div class="hint" style="margin-top:0">Клик — к выбранному куску. Перетащи на пустую дорожку V2+ — эффект на отрезок времени.</div>
		<div class="fgrid">${list.map(f => `<div class="fxc" data-fx="${f.id}" title="${esc(f.cat)}"><div class="fxt" style="${fxIconCss(f.id)}"></div><span>${esc(f.name)}</span></div>`).join("")}</div>`;
	$$("#libBody [data-fx]").forEach(b => { dragData(b, { kind: "fx", id: b.dataset.fx }); b.onclick = e => applyFx(b.dataset.fx, e.shiftKey); });
}
function fxIconCss(id) { const f = FXPREV[id] || {}; const im = FXTHUMB ? `background-image:url('${FXTHUMB}');` : ""; return im + (f.css ? `filter:${f.css}` : ""); }
let FXTHUMB = "";
function applyFx(id, all) {
	if (!ED) return toast("Сначала открой монтаж");
	const lay = selected().filter(x => x.type === "fx");
	if (lay.length) { pushHist(); lay.forEach(x => (x.o.fx = x.o.fx || []).push({ id, k: (FXCAT[id].p || {}).k ?? 0.7 })); afterChange(); return toast("Эффект добавлен в слой"); }
	const l = all ? ED.clips : selClips(); if (!l.length) return addFxLayer(id, P.t);
	pushHist(); l.forEach(c => (c.fx = c.fx || []).push(Object.assign({ id }, FXCAT[id].p || {}))); afterChange(); toast(`«${FXCAT[id].name}» → ${l.length > 1 ? l.length + " кусков" : "кусок"}`);
	if (sel && sel.type === "clip") { PTAB.clip = "Эффекты"; renderPanel(); }
}
// ---------------------------------------------------------------- Шаблоны
function viewProfiles(box) {
	box.innerHTML = `<div class="hint" style="margin-top:0">Под твой контент: раскладка, субтитры, зумы, паузы, стартовые эффекты.</div>
		<div class="plist">${Object.entries(PROFILES).map(([id, p]) => `<div class="prof ${S.общее.профиль === id ? "on" : ""}" data-p="${id}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></div>`).join("")}</div>
		<label class="sw" style="margin-top:10px"><span>Применить и к открытому монтажу</span><input type="checkbox" id="pEd" checked></label>`;
	$$("#libBody .prof").forEach(el => el.onclick = async () => {
		const r = await api("/api/profile/apply", { id: el.dataset.p, edit: ED && $("#pEd").checked ? (await saveNow(), ED.id) : null });
		S = r.settings; buildSettings(STATE); if (r.edit) { pushHist(); ED = r.edit; afterChange(false); }
		renderLibrary(); dirty = true; toast("Шаблон: " + PROFILES[el.dataset.p].name);
	});
}
// ---------------------------------------------------------------- ссылки и файлы
const isVod = u => /twitch\.tv\/videos\/|twitch\.tv\/[^/]+\/v\/|youtube\.com\/(watch|live)|youtu\.be\//i.test(u);
const isChannel = u => /twitch\.tv\/[A-Za-z0-9_]{2,25}\/?(videos\/?)?(\?.*)?$/i.test(u.trim()) && !/twitch\.tv\/videos\//i.test(u);
let dropBound = false;
function bindAdd() {
	const al = $("#addLink");
	if (al) {
		al.onclick = async () => {
			const url = $("#link").value.trim(); if (!url) return; $("#link").value = "";
			if (isVod(url) || isChannel(url)) { openStreamView(url); return; }
			startJob(await api("/api/link", { url })); toast("Скачиваю…");
		};
		$("#link").onkeydown = e => { e.stopPropagation(); if (e.key === "Enter") al.click(); };
	}
	const os = $("#openStream"); if (os) os.onclick = () => openStreamView("");
	if (dropBound) return; dropBound = true;
	["dragenter", "dragover"].forEach(ev => document.addEventListener(ev, e => e.preventDefault()));
	document.addEventListener("drop", async e => {
		if (e.target.closest && (e.target.closest("#tlc") || e.target.closest("#ires"))) return;
		e.preventDefault();
		for (const f of e.dataTransfer.files) {
			toast("Загружаю " + f.name + "…");
			const r = await upload("/api/upload?name=" + encodeURIComponent(f.name), f);
			if (r.error) toast(r.error); else { await refresh(true); toast("Видео в «Медиа» — перетащи его на таймлайн"); }
		}
	});
}
