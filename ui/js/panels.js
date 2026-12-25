// ================================================================== панель «Свойства» (как Effect Controls в Премьере)
const LAYOUTS = ["разделить", "кружок", "игра", "аватар", "весь кадр", "два спикера", "камера сверху"];
const LAYNAME = { "разделить": "контент + камера", "кружок": "кружок с камерой", "игра": "только контент", "аватар": "камера крупно", "весь кадр": "весь кадр", "два спикера": "два спикера", "камера сверху": "камера сверху" };
const opts = (list, v, names) => list.map(o => `<option value="${esc(o)}" ${o === (v ?? list[0]) ? "selected" : ""}>${esc((names || {})[o] || o)}</option>`).join("");
const OPEN = Object.assign({ "Кусок": true, "Движение": true, "Эффекты": true, "Текст": true, "Звук": false, "Цвет": false, "Анимация": true, "Вставка": true }, (() => { try { return JSON.parse(localStorage.getItem("cf.sec") || "{}"); } catch (e) { return {}; } })());
const sec = (title, body, extra = "") => `<div class="sec ${OPEN[title] === false ? "closed" : ""}" data-sec="${esc(title)}"><h4>${esc(title)}${extra}</h4><div class="sb2">${body}</div></div>`;
// разделы панели показываются вкладками: одна открыта, остальные — по клику (как в CapCut)
const PTAB = (() => { try { return JSON.parse(localStorage.getItem("cf.ptab") || "{}"); } catch (e) { return {}; } })();
function bindSecs() {
	let secs = $$("#panel .sec"); if (!secs.length) return;
	const ex = secs.find(x => x.dataset.sec === "Точно"); if (ex && secs.length > 1) { secs[secs.length - 1].after(ex); secs = $$("#panel .sec"); }
	const kind = (sel && sel.type) || "edit", names = secs.map(x => x.dataset.sec);
	let act = names.includes(PTAB[kind]) ? PTAB[kind] : names[0];
	const bar = document.createElement("div"); bar.className = "stabs";
	bar.innerHTML = secs.map(x => `<button data-s="${esc(x.dataset.sec)}" class="${x.dataset.sec === act ? "on" : ""}">${x.querySelector("h4").innerHTML}</button>`).join("");
	secs[0].parentNode.insertBefore(bar, secs[0]);
	const show = n => { act = n; secs.forEach(x => x.classList.toggle("act", x.dataset.sec === n)); bar.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.s === n)); };
	bar.querySelectorAll("button").forEach(b => b.onclick = () => { PTAB[kind] = b.dataset.s; try { localStorage.setItem("cf.ptab", JSON.stringify(PTAB)); } catch (x) {} show(b.dataset.s); });
	show(act);
}
const LAYICON = { "разделить": "⬒", "кружок": "◉", "игра": "▣", "аватар": "☺", "весь кадр": "▭", "два спикера": "⊟", "камера сверху": "⬓" };
// маленький исходный кадр с рамками «контент» и «камера» этого куска
function srcBoxHTML(c) {
	const lay = c.layout || "разделить", needA = !["игра", "весь кадр"].includes(lay), needG = !["аватар", "весь кадр"].includes(lay);
	return `<div class="msrc" id="msrc"><canvas id="msrcC"></canvas>
		${needG ? `<div class="rect g" data-k="rg"><span>КОНТЕНТ</span><div class="h"></div></div>` : ""}${needA ? `<div class="rect a" data-k="ra"><span>КАМЕРА</span><div class="h"></div></div>` : ""}</div>
		<div class="row wrap" style="margin-top:6px"><button class="btn xs" id="rgAll" title="Эти рамки — всем кускам из этого видео">→ всем кускам</button><button class="btn xs" id="rgGlob" title="Сделать общей раскладкой (для новых монтажей тоже)">→ по умолчанию</button><button class="btn xs" id="rgReset" ${c.rg || c.ra ? "" : "disabled"}>↺ сбросить</button></div>
		<div class="hint" style="margin-top:4px">Или прямо на видео: тяни картинку внутри рамки, колёсико — приблизить.</div>`;
}
function bindSrcBox(c) {
	const box = $("#msrc"); if (!box) return;
	const v = vidFor(c.src), cv = $("#msrcC");
	const place = () => { const W = box.clientWidth, H = box.clientHeight; box.querySelectorAll(".rect").forEach(e => { const k = e.dataset.k, r = c[k] || S.раскладка[k === "rg" ? "игра" : "аватар"]; Object.assign(e.style, { left: r.x * W + "px", top: r.y * H + "px", width: r.w * W + "px", height: r.h * H + "px" }); e.classList.toggle("own", !!c[k]); }); };
	const draw = () => { if (!v || !v.videoWidth) return; box.style.aspectRatio = v.videoWidth + "/" + v.videoHeight; cv.width = 320; cv.height = Math.round(320 * v.videoHeight / v.videoWidth); cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height); place(); };
	draw(); if (v && !v.videoWidth) v.addEventListener("loadeddata", draw, { once: true }); requestAnimationFrame(place);
	box.querySelectorAll(".rect").forEach(el => el.onpointerdown = e => {
		e.preventDefault(); el.setPointerCapture(e.pointerId); const k = el.dataset.k, W = box.clientWidth, H = box.clientHeight, snap = JSON.stringify(ED);
		const r0 = { ...(c[k] || S.раскладка[k === "rg" ? "игра" : "аватар"]) }, x0 = e.clientX, y0 = e.clientY, rs = e.target.classList.contains("h");
		el.onpointermove = m => { const dx = (m.clientX - x0) / W, dy = (m.clientY - y0) / H, r = c[k] = c[k] || { ...r0 };
			if (rs) { r.w = clamp(r0.w + dx, .04, 1 - r0.x); r.h = clamp(r0.h + dy, .04, 1 - r0.y); } else { r.x = clamp(r0.x + dx, 0, 1 - r0.w); r.y = clamp(r0.y + dy, 0, 1 - r0.h); }
			for (const q of ["x", "y", "w", "h"]) r[q] = Math.round(r[q] * 1000) / 1000; place(); dirty = true; };
		el.onpointerup = () => { el.onpointermove = null; if (c[k]) { hist.push(snap); fut = []; saveEdit(); $("#rgReset").disabled = false; } };
	});
	$("#rgAll").onclick = () => { pushHist(); ED.clips.forEach(x => { if (x.src === c.src) { if (c.rg) x.rg = { ...c.rg }; else delete x.rg; if (c.ra) x.ra = { ...c.ra }; else delete x.ra; } }); afterChange(); toast("Рамки → всем кускам этого видео"); };
	$("#rgGlob").onclick = () => { if (c.rg) S.раскладка.игра = { ...c.rg }; if (c.ra) S.раскладка.аватар = { ...c.ra }; saveSettings(); pushHist(); ED.clips.forEach(x => { delete x.rg; delete x.ra; }); afterChange(); toast("Сохранено как общая раскладка"); };
	$("#rgReset").onclick = () => { pushHist(); delete c.rg; delete c.ra; afterChange(); };
}
let snapP = null;
const beg = () => { if (!snapP) snapP = JSON.stringify(ED); };
const end = () => { if (snapP) { hist.push(snapP); fut = []; } snapP = null; afterChange(); };
function bindNum(sel_, get, set, live) {
	$$(sel_).forEach(i => { i.onfocus = i.onpointerdown = beg; i.oninput = () => { set(i, i.type === "checkbox" ? i.checked : i.tagName === "SELECT" || i.type === "color" || i.type === "text" ? i.value : +i.value); const vv = i.parentNode.querySelector(".vv"); if (vv && i.type === "range") vv.textContent = i.dataset.fmt ? i.dataset.fmt.replace("{}", (+i.value).toFixed(+i.dataset.d || 0)) : i.value; dirty = true; if (window.TL) TL.needStatic = true; live && live(); }; i.onchange = end; i.onkeydown = e => e.stopPropagation(); });
}
function renderPanel() {
	const box = $("#panel"); if (!box || !ED) return;
	if (panel === "export") return viewExport(box);
	const items = selected();
	if (msel.size > 1 && items.length > 1) return groupPanel(box, items);
	const it = sel && objOf(sel.type, sel.id);
	if (!it) return editPanel(box);
	if (sel.type === "clip") return clipPanel(box, it);
	if (sel.type === "trans") return transPanel(box, it);
	if (sel.type === "zoom") return zoomPanel(box, it);
	if (sel.type === "text") return textPanel(box, it);
	if (sel.type === "sub") return subPanel(box, it);
	if (sel.type === "ins") return insPanel(box, it);
	if (sel.type === "fx") return fxLayerPanel(box, it);
}
// ---------------------------------------------------------------- ключевые кадры
const PROPS = { s: ["Масштаб", "%", 5, 400, 1, 100], x: ["X", "px", -2000, 4000, 1, 0], y: ["Y", "px", -2000, 4000, 1, 0], r: ["Поворот", "°", -720, 720, 1, 0], o: ["Прозрачность", "", 0, 1, 0.01, 1], v: ["Громкость (ключи)", "", 0, 2, 0.01, 1] };
function baseOf(o, p, type) { const [W, H] = fmtWH(); if (type === "clip") return PROPS[p][5]; return { x: o.x ?? W / 2, y: o.y ?? H / 3, r: o.rot || 0, o: o.op ?? 1, s: 100, v: 1 }[p]; }
function kfRows(o, type, props) {
	const lt = P.t - o.start, inside = lt >= -1e-3 && lt <= iDur(type, o) + 1e-3;
	return `<div class="kfhint">${inside ? `◆ — анимация. Курсор: ${fmtTC(lt, true)} от начала` : "Поставь курсор на элемент, чтобы ставить ключи"}</div>` + props.map(p => {
		const [name, unit, mn, mx, st] = PROPS[p], keys = kfKeys(o, p), on = keys.length > 0, here = keys.some(k => Math.abs(k[0] - lt) < 1 / 60);
		const v = on ? kfAt(o, p, lt, baseOf(o, p, type)) : baseOf(o, p, type);
		const [W, H] = fmtWH(), lo = p === "x" && type !== "clip" ? -W / 2 : p === "y" && type !== "clip" ? -H / 2 : mn, hi = p === "x" && type !== "clip" ? W * 1.5 : p === "y" && type !== "clip" ? H * 1.5 : mx;
		return `<div class="kfr"><button class="kfb ${on ? "on" : ""} ${here ? "here" : ""}" data-kft="${p}" title="${on ? "Анимация включена — клик выключит (ключи удалятся)" : "Включить анимацию: ключ в текущем времени"}">◆</button><span>${name}</span>
			<input type="range" data-kf="${p}" min="${lo}" max="${hi}" step="${st}" value="${(+v).toFixed(3)}"><input type="number" data-kfn="${p}" step="${st}" value="${(+v).toFixed(p === "o" || p === "v" ? 2 : 0)}">
			${on ? `<button class="btn xs" data-kfp="${p}" title="К предыдущему ключу">◀</button><button class="btn xs" data-kfa="${p}" title="${here ? "Удалить ключ здесь" : "Добавить ключ здесь"}">${here ? "−" : "＋"}</button><button class="btn xs" data-kfnx="${p}" title="К следующему ключу">▶</button>
			<button class="btn xs ${keys.some(k => k[2]) ? "on" : ""}" data-kfe="${p}" title="Плавно (ease) — между ключами">∿</button>` : ""}</div>`;
	}).join("");
}
function bindKf(o, type) {
	const lt = () => +(P.t - o.start).toFixed(3);
	const apply = (p, v) => {
		o.kf = o.kf || {}; const keys = o.kf[p];
		if (keys && keys.length) { const t = lt(); const k = keys.find(k => Math.abs(k[0] - t) < 1 / 60); if (k) k[1] = v; else { keys.push([clamp(t, 0, iDur(type, o)), v]); keys.sort((a, b) => a[0] - b[0]); } }
		else if (type === "clip") { o.kf[p] = [[0, v]]; }
		else if (p === "s") { if (type === "text") o.size = clamp(Math.round((o.size || 80) * v / 100), 10, 600); else o.w = clamp(Math.round((o.w || 600) * v / 100), 16, 6000); }
		else if (p === "r") o.rot = v; else if (p === "o") o.op = v; else if (p === "v") o.vol = v; else o[p] = v;
	};
	$$("#panel [data-kf]").forEach(i => { i.onpointerdown = beg; i.oninput = () => { apply(i.dataset.kf, +i.value); const n = $(`#panel [data-kfn="${i.dataset.kf}"]`); if (n) n.value = (+i.value).toFixed(2); dirty = true; }; i.onchange = () => { end(); }; });
	$$("#panel [data-kfn]").forEach(i => { i.onfocus = beg; i.onkeydown = e => e.stopPropagation(); i.onchange = () => { beg(); apply(i.dataset.kfn, +i.value); end(); }; });
	$$("#panel [data-kft]").forEach(b => b.onclick = () => { const p = b.dataset.kft; pushHist(); o.kf = o.kf || {}; if ((o.kf[p] || []).length) delete o.kf[p]; else { const t = clamp(lt(), 0, iDur(type, o)); o.kf[p] = [[t, +(+(type === "clip" ? PROPS[p][5] : baseOf(o, p, type))).toFixed(3)]]; } afterChange(); });
	$$("#panel [data-kfa]").forEach(b => b.onclick = () => { const p = b.dataset.kfa, t = lt(), keys = o.kf[p]; pushHist(); const i = keys.findIndex(k => Math.abs(k[0] - t) < 1 / 60); if (i >= 0) { keys.splice(i, 1); if (!keys.length) delete o.kf[p]; } else { keys.push([clamp(t, 0, iDur(type, o)), +kfAt(o, p, t, baseOf(o, p, type)).toFixed(3)]); keys.sort((a, b) => a[0] - b[0]); } afterChange(); });
	$$("#panel [data-kfp]").forEach(b => b.onclick = () => { const k = kfKeys(o, b.dataset.kfp).map(k => k[0]).reverse().find(t => t < lt() - 0.01); if (k != null) { pause(); seek(o.start + k); renderPanel(); } });
	$$("#panel [data-kfnx]").forEach(b => b.onclick = () => { const k = kfKeys(o, b.dataset.kfnx).map(k => k[0]).find(t => t > lt() + 0.01); if (k != null) { pause(); seek(o.start + k); renderPanel(); } });
	$$("#panel [data-kfe]").forEach(b => b.onclick = () => { pushHist(); const keys = o.kf[b.dataset.kfe]; const on = !keys.some(k => k[2]); keys.forEach(k => { k[2] = on; }); afterChange(); });
}
// ---------------------------------------------------------------- стек эффектов
function fxStack(list) {
	const cats = [...new Set(FXLIST.map(f => f.cat))];
	return `<div class="fxs">${(list || []).map((f, i) => { const c = FXCAT[f.id] || { name: f.id, p: {} };
		return `<div class="fxi2 ${f.off ? "off" : ""}"><label class="sw0"><input type="checkbox" data-fxon="${i}" ${f.off ? "" : "checked"}></label><b>${esc(c.name)}</b>
			${"k" in (c.p || {}) ? `<input type="range" data-fxk="${i}" min="0" max="1.5" step="0.05" value="${f.k ?? c.p.k}" title="Сила">` : `<span class="sp"></span>`}
			${"цвет" in (c.p || {}) ? `<select data-fxc="${i}">${opts(["тёплый", "розовый", "синий", "фиолетовый", "золотой"], f.цвет || c.p.цвет)}</select>` : ""}
			${"bpm" in (c.p || {}) ? `<input type="number" data-fxbpm="${i}" min="40" max="200" value="${f.bpm || c.p.bpm}" title="Ударов в минуту" style="width:60px">` : ""}
			<button class="btn xs" data-fxup="${i}" title="Выше">↑</button><button class="btn xs" data-fxdel="${i}" title="Убрать">✕</button></div>`; }).join("") || `<div class="hint" style="margin:0">Эффектов нет. Слева «✨ Эффекты» или здесь:</div>`}
		<select id="fxAdd"><option value="">＋ Добавить эффект…</option>${cats.map(c => `<optgroup label="${esc(c)}">${FXLIST.filter(f => f.cat === c).map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</optgroup>`).join("")}</select></div>`;
}
function bindFx(o) {
	o.fx = o.fx || [];
	$$("#panel [data-fxon]").forEach(i => i.onchange = () => { pushHist(); o.fx[+i.dataset.fxon].off = !i.checked; afterChange(); });
	$$("#panel [data-fxk]").forEach(i => { i.onpointerdown = beg; i.oninput = () => { o.fx[+i.dataset.fxk].k = +i.value; dirty = true; }; i.onchange = end; });
	$$("#panel [data-fxc]").forEach(i => i.onchange = () => { pushHist(); o.fx[+i.dataset.fxc].цвет = i.value; afterChange(); });
	$$("#panel [data-fxbpm]").forEach(i => { i.onkeydown = e => e.stopPropagation(); i.onchange = () => { pushHist(); o.fx[+i.dataset.fxbpm].bpm = +i.value; afterChange(); }; });
	$$("#panel [data-fxup]").forEach(b => b.onclick = () => { const i = +b.dataset.fxup; if (!i) return; pushHist(); [o.fx[i - 1], o.fx[i]] = [o.fx[i], o.fx[i - 1]]; afterChange(); });
	$$("#panel [data-fxdel]").forEach(b => b.onclick = () => { pushHist(); o.fx.splice(+b.dataset.fxdel, 1); afterChange(); });
	const a = $("#fxAdd"); if (a) a.onchange = () => { if (!a.value) return; pushHist(); o.fx.push(Object.assign({ id: a.value }, (FXCAT[a.value] || {}).p || {})); afterChange(); };
}
// ---------------------------------------------------------------- монтаж целиком (ничего не выбрано)
function editPanel(box) {
	const [W, H] = fmtWH(), sy = ED.sub_y ?? Math.round(subY(W, H));
	box.innerHTML = `<div class="f"><label>Название монтажа</label><input type="text" id="ename" value="${esc(ED.name)}"></div>
		<div class="grid2"><span>Формат кадра</span><select id="eFmt">${opts(Object.keys(FMT), ED.format || "9:16", { "9:16": "9:16 — Shorts, TikTok, Reels", "1:1": "1:1 — квадрат", "4:5": "4:5 — лента Instagram", "16:9": "16:9 — YouTube" })}</select>
		<span>Длина</span><b>${fmtTC(dur(), true)}${dur() > 60 && (ED.format || "9:16") === "9:16" ? " · для Shorts лучше до минуты" : ""}</b>
		${ED.io ? `<span>In – Out</span><b>${fmtTC(ED.io[0], true)} – ${fmtTC(ED.io[1], true)} <button class="btn xs" id="eIO">✕</button></b>` : ""}
		<span>Субтитры в этом монтаже</span><label class="sw" style="margin:0"><span></span><input type="checkbox" id="eSubs" ${ED.subs_off ? "" : "checked"}></label>
		<span>Высота субтитров</span><div class="row"><input type="range" id="eSubY" min="${Math.round(H * .08)}" max="${Math.round(H * .95)}" step="2" value="${sy}"><button class="btn xs" id="eSubYr" title="Как в настройках">↺</button></div></div>
		<div class="hint">Клик по видео — выбрать кусок и двигать картинку прямо на нём. Клавиши: «⊞ Вид → ⌨ Клавиши».</div>`;
	$("#ename").onchange = () => { ED.name = $("#ename").value.trim() || ED.name; saveEdit(); setTimeout(() => refresh(true), 600); };
	$("#ename").onkeydown = e => e.stopPropagation();
	$("#eFmt").onchange = () => changeFormat($("#eFmt").value);
	const io = $("#eIO"); if (io) io.onclick = () => setIO(-1);
	$("#eSubs").onchange = () => { pushHist(); ED.subs_off = !$("#eSubs").checked; afterChange(); };
	bindNum("#eSubY", null, (i, v) => ED.sub_y = v);
	$("#eSubYr").onclick = () => { pushHist(); delete ED.sub_y; afterChange(); };
}
// ---------------------------------------------------------------- кусок V1
function clipPanel(box, c) {
	const s = SRC[c.src], fr = c.kind === "freeze", cc = c.color || {};
	const CC = [["яркость", -1, 1], ["контраст", -0.8, 1], ["насыщенность", -1, 1.5], ["гамма", -0.8, 0.8], ["температура", -1, 1], ["оттенок", -1, 1], ["резкость", 0, 1], ["виньетка", 0, 1]];
	const SP = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];
	box.innerHTML = `<div class="ptitle"><b>${fr ? "❄ Стоп-кадр" : "🎞 Кусок"}</b><span>${fmtTC(clen(c), true)}${c.off ? " · <b style='color:var(--bad)'>выключен</b>" : ""}</span><small data-notr title="${esc(c.src)}">${esc(c.src.replace(/\.[^.]+$/, ""))}</small></div>`
		+ sec("Видео", `<div class="lsub">Раскладка</div><div class="laygrid">${LAYOUTS.map(l => `<button class="lb ${l === (c.layout || "разделить") ? "on" : ""}" data-lay="${esc(l)}"><b>${LAYICON[l] || "▣"}</b>${esc(LAYNAME[l] || l)}</button>`).join("")}</div>
			<div class="lsub">Что показывать из видео</div>${srcBoxHTML(c)}
			${fr ? "" : `<div class="lsub">Скорость</div><div class="spgrid">${SP.map(v => `<button class="${Math.abs((c.speed || 1) - v) < 1e-3 ? "on" : ""}" data-sp="${v}">${v}×</button>`).join("")}</div>
			<label class="sw" style="margin-top:6px"><span>Задом наперёд</span><input type="checkbox" data-c="reverse" ${c.reverse ? "checked" : ""}></label>`}
			<div class="lsub">Движение и масштаб <small>◆ — анимация по времени</small></div>${kfRows(c, "clip", ["s", "x", "y", "r"])}`)
		+ sec("Точно", `<div class="grid2">
			<span>На таймлайне с</span><input type="number" step="0.033" data-c="start" value="${(+c.start).toFixed(3)}">
			${fr ? `<span>Длина, с</span><input type="number" step="0.1" min="0.1" data-c="hold" value="${c.hold}">`
				: `<span>Из исходника: начало</span><input type="number" step="0.033" data-c="in" value="${(+c.in).toFixed(3)}"><span>конец</span><input type="number" step="0.033" data-c="out" value="${(+c.out).toFixed(3)}">
			<span>Скорость</span><div class="row"><input type="range" data-c="speed" min="0.1" max="4" step="0.05" value="${c.speed}" data-fmt="{}×" data-d="2"><b class="vv">${c.speed}×</b></div>
`}</div>`)
		+ sec("Эффекты", fxStack(c.fx), ` <small>${(c.fx || []).length || ""}</small>`)
		+ sec("Цвет", `<div class="grid2">${CC.map(([k, a, b]) => `<span>${k}</span><div class="row"><input type="range" data-cc="${k}" min="${a}" max="${b}" step="0.02" value="${cc[k] || 0}" data-fmt="{}" data-d="2"><b class="vv">${(+(cc[k] || 0)).toFixed(2)}</b></div>`).join("")}
			<span>Фильтр (старый)</span><select data-c="filter">${opts(FILTERS, c.filter)}</select></div><button class="btn xs" id="ccReset" style="margin-top:6px">Сбросить цвет</button>`)
		+ (fr ? "" : sec("Звук", `<div class="grid2">
			<span>Громкость</span><div class="row"><input type="range" data-c="vol" min="0" max="2" step="0.05" value="${c.vol ?? 1}" data-fmt="{}" data-d="2"><b class="vv">${c.vol ?? 1}</b></div>
			<span>Без звука</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-c="mute" ${c.mute ? "checked" : ""}></label>
			<span>Голос</span><select data-c="voice">${opts(VOICES, c.voice || "нет")}</select>
			<span>Появление / затухание, с</span><div class="row"><input type="number" step="0.1" min="0" max="5" data-c="fadein" value="${c.fadein || 0}"><input type="number" step="0.1" min="0" max="5" data-c="fadeout" value="${c.fadeout || 0}"></div></div>` + kfRows(c, "clip", ["v"])))
		+ `<div class="row wrap pact"><button class="btn sm" id="cSplit">✂ Разрезать</button><button class="btn sm" id="cFrz">❄ Стоп-кадр</button><button class="btn sm" id="cDup">⧉ Дубль</button>
			<button class="btn sm" id="cAll" title="Раскладка, эффекты, цвет, звук → всем кускам">Настройки → всем</button><button class="btn sm" id="cPip" title="Перенести на V2 как картинку в картинке">⧉ На V2</button><button class="btn sm" id="cDel">🗑</button></div>`;
	bindSecs(); bindKf(c, "clip"); bindFx(c); bindSrcBox(c);
	$$("#panel [data-lay]").forEach(b => b.onclick = () => { pushHist(); c.layout = b.dataset.lay; afterChange(); });
	$$("#panel [data-sp]").forEach(b => b.onclick = () => { pushHist(); c.speed = +b.dataset.sp; afterChange(); });
	bindNum("#panel [data-c]", null, (i, v) => {
		const f = i.dataset.c, sd = s && s.info ? s.info.dur : 1e9;
		if (f === "in") c.in = clamp(v, 0, c.out - 0.05); else if (f === "out") c.out = clamp(v, c.in + 0.05, sd); else if (f === "start") c.start = Math.max(0, v);
		else if (f === "hold") c.hold = Math.max(0.1, v); else c[f] = v;
		if (f === "vol" || f === "mute") seek(P.t);
	});
	bindNum("#panel [data-cc]", null, (i, v) => { c.color = c.color || {}; c.color[i.dataset.cc] = v; });
	$("#ccReset").onclick = () => { pushHist(); delete c.color; c.filter = "нет"; afterChange(); };
	$("#cSplit").onclick = () => splitAt(P.t, false); $("#cDel").onclick = () => delSel(false); $("#cFrz").onclick = freezeHere; $("#cDup").onclick = dupSel;
	$("#cPip").onclick = () => { pushHist(); changeTrack({ type: "clip", o: c }, "V1", 1); afterChange(); };
	$("#cAll").onclick = () => { pushHist(); for (const x of ED.clips) if (x !== c && x.kind !== "freeze") { for (const f of ["vol", "mute", "voice", "layout", "filter", "fadein", "fadeout"]) if (c[f] != null) x[f] = c[f]; x.fx = JSON.parse(JSON.stringify(c.fx || [])); x.color = c.color ? { ...c.color } : undefined; } afterChange(); toast("Применено ко всем кускам"); };
}
function groupPanel(box, items) {
	const cl = items.filter(x => x.type === "clip").map(x => x.o);
	box.innerHTML = `<div class="title">Выделено: ${items.length}${cl.length ? ` (кусков: ${cl.length})` : ""}</div>
		${cl.length ? `<div class="grid2"><span>Раскладка</span><select id="gLay"><option value="">—</option>${opts(LAYOUTS, "", LAYNAME)}</select>
			<span>Голос</span><select id="gVoice"><option value="">—</option>${opts(VOICES, "")}</select>
			<span>Громкость</span><input type="range" id="gVol" min="0" max="2" step="0.05" value="1">
			<span>Эффект всем</span><select id="gFx"><option value="">＋ эффект…</option>${FXLIST.map(f => `<option value="${f.id}">${esc(f.cat)}: ${esc(f.name)}</option>`).join("")}</select>
			<span>Переход между ними</span><select id="gTr"><option value="">—</option>${opts(["нет"].concat(TRANS_X, TRANS_P), "")}</select></div>` : ""}
		<div class="row wrap" style="margin-top:10px"><button class="btn sm" id="gCopy">Копировать</button><button class="btn sm" id="gDup">⧉ Дубль</button><button class="btn sm" id="gOff">Вкл/выкл</button><button class="btn sm" id="gDel">🗑 Удалить</button><button class="btn sm" id="gRip">🗑 Со сдвигом</button></div>`;
	if (cl.length) {
		$("#gLay").onchange = e => { if (!e.target.value) return; pushHist(); cl.forEach(c => c.layout = e.target.value); afterChange(); };
		$("#gVoice").onchange = e => { if (!e.target.value) return; pushHist(); cl.forEach(c => c.voice = e.target.value); afterChange(); };
		$("#gVol").onchange = e => { pushHist(); cl.forEach(c => c.vol = +e.target.value); afterChange(); };
		$("#gFx").onchange = e => { if (!e.target.value) return; pushHist(); cl.forEach(c => (c.fx = c.fx || []).push(Object.assign({ id: e.target.value }, (FXCAT[e.target.value] || {}).p || {}))); afterChange(); };
		$("#gTr").onchange = e => { if (!e.target.value) return; pushHist(); const ids = new Set(cl.map(c => c.id)); joinsJS().forEach(([i]) => { if (ids.has(ED.clips[i].id) && ids.has((ED.clips[i + 1] || {}).id)) ED.clips[i].trans = e.target.value === "нет" ? null : { type: e.target.value, dur: TRANS_X.includes(e.target.value) ? 0.5 : 0.3 }; }); afterChange(); };
	}
	$("#gCopy").onclick = copySel; $("#gDup").onclick = dupSel; $("#gDel").onclick = () => delSel(false); $("#gRip").onclick = () => delSel(true);
	$("#gOff").onclick = () => { pushHist(); items.forEach(x => x.o.off = !x.o.off); afterChange(); };
}
function transPanel(box, c) {
	const tr = c.trans || {}, ty = tr.type || "нет", xf = TRANS_X.includes(ty);
	box.innerHTML = `<div class="title">Переход после «${esc(c.src.replace(/\.[^.]+$/, "").slice(0, 30))}»</div>
		<div class="grid2"><span>Тип</span><select id="tTy"><option value="нет">нет</option><optgroup label="Наплыв (смешивание)">${opts(TRANS_X, ty)}</optgroup><optgroup label="Удар на стыке">${opts(TRANS_P, ty)}</optgroup></select>
		<span>Длительность, с</span><div class="row"><input type="range" id="tDur" min="0.1" max="2" step="0.05" value="${tr.dur || (xf ? 0.5 : 0.3)}" data-fmt="{} с" data-d="2"><b class="vv">${tr.dur || (xf ? 0.5 : 0.3)} с</b></div></div>
		<div class="row wrap" style="margin-top:8px"><button class="btn sm" id="tAll">→ на все стыки</button><button class="btn sm" id="tRnd">🎲 Случайные</button><button class="btn sm" id="tNone">Убрать</button><button class="btn sm" id="tPrev">▶ Посмотреть</button></div>
		<div class="hint">${xf ? "Наплыв берёт видео за краями кусков (как в Премьере). Если видео за краем нет — кадр на мгновение замирает." : "Удар не меняет длину ролика: эффект прямо на стыке."} Точный вид — «◎ Точный кадр».</div>`;
	$("#tTy").onchange = () => { pushHist(); const v = $("#tTy").value; c.trans = v === "нет" ? null : { type: v, dur: TRANS_X.includes(v) ? 0.5 : 0.3 }; afterChange(); };
	bindNum("#tDur", null, (i, v) => { c.trans = c.trans || { type: "растворение" }; c.trans.dur = v; });
	$("#tAll").onclick = () => { pushHist(); joinsJS().forEach(([i]) => ED.clips[i].trans = ty === "нет" ? null : { type: ty, dur: tr.dur }); afterChange(); toast("Переход на всех стыках"); };
	$("#tRnd").onclick = () => { pushHist(); const all = TRANS_X.concat(TRANS_P); joinsJS().forEach(([i]) => { const t = all[Math.floor(Math.random() * all.length)]; ED.clips[i].trans = { type: t, dur: TRANS_X.includes(t) ? 0.5 : 0.3 }; }); afterChange(); };
	$("#tNone").onclick = () => { pushHist(); c.trans = null; afterChange(); };
	$("#tPrev").onclick = () => { seek(Math.max(0, c.start + clen(c) - 1)); play(); };
}
function zoomPanel(box, z) {
	box.innerHTML = `<div class="title">🔍 Зум</div><div class="grid2">
		<span>Начало, с</span><input type="number" step="0.05" data-z="start" value="${z.start}"><span>Длина, с</span><input type="number" step="0.05" data-z="dur" value="${z.dur}">
		<span>Сила</span><div class="row"><input type="range" data-z="amount" min="0.02" max="0.8" step="0.01" value="${z.amount ?? S.зумы.сила}" data-fmt="{}" data-d="2"><b class="vv">${z.amount ?? S.зумы.сила}</b></div>
		<span>Тряска</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-z="shake" ${z.shake ? "checked" : ""}></label></div>
		<div class="row" style="margin-top:10px"><button class="btn sm" id="zDel">🗑 Удалить</button></div>`;
	bindNum("#panel [data-z]", null, (i, v) => { z[i.dataset.z] = i.dataset.z === "dur" ? Math.max(0.1, v) : v; z.manual = true; });
	$("#zDel").onclick = () => delSel(false);
}
// ---------------------------------------------------------------- текст
function textPanel(box, x) {
	box.innerHTML = `<div class="ptitle"><b>T Текст</b><span>V${x.track || 3}</span></div>
		<textarea data-notr id="txT" rows="2" placeholder="Напиши текст">${esc(x.text)}</textarea>`
		+ sec("Стиль", `<div class="grid2">
		<span>Начало / длина, с</span><div class="row"><input type="number" step="0.05" data-t="start" value="${x.start}"><input type="number" step="0.05" min="0.1" data-t="dur" value="${x.dur}"><button class="btn xs" id="xNow" title="Начало в точку курсора">⇤</button></div>
		<span>Шрифт</span><select data-t="family"><option value="">как у субтитров</option>${FONTS.map(f => `<option value="${esc(f.family)}" ${x.family === f.family ? "selected" : ""}>${esc(f.family)}</option>`).join("")}</select>
		<span>Размер</span><div class="row"><input type="range" min="20" max="320" step="2" data-t="size" value="${x.size}" data-fmt="{}"><b class="vv">${x.size}</b></div>
		<span>Цвет</span><div class="row color"><input type="color" data-t="color" value="${x.color || "#FFFFFF"}"><label class="sw0"><input type="checkbox" data-t="bold" ${x.bold ? "checked" : ""}> <b>Ж</b></label><label class="sw0"><input type="checkbox" data-t="italic" ${x.italic ? "checked" : ""}> <i>К</i></label></div>
		<span>Обводка</span><div class="row color"><input type="color" data-t="stroke_color" value="${x.stroke_color || "#000000"}"><input type="range" min="0" max="30" step="1" data-t="stroke" value="${x.stroke ?? Math.max(3, Math.round(x.size / 14))}"></div>
		<span>Тень</span><input type="range" min="0" max="40" step="1" data-t="shadow" value="${x.shadow ?? Math.round(x.size / 10)}">
		<span>Плашка</span><div class="row color"><label class="sw0"><input type="checkbox" id="xBgOn" ${x.bg ? "checked" : ""}></label><input type="color" id="xBg" value="${x.bg || "#000000"}"></div>
		<span>Неон (свечение)</span><div class="row color"><label class="sw0"><input type="checkbox" data-t="glow" ${x.glow ? "checked" : ""}></label><input type="color" data-t="glow_color" value="${x.glow_color || "#B46CFF"}"></div>
		<span>3D объём</span><div class="row color"><label class="sw0"><input type="checkbox" data-t="d3" ${x.d3 ? "checked" : ""}></label><input type="color" data-t="d3_color" value="${x.d3_color || "#8A2BE2"}"><input type="range" min="2" max="40" step="1" data-t="d3_depth" value="${x.d3_depth || Math.max(4, Math.round(x.size / 8))}" title="Глубина"></div></div>`)
		+ sec("Анимация", `<div class="grid2"><span>Появление</span><select data-t="anim">${opts(TEXT_IN, ({ pop: "выпрыгивание", fade: "наплыв" })[x.anim] || x.anim || "выпрыгивание")}</select>
			<span>Исчезание</span><select data-t="out">${opts(TEXT_OUT, x.out || "нет")}</select></div><button class="btn xs" id="xPrev" style="margin-top:6px">▶ Посмотреть</button>`)
		+ sec("Движение", kfRows(x, "text", ["x", "y", "s", "r", "o"]))
		+ `<div class="hint">Текст двигается мышкой прямо на видео, колёсико — размер.</div>
		<div class="row pact"><button class="btn sm" id="xCenter">По центру</button><button class="btn sm" id="xDel">🗑 Удалить</button></div>`;
	bindSecs(); bindKf(x, "text");
	$("#txT").onfocus = beg; $("#txT").oninput = () => { x.text = $("#txT").value; dirty = true; TL.needStatic = true; }; $("#txT").onchange = end; $("#txT").onkeydown = e => e.stopPropagation();
	bindNum("#panel [data-t]", null, (i, v) => { const f = i.dataset.t; x[f] = v; if (f === "family") { x.font = "mc"; ensureFont(v); } });
	const bg = () => { x.bg = $("#xBgOn").checked ? $("#xBg").value : ""; };
	$("#xBgOn").onchange = () => { pushHist(); bg(); afterChange(); }; $("#xBg").oninput = () => { if ($("#xBgOn").checked) { x.bg = $("#xBg").value; dirty = true; } }; $("#xBg").onchange = () => saveEdit();
	$("#xNow").onclick = () => { pushHist(); x.start = frameT(P.t); afterChange(); };
	$("#xPrev").onclick = () => { seek(x.start); play(); };
	$("#xCenter").onclick = () => { pushHist(); const [W, H] = fmtWH(); x.x = Math.round(W / 2); x.y = Math.round(H / 2); if (x.kf) { delete x.kf.x; delete x.kf.y; } afterChange(); };
	$("#xDel").onclick = () => delSel(false);
}
// ---------------------------------------------------------------- субтитры
function subPanel(box, ch) {
	box.innerHTML = `<div class="title">Субтитр · ${fmtTC(ch.s, true)}</div>
		<div class="hint" style="margin-top:0">Исправь слова. Пробел внутри — разбить на два, пусто — удалить слово. <b>↵</b> — начать с этого слова новую строку.</div>
		<div data-notr class="words">${ch.words.map((w, i) => `<span class="w"><input data-i="${i}" value="${esc(w.raw)}" style="width:${Math.max(3, w.raw.length) + 1.5}ch"><b data-br="${i}" class="${w.br ? "on" : ""}" title="новая строка">↵</b></span>`).join("")}</div>
		<div class="row wrap" style="margin-top:10px"><button class="btn sm" id="sZoom">🔍 Зум на этот субтитр</button><button class="btn sm" id="sText">T Сделать текстом</button></div>
		<div class="hint">Высота, шрифт и стиль субтитров — в «⚙ Настройки → Субтитры» или для этого монтажа: клик по пустому месту таймлайна.</div>`;
	const srcWord = w => { const s = SRC[w.src]; return s.words.find(x => Math.abs(x.s - w.so) < 1e-3); };
	const save = async src => { await api("/api/words", { src, words: SRC[src].words }); computeTW(); renderTimeline(); flashSaved(); };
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
	$("#sZoom").onclick = () => { pushHist(); const z = { id: uid(), start: +ch.s.toFixed(2), dur: +Math.max(0.6, Math.min(2, ch.e - ch.s)).toFixed(2), amount: S.зумы.сила, shake: false, manual: true }; ED.zooms.push(z); afterChange(); toast("Зум добавлен"); };
	$("#sText").onclick = () => addText({ start: +ch.s.toFixed(2), dur: +Math.max(0.8, Math.min(3, ch.e - ch.s)).toFixed(2), text: ch.words.map(w => w.t).join(" "), color: "#FFD43B" });
}
// ---------------------------------------------------------------- вставки
const KIND_ICON = { sound: "🔊", image: "🖼", video: "🎬", music: "🎵", clip: "🎞" };
function insPanel(box, o) {
	const vis = VK(o), aud = !vis || o.kind === "video" || o.kind === "clip", key = o.key || {};
	box.innerHTML = `<div class="ptitle"><b>${KIND_ICON[o.kind]} ${esc((o.title || (o.src || "").replace(/\.[^.]+$/, "")).slice(0, 40))}</b><span>${vis ? "V" : "A"}${o.track || 2}${o.off ? " · <b style='color:var(--bad)'>выключено</b>" : ""}</span>${o.credit ? `<small>${esc(o.credit)}</small>` : ""}</div>`
		+ sec("Вставка", `<div class="grid2">
		<span>Начало, с</span><div class="row"><input type="number" step="0.033" data-i="start" value="${(+o.start).toFixed(3)}"><button class="btn xs" id="iNow" title="Начало в точку курсора">⇤</button></div>
		${o.kind === "music" && o.full ? `<span>Длина</span><span>до конца видео <button class="btn xs" id="iFull">задать</button></span>` : `<span>Длина, с</span><input type="number" step="0.033" min="0.05" data-i="dur" value="${(+o.dur).toFixed(3)}">`}
		${["video", "clip", "sound", "music"].includes(o.kind) ? `<span>С какой секунды файла</span><input type="number" step="0.05" min="0" data-i="in" value="${o.in || 0}">` : ""}
		${vis ? `<span>Вид</span><select data-i="mode"><option value="full" ${o.mode === "full" ? "selected" : ""}>на весь экран</option><option value="overlay" ${o.mode !== "full" ? "selected" : ""}>окошком поверх</option></select>` : ""}
		${vis && o.mode !== "full" ? `<span>Размер, px</span><div class="row"><input type="range" min="40" max="${fmtWH()[0] * 1.5}" step="2" data-i="w" value="${o.w || 600}" data-fmt="{}"><b class="vv">${o.w || 600}</b></div>
			<span>Форма</span><select data-i="shape">${opts(["прямоугольник", "круг"], o.shape || "прямоугольник")}</select>
			<span>Рамка</span><div class="row color"><input type="range" min="0" max="30" step="1" data-i="border" value="${o.border || 0}"><input type="color" data-i="border_color" value="${o.border_color || "#FFFFFF"}"></div>` : ""}
		${aud ? `<span>Громкость</span><div class="row"><input type="range" min="0" max="${o.kind === "music" ? 1 : 2}" step="0.01" data-i="vol" value="${o.vol ?? (o.kind === "music" ? .12 : 1)}" data-fmt="{}" data-d="2"><b class="vv">${o.vol ?? 1}</b></div>` : ""}
		${o.kind === "video" || o.kind === "clip" ? `<span>Звук вставки</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-i="sound" ${o.sound !== false ? "checked" : ""}></label>` : ""}
		${o.kind === "music" ? `<span>Тише, когда говорю</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-i="duck" ${o.duck !== false ? "checked" : ""}></label>
			<span>Тянуть до конца</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-i="full" ${o.full ? "checked" : ""}></label>` : ""}
		${o.kind === "sound" || o.kind === "video" ? `<span>Повторять</span><label class="sw" style="margin:0"><span></span><input type="checkbox" data-i="loop" ${o.loop ? "checked" : ""}></label>` : ""}
		<span>Появление / исчезание, с</span><div class="row"><input type="number" step="0.05" min="0" max="5" data-i="fi" value="${o.fi ?? (o.kind === "music" ? .8 : vis ? .12 : 0)}"><input type="number" step="0.05" min="0" max="5" data-i="fo" value="${o.fo ?? (o.kind === "music" ? 1.5 : vis ? .15 : 0)}"></div></div>`)
		+ (vis && o.mode !== "full" ? sec("Движение", kfRows(o, "ins", ["x", "y", "s", "r", "o"])) : "")
		+ (vis && o.kind !== "image" ? sec("Хромакей", `<div class="grid2"><span>Убрать зелёный фон</span><label class="sw" style="margin:0"><span></span><input type="checkbox" id="kOn" ${key.on ? "checked" : ""}></label>
			<span>Цвет фона</span><input type="color" id="kCol" value="${key.color || "#00FF00"}"><span>Точность</span><input type="range" id="kSim" min="0.05" max="0.6" step="0.01" value="${key.sim ?? 0.28}"><span>Мягкость края</span><input type="range" id="kBl" min="0" max="0.4" step="0.01" value="${key.blend ?? 0.08}"></div><div class="hint">Видно в «◎ Точный кадр» и в готовом видео.</div>`) : "")
		+ (aud ? sec("Звук", kfRows(o, "ins", ["v"])) : "")
		+ `<div class="row wrap pact">${vis && o.mode !== "full" ? `<button class="btn sm" id="iCenter">По центру</button>` : ""}<button class="btn sm" id="iDup">⧉ Дубль</button><button class="btn sm" id="iDel">🗑 Удалить</button></div>`;
	bindSecs(); bindKf(o, "ins");
	bindNum("#panel [data-i]", null, (i, v) => {
		const f = i.dataset.i;
		if (f === "shape") o.shape = v === "круг" ? "круг" : undefined; else if (f === "full") { o.full = v; if (!v) o.dur = +Math.max(0.1, dur() - o.start).toFixed(3); }
		else if (f === "dur") o.dur = Math.max(0.05, v); else if (f === "start" || f === "in") o[f] = Math.max(0, v); else o[f] = v;
	}, () => TL.needStatic = true);
	if ($("#kOn")) { const k = () => { o.key = { on: $("#kOn").checked, color: $("#kCol").value, sim: +$("#kSim").value, blend: +$("#kBl").value }; }; $("#kOn").onchange = () => { pushHist(); k(); afterChange(); }; ["#kCol", "#kSim", "#kBl"].forEach(q => $(q).onchange = () => { pushHist(); k(); afterChange(); }); }
	const ff = $("#iFull"); if (ff) ff.onclick = () => { pushHist(); o.full = false; o.dur = +Math.max(0.1, dur() - o.start).toFixed(3); afterChange(); };
	$("#iNow").onclick = () => { pushHist(); o.start = frameT(P.t); afterChange(); };
	const ce = $("#iCenter"); if (ce) ce.onclick = () => { pushHist(); const [W, H] = fmtWH(); o.x = Math.round(W / 2); o.y = Math.round(H / 2); if (o.kf) { delete o.kf.x; delete o.kf.y; } afterChange(); };
	$("#iDup").onclick = dupSel; $("#iDel").onclick = () => delSel(false);
}
function fxLayerPanel(box, o) {
	box.innerHTML = `<div class="title">✨ Слой-эффект · V${o.track || 2}</div><div class="hint" style="margin-top:0">Действует на всё, что ниже этой дорожки, в своё время (как корректирующий слой в Премьере).</div>`
		+ sec("Эффекты", fxStack(o.fx))
		+ sec("Время", `<div class="grid2"><span>Начало / длина, с</span><div class="row"><input type="number" step="0.033" data-l="start" value="${(+o.start).toFixed(3)}"><input type="number" step="0.033" min="0.1" data-l="dur" value="${(+o.dur).toFixed(3)}"></div>
			<span>Плавно включить / выключить, с</span><div class="row"><input type="number" step="0.05" min="0" max="3" data-l="fi" value="${o.fi || 0}"><input type="number" step="0.05" min="0" max="3" data-l="fo" value="${o.fo || 0}"></div></div>`)
		+ `<div class="row" style="margin-top:10px"><button class="btn sm" id="lAll" title="Растянуть на весь монтаж">↔ На весь монтаж</button><button class="btn sm" id="lDel">🗑 Удалить</button></div>`;
	bindSecs(); bindFx(o);
	bindNum("#panel [data-l]", null, (i, v) => { o[i.dataset.l] = i.dataset.l === "dur" ? Math.max(0.1, v) : Math.max(0, v); });
	$("#lAll").onclick = () => { pushHist(); o.start = 0; o.dur = +dur().toFixed(3); afterChange(); };
	$("#lDel").onclick = () => delSel(false);
}

// ================================================================== экспорт и загрузка заказчику
let CLIENTS = null, EXP = { client: null, targets: null };
async function loadClients() { const r = await api("/api/clients"); CLIENTS = r; return r; }
function viewExport(box) {
	const done = EDITS.find(e => e.id === ED.id && e.done), [W, H] = fmtWH();
	const vurl = lastVideo ? fileUrl(lastVideo) + "?v=" + Date.now() : null, built = !!(vurl || done);
	if (!CLIENTS) { box.innerHTML = `<div class="hint">Загружаю…</div>`; loadClients().then(() => panel === "export" && renderPanel()); return; }
	const cl = CLIENTS.clients || [], me = cl.find(c => c.me);
	if (!EXP.client || !cl.find(c => c.id === EXP.client)) EXP.client = (me || cl[0] || {}).id || null;
	const c = cl.find(x => x.id === EXP.client), pl = (c && c.platforms) || {};
	const okP = Object.keys(CLIENTS.platforms || {}).filter(p => (pl[p] || {}).status === "ok");
	if (!EXP.targets || EXP.forClient !== EXP.client) { EXP.targets = new Set(okP); EXP.forClient = EXP.client; }
	const chip = p => { const x = pl[p] || {}, st = x.status; return `<label class="pchip ${st === "ok" ? "ok" : st ? "bad" : ""}" title="${esc(x.err || x.account || "")}"><input type="checkbox" data-tg="${p}" ${st === "ok" && EXP.targets.has(p) ? "checked" : ""} ${st === "ok" ? "" : "disabled"}>${esc(CLIENTS.platforms[p])}<small>${st === "ok" ? "✓ " + esc(x.account || "доступ есть") : st === "нет" ? "✗ нет доступа" : st ? "⚠ " + esc(st) : "не подключено"}</small></label>`; };
	box.innerHTML = `<div class="exp1">
		<div class="title">1. Собрать видео</div>
		<div class="grid2"><span>Формат</span><select id="xFmt">${opts(Object.keys(FMT), ED.format || "9:16")}</select>
		${ED.io ? `<span>Что собрать</span><select id="xIO"><option value="">весь монтаж (${fmtTC(dur())})</option><option value="1">только In–Out (${fmtTC(ED.io[1] - ED.io[0])})</option></select>` : ""}</div>
		<button class="btn main" id="doFinal" style="width:100%;margin-top:8px">🎬 Собрать видео ${W}×${H}</button>
		<div class="bar" id="expBar" style="display:none;margin-top:6px"><i></i></div>
		<div class="hint">Субтитры распознаются сами, если ещё нет. Длина: ${fmtTC(dur(), true)}.</div>
		${vurl ? `<video id="fv" controls playsinline src="${vurl}" style="width:100%;max-height:280px;background:#000;border-radius:10px;margin-top:8px"></video>` : ""}
		<div class="title" style="margin-top:14px">2. Подпись</div>
		<input type="text" id="ytTitle" placeholder="Название (для YouTube) — иначе первая строка подписи" value="${esc(ED.title || "")}">
		<textarea data-notr id="cap" rows="4" style="margin-top:6px">${esc(ED.caption || capText || "")}</textarea>
		<div class="row" style="margin-top:6px"><button class="btn sm" id="copy">📋 Копировать</button><button class="btn sm" id="capAuto">Из речи заново</button></div>
		<div class="title" style="margin-top:14px">3. Кому</div>
		<div class="row"><select id="xCli">${cl.map(x => `<option value="${x.id}" ${x.id === EXP.client ? "selected" : ""}>${x.me ? "⭐ " : ""}${esc(x.name)} · twitch.tv/${esc(x.twitch)}</option>`).join("") || `<option value="">— добавь себя или заказчика —</option>`}</select><button class="btn sm" id="xCliM" title="Заказчики и доступы">👥</button></div>
		${c ? `<div class="pchips">${Object.keys(CLIENTS.platforms).map(chip).join("")}</div>
			<div class="grid2"><span>Видимость</span><select id="xPriv">${opts(["public", "unlisted", "private"], ED.privacy || "public", { public: "для всех", unlisted: "по ссылке", private: "только я" })}</select>
			<span>TikTok</span><select id="xTT">${opts(["черновик", "сразу"], ED.tiktok_mode || "черновик", { "черновик": "в черновики (заказчик публикует сам)", "сразу": "сразу в профиль" })}</select>
			<span>YouTube: опубликовать в</span><input type="datetime-local" id="xAt" value="${esc(ED.publish_at || "")}"></div>
			<div class="row" style="margin-top:8px"><button class="btn main" id="doUp" style="flex:1" ${built && EXP.targets.size ? "" : "disabled"}>🚀 Загрузить ${c.me ? "к себе" : "к " + esc(c.name)}</button><button class="btn" id="doSave" ${built ? "" : "disabled"} title="Сохранить в папку ${c.me ? "Exports" : "заказчика"}">💾 На ПК</button></div>
			<div class="bar" id="upBar" style="display:none;margin-top:6px"><i></i></div>
			<div class="hint">${!built ? "Сначала собери видео." : !okP.length ? `Доступа к площадкам ${c.me ? "у тебя" : "у " + esc(c.name)} нет — клип сохранится на компьютер. Подключить — кнопка 👥.` : "Загрузятся только отмеченные площадки."}</div>` : `<div class="hint">Добавь ссылку на свой Twitch или Twitch заказчика — кнопка 👥.</div>`}
		${LAST_UP ? `<div class="card" style="margin-top:8px">${(LAST_UP.results || []).map(r => `<div class="upr ${r.ok ? "ok" : "bad"}">${r.ok ? "✓" : "✗"} ${esc((CLIENTS.platforms || {})[r.platform] || r.platform)} ${r.url ? `<a href="#" data-open="${esc(r.url)}">открыть</a>` : ""}<div class="hint" style="margin:2px 0 0">${esc(r.note || r.error || "")}</div></div>`).join("")}${LAST_UP.saved ? `<div class="upr ok">💾 Сохранено: <a href="#" id="upFolder">открыть папку</a></div>` : ""}</div>` : ""}
		<details style="margin-top:10px"><summary class="hint">Загрузить вручную (без доступа)</summary><div class="row" style="margin-top:6px"><button class="btn sm" id="toTT" ${built ? "" : "disabled"}>📲 TikTok Studio</button><button class="btn sm" id="toYT" ${built ? "" : "disabled"}>▶ YouTube Studio</button><button class="btn sm" id="toIG" ${built ? "" : "disabled"}>📷 Instagram</button></div>
			<div class="hint">Откроется сайт, файл выделен в папке, подпись в буфере — Ctrl+V.</div></details></div>`;
	$("#xFmt").onchange = () => changeFormat($("#xFmt").value);
	$("#doFinal").onclick = async () => { pause(); await saveNow(); startJob(await api("/api/edit/render", { id: ED.id, io: $("#xIO") ? !!$("#xIO").value : false })); toast("Собираю видео…"); };
	if (!ED.caption && !capText) api("/api/edit/caption", { id: ED.id }).then(r => { capText = r.caption; if ($("#cap") && !$("#cap").value) $("#cap").value = r.caption; });
	$("#cap").oninput = debounce(() => { ED.caption = $("#cap").value; saveEdit(); }, 500);
	$("#ytTitle").oninput = debounce(() => { ED.title = $("#ytTitle").value; saveEdit(); }, 500);
	$("#cap").onkeydown = $("#ytTitle").onkeydown = e => e.stopPropagation();
	$("#capAuto").onclick = async () => { ED.caption = null; const r = await api("/api/edit/caption", { id: ED.id }); capText = r.caption; $("#cap").value = r.caption; saveEdit(); };
	$("#copy").onclick = async () => { try { await navigator.clipboard.writeText($("#cap").value); } catch (e) { $("#cap").select(); document.execCommand("copy"); } toast("Подпись скопирована"); };
	$("#xCli").onchange = () => { EXP.client = $("#xCli").value; renderPanel(); };
	$("#xCliM").onclick = () => openClients(EXP.client);
	$$("#panel [data-tg]").forEach(i => i.onchange = () => { if (i.checked) EXP.targets.add(i.dataset.tg); else EXP.targets.delete(i.dataset.tg); const b = $("#doUp"); if (b) b.disabled = !built || !EXP.targets.size; });
	const keep = () => { if ($("#xPriv")) { ED.privacy = $("#xPriv").value; ED.tiktok_mode = $("#xTT").value; ED.publish_at = $("#xAt").value; saveEdit(); } };
	["#xPriv", "#xTT", "#xAt"].forEach(q => { const e = $(q); if (e) e.onchange = keep; });
	const meta = () => ({ title: $("#ytTitle").value || "", caption: $("#cap").value, privacy: $("#xPriv").value, tiktok_mode: $("#xTT").value, publish_at: $("#xAt").value ? new Date($("#xAt").value).toISOString() : null });
	const up = $("#doUp"); if (up) up.onclick = async () => { keep(); await saveNow(); const j = await api("/api/client/upload", { edit: ED.id, client: EXP.client, targets: [...EXP.targets], meta: meta() }); if (j.error) return toast(j.error); startJob(j); toast("Загружаю…"); };
	const sv = $("#doSave"); if (sv) sv.onclick = async () => { keep(); const j = await api("/api/client/upload", { edit: ED.id, client: EXP.client, targets: [], meta: meta() }); if (j.error) return toast(j.error); startJob(j); };
	$$("#panel [data-open]").forEach(a => a.onclick = e => { e.preventDefault(); window.open(a.dataset.open, "_blank"); });
	const uf = $("#upFolder"); if (uf) uf.onclick = e => { e.preventDefault(); api("/api/open", { folder: "client", id: EXP.client }); };
	const pub = target => async () => { const r = await api("/api/edit/publish", { target, id: ED.id, caption: target === "youtube" ? ($("#ytTitle").value || $("#cap").value) : $("#cap").value }); if (r.error) toast(r.error); else toast("Открываю — подпись в буфере, файл выделен в папке"); };
	$("#toTT").onclick = pub("tiktok"); $("#toYT").onclick = pub("youtube"); $("#toIG").onclick = pub("reels");
	renderJobs();
}

// ================================================================== автонарезка
let AC_PRE = {}, AC_RES = null;
function openAutocut(pre) { pause(); typeof stopLoop === "function" && stopLoop(); AC_PRE = pre || {}; AC_RES = null; mode = "autocut"; renderMain(); }
function viewAutocut(m) {
	const A = S.автонарезка || {}, sw = (id, label, on) => `<label class="sw" style="margin:0;gap:6px"><span>${label}</span><input type="checkbox" id="${id}" ${on ? "checked" : ""}></label>`;
	m.innerHTML = `<div class="wiz" style="max-width:720px">
		<div class="row" style="margin-bottom:10px"><div class="logo mc" style="padding:0;font-size:18px;flex:1">⚡ АВТОНАРЕЗКА</div><button class="btn" id="acBack">← назад</button></div>
		<div class="hint" style="margin-top:0">Cutfox сам найдёт лучшие моменты в стриме, подкасте или длинном видео и сделает из каждого шортс: вырежет паузы, сделает субтитры и зумы. Шаблон под тип контента — слева «🧩 Шаблоны».</div>
		<div class="card">
			<div class="f"><label>Ссылка на запись стрима или видео</label><input id="acUrl" type="text" placeholder="twitch.tv/videos/… или youtube.com/watch?v=…" value="${esc(AC_PRE.url || "")}"></div>
			<div class="f"><label>…или видео из «Медиа»</label><select id="acSrc"><option value="">—</option>${SOURCES.map(c => `<option value="${esc(c.name)}" ${c.name === AC_PRE.src ? "selected" : ""}>${esc(c.name.replace(/\.[^.]+$/, ""))} · ${tc(c.dur || 0)}</option>`).join("")}</select></div>
			<div class="f"><label>Сколько шортсов<em id="acNv">${A.сколько || 6}</em></label><input type="range" id="acN" min="1" max="15" step="1" value="${A.сколько || 6}"></div>
			<div class="f"><label>Длина шортса, с<em id="acLv">${A.длина || 35}</em></label><input type="range" id="acL" min="15" max="90" step="5" value="${A.длина || 35}"></div>
			<div class="lsec">Как искать моменты</div>
			<div class="row" style="flex-wrap:wrap;gap:14px">${sw("acMarks", "🎮 по меткам из игры", A.метки !== false)}${sw("acChat", "💬 по чату", A.чат !== false)}${sw("acLoud", "🔊 по громкости", A.громкость !== false)}${sw("acWords", "🗣 по словам (долго)", A.слова)}${sw("acClips", "🎬 по клипам", A.клипы)}</div>
			<div class="lsec">Что получить</div>
			<label class="sw"><span>Сразу собрать видео (иначе — только монтажи, проверишь и соберёшь сам)</span><input type="checkbox" id="acRender" ${A.собирать ? "checked" : ""}></label>
			<button class="btn main" id="acGo" style="width:100%;margin-top:10px">⚡ Нарезать</button>
			<div class="hint">Метки из игры ставит мод Aurora HUD: клавиша Ё, смерти, тотемы и убийства. Они работают и для записей OBS, если не менять имя файла. Чат и клипы работают только для записей Twitch. Скачиваются только нужные куски, не всё видео.</div>
		</div><div id="acRes" style="margin-top:12px"></div></div>`;
	$("#acBack").onclick = () => { mode = ED ? "edit" : "empty"; renderMain(); };
	$("#acN").oninput = e => $("#acNv").textContent = e.target.value; $("#acL").oninput = e => $("#acLv").textContent = e.target.value;
	$("#acUrl").oninput = () => { if ($("#acUrl").value.trim()) $("#acSrc").value = ""; };
	$("#acSrc").onchange = () => { if ($("#acSrc").value) $("#acUrl").value = ""; };
	m.querySelectorAll("input[type=text]").forEach(i => i.onkeydown = e => e.stopPropagation());
	$("#acGo").onclick = async () => {
		const url = $("#acUrl").value.trim(), src = $("#acSrc").value;
		if (!url && !src) return toast("Вставь ссылку или выбери видео");
		const body = { url, src, count: +$("#acN").value, length: +$("#acL").value, marks: $("#acMarks").checked, chat: $("#acChat").checked, loud: $("#acLoud").checked, words: $("#acWords").checked, clips: $("#acClips").checked, render: $("#acRender").checked };
		S.автонарезка = { сколько: body.count, длина: body.length, собирать: body.render, чат: body.chat, громкость: body.loud, слова: body.words, клипы: body.clips, метки: body.marks };
		const j = await api("/api/autocut", body); if (j.error) return toast(j.error);
		startJob(j); $("#acRes").innerHTML = `<div class="hint">Нарезаю… Прогресс — в «задачах» вверху. Окно можно закрыть.</div>`;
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

// ================================================================== раскладка (где на кадре контент и камера)
function viewLayout(m) {
	const src = ED && ED.clips.length ? ED.clips[0].src : (SOURCES[0] || {}).name;
	if (!src) { mode = ED ? "edit" : "empty"; toast("Сначала добавь видео в «Медиа»"); return renderMain(); }
	const file = ED && SRC[src] ? (SRC[src].proxy || SRC[src].file) : (SOURCES.find(s => s.name === src) || {}).src;
	const lay = (ED && ED.clips[0] && ED.clips[0].layout) || S.раскладка.по_умолчанию || "разделить";
	m.innerHTML = `<div class="layoutv"><div>
		<div class="row" style="margin-bottom:8px"><button class="btn main" id="lDone">✓ Готово</button><div class="title" style="margin:0 0 0 8px">Двигай рамки: <b style="color:var(--acc2)">контент</b> (игра, экран, спикер 1) и <b style="color:var(--gold)">камера</b> (лицо, спикер 2). Уголок — размер.</div></div>
		<div class="srcwrap" id="sw"><video id="lsrc" src="${fileUrl(file)}" preload="auto" playsinline muted></video>
			<div class="rect g" id="rg"><span>КОНТЕНТ</span><div class="h"></div></div><div class="rect a" id="ra"><span>КАМЕРА</span><div class="h"></div></div></div>
		<div class="ctrl"><button class="btn" id="lpp">▶</button><input type="range" id="lseek" min="0" max="1000" value="0"></div>
		<div class="row wrap" style="margin-top:8px"><button class="btn main" id="findCam">🎯 Найти камеру автоматически</button><button class="btn" id="cent">Контент = центр 9:16</button><button class="btn" id="full">Контент = весь кадр</button><button class="btn" id="resetL">По умолчанию</button></div>
		<div class="f" style="margin-top:10px"><label>Показать раскладку</label><select id="lLay">${opts(LAYOUTS, lay, LAYNAME)}</select></div>
	</div><div class="phone" style="width:300px"><canvas id="lph" width="540" height="960" style="width:100%"></canvas></div></div>`;
	const v = $("#lsrc"); let showLay = lay;
	v.addEventListener("loadeddata", () => { v.currentTime = Math.min(1, v.duration / 3); placeRects(); });
	window.onresize = placeRects;
	$("#lDone").onclick = () => { mode = ED ? "edit" : "empty"; renderMain(); dirty = true; };
	$("#lpp").onclick = () => v.paused ? v.play() : v.pause();
	$("#lseek").oninput = e => v.currentTime = e.target.value / 1000 * (v.duration || 0);
	$("#lLay").onchange = e => showLay = e.target.value;
	$("#resetL").onclick = () => { S.раскладка.игра = { ...DEF.раскладка.игра }; S.раскладка.аватар = { ...DEF.раскладка.аватар }; placeRects(); saveSettings(); };
	$("#cent").onclick = () => { S.раскладка.игра = { x: 0.342, y: 0, w: 0.316, h: 1 }; placeRects(); saveSettings(); };
	$("#full").onclick = () => { S.раскладка.игра = { x: 0, y: 0, w: 1, h: 1 }; placeRects(); saveSettings(); };
	dragRect($("#rg"), "игра"); dragRect($("#ra"), "аватар");
	$("#findCam").onclick = async () => { startJob(await api("/api/camera/find", { src })); toast("Ищу камеру на кадре…"); };
	const loop = () => {
		if (mode !== "layout") return;
		const cv = $("#lph"), [W, H] = fmtWH(), ctx = cv.getContext("2d"), k = cv.width / W; cv.height = Math.round(H * k);
		ctx.setTransform(k, 0, 0, k, 0, 0); ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
		if (v.videoWidth) { ctx.save(); drawLayout(ctx, v, { layout: showLay, start: 0 }, 0, W, H, "none"); ctx.restore(); drawSubs(ctx, 0, W, H); }
		if (v.duration) $("#lseek").value = v.currentTime / v.duration * 1000; requestAnimationFrame(loop);
	};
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
