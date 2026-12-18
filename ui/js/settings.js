// ------------------------------------------------------------------ настройки
let FONTS = [];
const FACES = {};
async function loadFonts(list) {
	// шрифты регистрируются сразу, а файл грузится только когда шрифт реально нужен — запуск быстрее
	FONTS = list || FONTS;
	for (const f of FONTS) if (!FACES[f.family]) { try { const ff = new FontFace(f.family, `url(${fileUrl(f.file)})`, { display: "swap" }); FACES[f.family] = ff; document.fonts.add(ff); } catch (e) {} }
	if (S) { document.documentElement.style.setProperty("--subfont", `'${S.субтитры.шрифт}'`); await ensureFont(S.субтитры.шрифт); }
	dirty = true;
}
async function ensureFont(fam) { const ff = FACES[fam]; if (ff && ff.status !== "loaded") { try { await ff.load(); } catch (e) {} } dirty = true; }
document.fonts && document.fonts.addEventListener("loadingdone", () => { dirty = true; });
function fontGridHTML(cur) {
	return FONTS.map(f => `<div class="fitem ${f.family === cur ? "on" : ""}" data-font="${esc(f.family)}" title="${esc(f.family)}"><b style="font-family:'${esc(f.family)}'">Привет! Hi</b><small data-notr>${esc(f.family)}</small></div>`).join("");
}
function bindFontGrid(box, pick) {
	if (!box) return;
	box.querySelectorAll(".fitem").forEach(e => e.onclick = () => { box.querySelectorAll(".fitem").forEach(x => x.classList.toggle("on", x === e)); pick(e.dataset.font); });
}
const GROUPS = [
	["Общее", "общее", [["язык", "select", "Язык / Language", ["ru", "en"]], ["канал", "text", "Твой канал (Twitch / YouTube)"], ["папка", "folder", "Рабочая папка (видео, проекты)"],
		["формат", "select", "Формат новых монтажей", ["9:16", "1:1", "4:5", "16:9"]],
		["проверять_обновления", "bool", "Проверять обновления"]]],
	["Субтитры", "субтитры", [["включить", "bool", "Показывать субтитры"], ["стиль", "select", "Стиль субтитров", ["классика", "караоке", "по слову"]], ["шрифт", "font", "Шрифт"], ["размер", "range", "Размер", 40, 170, 2], ["цвет", "color", "Цвет текста"], ["цвет_слова", "color", "Цвет текущего слова"],
		["обводка", "range", "Обводка", 0, 14, 1], ["слов_в_строке", "range", "Слов в строке", 1, 6, 1], ["букв_в_строке", "range", "Букв в строке (макс.)", 6, 32, 1],
		["сдвиг_от_шва", "range", "Положение по высоте", -700, 700, 10], ["капсом", "bool", "КАПСОМ"], ["убрать_знаки", "bool", "Убирать запятые и точки"], ["анимация", "bool", "Анимация появления"]]],
	["Паузы и тишина", "тишина", [["вырезать", "bool", "Вырезать паузы"], ["режим", "select", "Резать паузы по (авто = по речи, если распознана)", ["авто", "речь", "громкость"]],
		["порог_дб", "range", "Тишина — тише чем, дБ (для «громкость»)", -70, -15, 1], ["пауза_длиннее_сек", "range", "Вырезать паузы длиннее, с", 0.2, 2.5, 0.05],
		["запас_до_сек", "range", "Оставить до фразы, с", 0, 0.6, 0.02], ["запас_после_сек", "range", "Оставить после фразы, с", 0, 0.8, 0.02]]],
	["Зумы и тряска", "зумы", [["включить", "bool", "Авто-зумы на громких словах"], ["сила", "range", "Сила зума", 0, 0.5, 0.01], ["плавный_наезд", "range", "Плавный наезд за весь клип", 0, 0.25, 0.01],
		["чувствительность", "range", "Насколько громко должно быть", 1.1, 4, 0.05], ["не_чаще_раз_в_сек", "range", "Не чаще раза в, с", 0.5, 10, 0.5],
		["тряска_макс", "range", "Авто-тряска (сколько раз)", 0, 8, 1], ["сила_тряски", "range", "Сила тряски", 0, 40, 1]]],
	["Раскладка", "раскладка", [["высота_игры", "range", "Высота контента (из 1920)", 600, 1600, 10], ["высота_аватара", "range", "Высота камеры", 250, 1300, 10],
		["размытие_фона", "range", "Размытие фона под камерой", 0, 60, 1], ["затемнение_фона", "range", "Затемнение фона", 0, 0.7, 0.01], ["полоска", "bool", "Полоска между контентом и камерой"], ["цвет_полоски", "color", "Цвет полоски и обводки кружка"],
		["по_умолчанию", "select", "Раскладка новых монтажей", ["разделить", "кружок", "игра", "аватар", "весь кадр", "два спикера", "камера сверху"]],
		["кружок_размер", "range", "Размер кружка", 240, 700, 10], ["кружок_где", "select", "Где кружок", ["слева сверху", "сверху по центру", "справа сверху", "слева снизу", "справа снизу"]],
		["кружок_обводка", "range", "Обводка кружка", 0, 24, 1], ["искать_камеру", "bool", "Искать камеру на кадре автоматически"]]],
	["Автонарезка", "автонарезка", [["сколько", "range", "Сколько шортсов делать", 1, 15, 1], ["длина", "range", "Длина шортса, с", 15, 90, 5],
		["собирать", "bool", "Сразу собирать видео"], ["чат", "bool", "Искать по чату"], ["громкость", "bool", "Искать по громкости"], ["слова", "bool", "Искать по словам (долго)"], ["клипы", "bool", "Искать по клипам зрителей"]]],
	["Оформление", "оформление", [["водяной_знак", "bool", "Ник на видео"], ["ник", "text", "Ник"], ["значок", "image", "Значок рядом с ником"],
		["где", "select", "Где", ["слева сверху", "справа сверху", "над швом", "слева снизу"]], ["размер_значка", "range", "Размер значка", 32, 140, 2], ["размер_ника", "range", "Размер ника", 24, 90, 1],
		["прозрачность", "range", "Видимость", 0.3, 1, 0.05], ["прогресс", "bool", "Полоска прогресса"], ["прогресс_где", "select", "Где полоска", ["снизу", "сверху"]],
		["цвет_прогресса", "color", "Цвет полоски"], ["высота_прогресса", "range", "Толщина полоски", 4, 24, 1]]],
	["Звук и сборка", null, [["звук.выровнять_громкость", "bool", "Выровнять громкость под TikTok"], ["звук.музыка_тише_под_голос", "bool", "Музыка тише, когда говорю"],
		["видео.скорость", "select", "Сборка: быстро / баланс / качество", ["быстро", "баланс", "качество"]], ["видео.кодер", "select", "Кодер (авто = видеокарта Intel, если есть)", ["авто", "процессор"]], ["видео.декодер", "select", "Чтение видео (авто = видеокарта)", ["авто", "процессор"]], ["видео.прокси", "bool", "Лёгкие копии для плавного просмотра (прокси)"],
		["видео.качество_crf", "range", "Качество на процессоре (меньше — лучше)", 14, 30, 1]]],
	["Вставки и ключи", null, [["вставки.громкость_звука", "range", "Громкость мем-звуков по умолчанию", 0, 2, 0.05], ["вставки.громкость_музыки", "range", "Громкость музыки по умолчанию", 0, 0.5, 0.01],
		["вставки.длина_картинки", "range", "Сколько висит картинка, с", 0.5, 6, 0.1], ["вставки.размер_картинки", "range", "Размер картинки", 150, 1080, 10],
		["ключи.giphy", "text", "Ключ GIPHY (developers.giphy.com, бесплатно)"], ["ключи.tenor", "text", "Ключ Tenor (Google Cloud, бесплатно)"],
		["ключи.twitch_client_id", "text", "Twitch Client ID (для поиска по клипам)"], ["ключи.twitch_secret", "text", "Twitch Client Secret"], ["моменты.слова", "text", "Слова для поиска моментов"]]],
	["Распознавание речи", "распознавание", [["точность", "select", "Режим (быстро — в 2–3 раза быстрее)", ["быстро", "точно"]], ["модель", "select", "Модель (small — самая быстрая)", ["large-v3-turbo", "medium", "small"]], ["подсказка", "text", "Подсказка (о чём стрим)"]]],
];
function getP(path) { return path.split(".").reduce((o, k) => o[k], S); }
function setP(path, v) { const ks = path.split("."); const last = ks.pop(); ks.reduce((o, k) => o[k], S)[last] = v; }
function buildSettings(st) {
	FONTS = st.fonts || FONTS;
	let h = `<div class="logo mc" style="font-size:16px">НАСТРОЙКИ</div>
	<div class="tpl"><select id="tplSel" title="Шаблоны стиля: субтитры, зумы, раскладка, оформление"><option value="">— шаблон стиля —</option></select><button class="btn sm" id="tplApply">Применить</button><button class="btn sm" id="tplSave" title="Сохранить текущие настройки как шаблон">💾</button><button class="btn sm" id="tplDel" title="Удалить шаблон">✕</button></div>`;
	GROUPS.forEach(([title, base, fields], gi) => {
		h += `<div class="grp ${gi > 2 ? "closed" : ""}"><h3>${title}</h3><div class="body">`;
		for (const [k, type, label, a, b, step] of fields) {
			const path = base ? base + "." + k : k, v = getP(path), id = "s_" + path.replace(/\./g, "_");
			if (type === "bool") h += `<label class="sw"><span>${label}</span><input type="checkbox" id="${id}" data-p="${path}" data-t="bool" ${v ? "checked" : ""}></label>`;
			else if (type === "range") h += `<div class="f"><label>${label}<em id="${id}_v">${v}</em></label><input type="range" id="${id}" data-p="${path}" data-t="num" min="${a}" max="${b}" step="${step}" value="${v}"></div>`;
			else if (type === "color") h += `<div class="f color"><input type="color" id="${id}" data-p="${path}" data-t="str" value="${v}"><span>${label}</span></div>`;
			else if (type === "select") h += `<div class="f"><label>${label}</label><select id="${id}" data-p="${path}" data-t="str">${a.map(o => `<option value="${o}" ${o === v ? "selected" : ""}>${o === "ru" ? "Русский" : o === "en" ? "English" : (LAYNAME[o] || o)}</option>`).join("")}</select></div>`;
			else if (type === "font") h += `<div class="f"><label>${label}</label><div class="row"><select id="${id}" data-p="${path}" data-t="str">${(FONTS.length ? FONTS : [{ family: v }]).map(f => `<option value="${esc(f.family)}" ${f.family === v ? "selected" : ""}>${esc(f.family)}</option>`).join("")}</select><button class="btn sm" id="mcFontBtn" title="Сделать шрифт из установленного Minecraft">⛏ Minecraft</button></div>
				<div class="fgrid" id="fontGrid" data-for="${id}">${fontGridHTML(v)}</div></div>`;
			else if (type === "folder" || type === "image") h += `<div class="f"><label>${label}</label><div class="row"><input type="text" id="${id}" data-p="${path}" data-t="str" value="${esc(v)}" placeholder="${type === "folder" ? esc(st.paths ? st.paths.work : "") : ""}"><button class="btn sm" data-pick="${type}" data-for="${id}">…</button></div></div>`;
			else h += `<div class="f"><label>${label}</label><input type="text" id="${id}" data-p="${path}" data-t="str" value="${esc(v)}"></div>`;
		}
		h += `</div></div>`;
	});
	h += `<div class="grp closed"><h3>Подпись и хештеги</h3><div class="body">
		<div class="f"><label>Шаблон подписи ({фраза}, {хештеги})</label><textarea id="tpl" rows="3">${esc(S.подпись.шаблон)}</textarea></div>
		<div class="f"><label>Хештеги</label><textarea id="tags" rows="4">${esc(st.hashtags)}</textarea></div></div></div>
	<div class="grp closed"><h3>Словарь (ники и исправления)</h3><div class="body">
		<div class="hint" style="margin-top:0">Ник/слово — отдельной строкой. Исправление: <b>как_распознало = как_правильно</b>. Применяется при следующем распознавании.</div>
		<textarea id="dict" rows="9" style="margin-top:6px">${esc(st.dictionary)}</textarea></div></div>
	<div class="box" style="padding:10px 4px 20px;display:grid;gap:6px">
		<button class="btn" id="obsBtn" title="Скрипт для OBS: Cutfox записывает чат во время стрима — для поиска лучших моментов">📡 Скрипт для OBS (запись чата)</button>
		<button class="btn" id="dataBtn">📁 Папка с данными программы</button>
		<button class="btn" id="wizBtn">🧭 Мастер первого запуска</button>
		<button class="btn" id="resetAll">Сбросить все настройки</button>
		<div class="hint" style="text-align:center">Cutfox ${esc(st.version || "")}</div></div>`;
	$("#settings").innerHTML = h;
	document.querySelectorAll(".grp > h3").forEach(e => e.onclick = () => e.parentNode.classList.toggle("closed"));
	loadTemplates();
	$$("#settings [data-pick]").forEach(b => b.onclick = async () => {
		if (!window.pywebview) return toast("Выбор файла работает в программе; путь можно вписать руками");
		const inp = document.getElementById(b.dataset.for);
		let v = b.dataset.pick === "folder" ? await pywebview.api.pick_folder() : await pywebview.api.pick_file("image");
		if (!v) return;
		if (b.dataset.pick === "image") { const r = await api("/api/asset/import", { path: v }); if (r.error) return toast(r.error); v = r.file; }
		inp.value = v; inp.dispatchEvent(new Event("input"));
	});
	bindFontGrid($("#fontGrid"), fam => { const sel = document.getElementById($("#fontGrid").dataset.for); sel.value = fam; sel.dispatchEvent(new Event("change")); });
	const mcb = $("#mcFontBtn"); if (mcb) mcb.onclick = async () => { const j = await api("/api/mcfont", {}); startJob(j); toast("Делаю шрифт из Minecraft…"); };
	$("#obsBtn").onclick = async () => { const r = await api("/api/obs-script", {}); if (r.error) toast(r.error); else toast("Скрипт сохранён — добавь его в OBS: Сервис → Скрипты → ＋"); };
	$("#dataBtn").onclick = () => api("/api/open", { folder: "data" });
	$("#wizBtn").onclick = () => { $("#drawer").classList.remove("on"); openWizard(); };
	$("#tplSave").onclick = async () => { const n = prompt("Название шаблона:", $("#tplSel").value || "Мой стиль"); if (!n) return; await api("/api/templates/save", { name: n }); await loadTemplates(n); toast("Шаблон сохранён"); };
	$("#tplApply").onclick = async () => { const n = $("#tplSel").value; if (!n) return; await api("/api/templates/apply", { name: n }); const st = await api("/api/state"); S = st.settings; buildSettings(st); if (mode === "edit") renderMain(); toast("Шаблон «" + n + "» применён"); };
	$("#tplDel").onclick = async () => { const n = $("#tplSel").value; if (!n || !confirm("Удалить шаблон «" + n + "»?")) return; await api("/api/templates/delete", { name: n }); loadTemplates(); };
	document.querySelectorAll("#settings [data-p]").forEach(el => {
		const ev = el.type === "checkbox" || el.tagName === "SELECT" ? "change" : "input";
		el.addEventListener(ev, () => {
			const t = el.dataset.t, v = t === "bool" ? el.checked : t === "num" ? +el.value : el.value;
			setP(el.dataset.p, v); dirty = true;
			if (el.dataset.p === "общее.язык") { saveSettings(); setTimeout(() => location.reload(), 500); return; }
			if (el.dataset.p === "субтитры.шрифт") { document.documentElement.style.setProperty("--subfont", `'${v}'`); ensureFont(v); $$("#fontGrid .fitem").forEach(x => x.classList.toggle("on", x.dataset.font === v)); }
			const vv = document.getElementById(el.id + "_v"); if (vv) vv.textContent = v;
			saveSettings();
		});
	});
	$("#tpl").oninput = () => { S.подпись.шаблон = $("#tpl").value; saveSettings(); };
	$("#tags").oninput = debounce(async () => { await api("/api/text", { file: "hashtags.txt", text: $("#tags").value }); flashSaved(); }, 600);
	$("#dict").oninput = debounce(async () => { await api("/api/text", { file: "dictionary.txt", text: $("#dict").value }); flashSaved(); }, 600);
	$("#resetAll").onclick = async () => { if (!confirm("Сбросить все настройки к стандартным?")) return; S = JSON.parse(JSON.stringify(DEF)); await api("/api/settings", S); buildSettings({ hashtags: $("#tags").value, dictionary: $("#dict").value }); if (mode === "edit") renderMain(); };
}
async function loadTemplates(pick) { const r = await api("/api/templates"); const el = $("#tplSel"); if (!el) return; el.innerHTML = `<option value="">— шаблон стиля —</option>` + (r.names || []).map(n => `<option ${n === pick ? "selected" : ""}>${esc(n)}</option>`).join(""); }
const saveSettings = debounce(async () => {
	const r = await api("/api/settings", S); flashSaved(); dirty = true;
	if (r.restart) toast("Рабочая папка изменится после перезапуска Cutfox");
	if (mode === "edit" && ED) { computeTW(); renderTimeline(); }
}, 350);

// ------------------------------------------------------------------ старт

bindShell(); refresh().then(async () => { const st = await api("/api/state"); await loadFonts(st.fonts); i18nInit(); checkFirst(); checkUpdate(); }); requestAnimationFrame(tick);
setInterval(() => { if (!Object.values(jobs).some(j => j.state === "идёт")) refresh(true); }, 8000);
