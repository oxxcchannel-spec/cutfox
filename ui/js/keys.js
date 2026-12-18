// ================================================================== горячие клавиши (настраиваемые) и раскладка окна
// Клавиши хранятся по физическим кнопкам (e.code), поэтому работают в любой раскладке (рус/англ).
const ACTIONS = [
	// [id, название, клавиши по умолчанию, раздел]
	["play", "Плей / пауза", ["Space"], "Воспроизведение"],
	["shuttleL", "Назад (J, ещё раз — быстрее)", ["KeyJ"], "Воспроизведение"],
	["shuttleK", "Стоп (K)", ["KeyK"], "Воспроизведение"],
	["shuttleR", "Вперёд (L, ещё раз — быстрее)", ["KeyL"], "Воспроизведение"],
	["frameL", "Кадр назад", ["ArrowLeft"], "Воспроизведение"],
	["frameR", "Кадр вперёд", ["ArrowRight"], "Воспроизведение"],
	["secL", "5 кадров назад", ["Shift+ArrowLeft"], "Воспроизведение"],
	["secR", "5 кадров вперёд", ["Shift+ArrowRight"], "Воспроизведение"],
	["editPrev", "К предыдущему стыку", ["ArrowUp"], "Воспроизведение"],
	["editNext", "К следующему стыку", ["ArrowDown"], "Воспроизведение"],
	["home", "В начало", ["Home"], "Воспроизведение"],
	["end", "В конец", ["End"], "Воспроизведение"],
	["markIn", "Точка входа (In)", ["KeyI"], "Метки"],
	["markOut", "Точка выхода (Out)", ["KeyO"], "Метки"],
	["clearIO", "Убрать In/Out", ["Ctrl+Shift+KeyX"], "Метки"],
	["marker", "Маркер", ["KeyM"], "Метки"],
	["markerPrev", "К предыдущему маркеру", ["BracketLeft"], "Метки"],
	["markerNext", "К следующему маркеру", ["BracketRight"], "Метки"],
	["toolSelect", "Инструмент: выделение", ["KeyV"], "Инструменты"],
	["toolRazor", "Инструмент: лезвие", ["KeyC"], "Инструменты"],
	["toolTrack", "Инструмент: выделить всё дальше", ["KeyA"], "Инструменты"],
	["toolSlip", "Инструмент: сдвиг содержимого", ["KeyY"], "Инструменты"],
	["toolHand", "Инструмент: рука", ["KeyH"], "Инструменты"],
	["snap", "Привязка вкл/выкл", ["KeyS"], "Инструменты"],
	["magnet", "Магнит (сдвигать всё за куском)", ["KeyG"], "Инструменты"],
	["split", "Разрезать в точке курсора", ["Ctrl+KeyK", "KeyB"], "Правка"],
	["splitAll", "Разрезать все дорожки", ["Ctrl+Shift+KeyK"], "Правка"],
	["rippleIn", "Обрезать начало до курсора (сдвиг)", ["KeyQ"], "Правка"],
	["rippleOut", "Обрезать конец до курсора (сдвиг)", ["KeyW"], "Правка"],
	["del", "Удалить", ["Delete", "Backspace"], "Правка"],
	["rippleDel", "Удалить со сдвигом", ["Shift+Delete", "Shift+Backspace"], "Правка"],
	["freeze", "Стоп-кадр", ["KeyF"], "Правка"],
	["text", "Текст", ["KeyT"], "Правка"],
	["key", "Ключевой кадр (движение) в точке курсора", ["KeyP"], "Правка"],
	["copy", "Копировать", ["Ctrl+KeyC"], "Правка"],
	["cut", "Вырезать", ["Ctrl+KeyX"], "Правка"],
	["paste", "Вставить", ["Ctrl+KeyV"], "Правка"],
	["dup", "Дублировать", ["Ctrl+KeyD"], "Правка"],
	["selAll", "Выделить всё", ["Ctrl+KeyA"], "Правка"],
	["undo", "Отменить", ["Ctrl+KeyZ"], "Правка"],
	["redo", "Вернуть", ["Ctrl+KeyY", "Ctrl+Shift+KeyZ"], "Правка"],
	["enable", "Включить/выключить элемент", ["Shift+KeyE"], "Правка"],
	["zoomIn", "Приблизить таймлайн", ["Equal", "NumpadAdd"], "Вид"],
	["zoomOut", "Отдалить таймлайн", ["Minus", "NumpadSubtract"], "Вид"],
	["zoomFit", "Весь монтаж на экране", ["Backslash"], "Вид"],
	["frame", "Точный кадр (как в готовом видео)", ["Ctrl+KeyE"], "Вид"],
	["save", "Сохранить", ["Ctrl+KeyS"], "Файл"],
	["export", "Экспорт", ["Ctrl+KeyM"], "Файл"],
	["esc", "Снять выделение", ["Escape"], "Правка"],
];
const KEYNAME = { Space: "Пробел", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Equal: "=", Minus: "-",
	NumpadAdd: "Num+", NumpadSubtract: "Num−", Delete: "Del", Backspace: "⌫", Escape: "Esc", Home: "Home", End: "End", Comma: ",", Period: ".", Slash: "/", Semicolon: ";", Quote: "'" };
const keyLabel = k => k.split("+").map(p => p.startsWith("Key") ? p.slice(3) : p.startsWith("Digit") ? p.slice(5) : (KEYNAME[p] || p)).join("+");
function keyCombo(e) {
	if (["ControlLeft", "ControlRight", "ShiftLeft", "ShiftRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"].includes(e.code)) return null;
	return (e.ctrlKey || e.metaKey ? "Ctrl+" : "") + (e.altKey ? "Alt+" : "") + (e.shiftKey ? "Shift+" : "") + e.code;
}
function keymap() {
	const user = (S && S.клавиши) || {}, map = {};
	for (const [id, , def] of ACTIONS) for (const k of (user[id] || def)) map[k] = id;
	return map;
}
const KEYFN = {};   // id → функция (заполняют модули)
document.addEventListener("keydown", e => {
	const inField = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || document.activeElement.isContentEditable;
	if (KEYREC.on) { e.preventDefault(); const c = keyCombo(e); if (c) KEYREC.done(c); return; }
	if (inField && e.key !== "Escape") return;
	if (e.key === "Escape" && $("#drawer").classList.contains("on")) { $("#drawer").classList.remove("on"); return; }
	if (e.key === "Escape" && $("#ctx")) { closeCtx(); return; }
	if (mode !== "edit" || !ED) return;
	const c = keyCombo(e); if (!c) return;
	const id = keymap()[c];
	if (id && KEYFN[id]) { e.preventDefault(); KEYFN[id](e); }
});

// ---------------------------------------------------------------- редактор клавиш
const KEYREC = { on: false, done: null };
function openKeys() {
	const md = $("#modal"); md.classList.add("on");
	const draw = () => {
		const user = S.клавиши || {}; let sect = "";
		$("#modalBody").innerHTML = `<div class="wiz" style="max-width:760px"><div class="row"><div class="logo mc" style="padding:0;font-size:18px;flex:1">⌨ КЛАВИШИ</div><button class="btn" id="kReset">Как в Премьере (по умолчанию)</button><button class="btn main" id="kClose">Готово</button></div>
			<div class="hint">Нажми на сочетание, затем нужную клавишу. Работает в любой раскладке. Можно назначить несколько: ＋.</div>
			<div class="keys">${ACTIONS.map(([id, name, def, s]) => { const ks = user[id] || def; const h = (s !== sect ? `<div class="lsec">${s}</div>` : ""); sect = s;
				return h + `<div class="krow"><span>${esc(name)}</span><span class="kk">${ks.map((k, i) => `<b class="kbd" data-id="${id}" data-i="${i}" title="Нажми, чтобы поменять; правый клик — удалить">${esc(keyLabel(k))}</b>`).join("")}<b class="kbd add" data-id="${id}" data-i="${ks.length}">＋</b></span></div>`; }).join("")}</div></div>`;
		$("#kClose").onclick = () => { md.classList.remove("on"); $("#modalBody").innerHTML = ""; };
		$("#kReset").onclick = () => { S.клавиши = {}; saveSettings(); draw(); };
		$$("#modalBody .kbd").forEach(b => {
			b.onclick = () => { b.textContent = "нажми…"; b.classList.add("rec"); KEYREC.on = true; KEYREC.done = c => {
				KEYREC.on = false; const id = b.dataset.id, cur = [...((S.клавиши || {})[id] || ACTIONS.find(a => a[0] === id)[2])];
				for (const [oid, , odef] of ACTIONS) { const ol = (S.клавиши || {})[oid] || odef; if (oid !== id && ol.includes(c)) { S.клавиши = S.клавиши || {}; S.клавиши[oid] = ol.filter(x => x !== c); } }
				cur[+b.dataset.i] = c; S.клавиши = S.клавиши || {}; S.клавиши[id] = [...new Set(cur)]; saveSettings(); draw(); }; };
			b.oncontextmenu = e => { e.preventDefault(); if (b.classList.contains("add")) return; const id = b.dataset.id, cur = [...((S.клавиши || {})[id] || ACTIONS.find(a => a[0] === id)[2])]; cur.splice(+b.dataset.i, 1); S.клавиши = S.клавиши || {}; S.клавиши[id] = cur; saveSettings(); draw(); };
		});
	};
	draw();
}

// ---------------------------------------------------------------- панели: перетаскиваемые границы, запоминаются
const LAY = Object.assign({ left: 310, right: 340, tl: 0.42, hideLeft: false, hideRight: false }, (() => { try { return JSON.parse(localStorage.getItem("cf.layout") || "{}"); } catch (e) { return {}; } })());
function applyLayout() {
	const app = $("#app2"); if (!app) return;
	const L = LAY.hideLeft ? 0 : LAY.left, R = LAY.hideRight ? 0 : LAY.right;
	app.style.gridTemplateColumns = `64px ${L}px 6px minmax(0,1fr) 6px ${R}px`;
	app.style.gridTemplateRows = `46px minmax(240px, ${(1 - LAY.tl).toFixed(3)}fr) 6px minmax(190px, ${LAY.tl.toFixed(3)}fr)`;
	$("#lib").style.display = LAY.hideLeft ? "none" : ""; $("#props").style.display = LAY.hideRight ? "none" : "";
	try { localStorage.setItem("cf.layout", JSON.stringify(LAY)); } catch (e) {}
	dirty = true; if (window.TL) TL.resize();
}
function bindSplitters() {
	const drag = (el, fn) => el.onpointerdown = e => { e.preventDefault(); el.setPointerCapture(e.pointerId); el.classList.add("on");
		el.onpointermove = m => { fn(m); applyLayout(); }; el.onpointerup = () => { el.onpointermove = null; el.classList.remove("on"); }; };
	drag($("#spL"), m => { LAY.hideLeft = false; LAY.left = clamp(m.clientX - 64, 220, innerWidth * 0.45); });
	drag($("#spR"), m => { LAY.hideRight = false; LAY.right = clamp(innerWidth - m.clientX, 240, innerWidth * 0.45); });
	drag($("#spT"), m => { LAY.tl = clamp((innerHeight - m.clientY) / (innerHeight - 46), 0.22, 0.75); });
	$("#spL").ondblclick = () => { LAY.hideLeft = !LAY.hideLeft; applyLayout(); };
	$("#spR").ondblclick = () => { LAY.hideRight = !LAY.hideRight; applyLayout(); };
	window.addEventListener("resize", applyLayout);
	applyLayout();
}
const WORKSPACES = {
	"Монтаж": { left: 310, right: 340, tl: 0.42, hideLeft: false, hideRight: false },
	"Большой таймлайн": { left: 260, right: 300, tl: 0.6, hideLeft: false, hideRight: false },
	"Большое видео": { left: 0, right: 320, tl: 0.3, hideLeft: true, hideRight: false },
	"Эффекты": { left: 380, right: 380, tl: 0.38, hideLeft: false, hideRight: false },
};
function setWorkspace(n) { Object.assign(LAY, WORKSPACES[n]); applyLayout(); toast("Вид: " + n); }

// ---------------------------------------------------------------- контекстное меню
function openCtx(x, y, items) {
	closeCtx();
	const m = document.createElement("div"); m.id = "ctx";
	m.innerHTML = items.map((it, i) => it === "-" ? `<hr>` : `<div class="ci ${it.off ? "off" : ""}" data-i="${i}">${esc(it.label)}${it.key ? `<small>${esc(keyLabel(it.key))}</small>` : ""}</div>`).join("");
	document.body.appendChild(m);
	const r = m.getBoundingClientRect();
	m.style.left = Math.min(x, innerWidth - r.width - 6) + "px"; m.style.top = Math.min(y, innerHeight - r.height - 6) + "px";
	m.querySelectorAll(".ci").forEach(el => el.onclick = () => { const it = items[+el.dataset.i]; closeCtx(); if (!it.off) it.fn(); });
	setTimeout(() => document.addEventListener("pointerdown", ctxOutside), 0);
}
function ctxOutside(e) { if (!e.target.closest("#ctx")) closeCtx(); }
function closeCtx() { const m = $("#ctx"); if (m) m.remove(); document.removeEventListener("pointerdown", ctxOutside); }
const keyOfAction = id => { const user = (S && S.клавиши) || {}; const a = ACTIONS.find(x => x[0] === id); return a ? (user[id] || a[2])[0] : ""; };
