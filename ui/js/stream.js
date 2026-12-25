// ------------------------------------------------------------------ клип из стрима
let ST = null, hlsObj = null, cutA = null, cutB = null;
let loopId = null;
function stopLoop() { if (loopId) cancelAnimationFrame(loopId); loopId = null; }
function openStreamView(url) { pause(); mode = "stream"; renderMain(); if (url) { $("#surl").value = url; openStream(); } }
const hms = t => { t = Math.max(0, t || 0); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = (t % 60); return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + s.toFixed(1).padStart(4, "0"); };
const parseT = v => { const p = String(v).trim().split(":").map(Number); if (p.some(isNaN)) return null; return p.reduce((a, x) => a * 60 + x, 0); };
function viewStream(v) {
	v.innerHTML = `<div style="padding-top:16px">
		<div class="row" style="margin-bottom:10px"><div class="logo mc" style="padding:0;font-size:18px;flex:1">КЛИП ИЗ ЗАПИСИ СТРИМА</div><button class="btn" id="sBack">← ${ED ? "к монтажу" : "назад"}</button></div>
		<div class="row"><input id="surl" type="text" placeholder="Ссылка на запись (twitch.tv/videos/…) или на канал (twitch.tv/ник) — покажу записи"><button class="btn main" id="sopen">Открыть</button></div>
		<div class="hint">Стрим не скачивается целиком: смотришь его тут, отмечаешь начало и конец, и скачивается только этот кусок.</div>
		<div id="sbody" style="margin-top:14px"></div></div>`;
	$("#sBack").onclick = () => { stopLoop(); if (hlsObj) { hlsObj.destroy(); hlsObj = null; } mode = ED ? "edit" : "empty"; renderMain(); };
	$("#sopen").onclick = openStream; $("#surl").onkeydown = e => { if (e.key === "Enter") openStream(); };
	if (ST) { $("#surl").value = ST.url; drawStream(); }
}
async function openStream(urlArg) {
	const url = (urlArg || $("#surl").value).trim(); if (!url) return;
	$("#surl").value = url; stopLoop(); if (hlsObj) { hlsObj.destroy(); hlsObj = null; }
	$("#sbody").innerHTML = `<div class="sload"><i class="spin"></i>Открываю запись… обычно 3–10 секунд</div>`;
	const r = await api("/api/stream/open", { url });
	if (r.error) { $("#sbody").innerHTML = `<div class="hint" style="color:var(--bad)">Не получилось: ${esc(r.error)}</div>`; return; }
	if (r.videos) return drawVodList(r);
	ST = { ...r, url }; cutA = null; cutB = null; drawStream();
}
function drawVodList(r) {
	$("#sbody").innerHTML = `<div class="title">Записи канала ${esc(r.login)} — выбери стрим</div>
		<div class="vodgrid">${r.videos.map((v, i) => `<div class="vod" data-i="${i}"><div class="vt" style="${v.thumb ? `background-image:url('${esc(v.thumb)}')` : ""}">${v.duration ? `<span class="d">${hms(v.duration).replace(/\.\d$/, "")}</span>` : ""}</div>
			<div class="vn" data-notr>${esc(v.title)}</div>${v.timestamp ? `<div class="hint" style="margin:0">${new Date(v.timestamp * 1000).toLocaleDateString()}</div>` : ""}</div>`).join("")}</div>`;
	$$("#sbody .vod").forEach(el => el.onclick = () => openStream(r.videos[+el.dataset.i].url));
}
function loadHls() { return window.Hls ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = "vendor/hls.min.js"; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
function attachStream(sv) {
	// 1) куски видео напрямую с Twitch CDN (быстро); 2) если браузер не пустили — через Cutfox
	let viaProxy = false;
	const wait = $("#svWait"); const hideWait = () => wait && (wait.style.display = "none");
	sv.addEventListener("canplay", hideWait, { once: true });
	if (!ST.hls) {
		sv.src = ST.direct || ST.src;
		sv.onerror = () => { if (viaProxy) { if (wait) wait.textContent = "Видео не открылось"; return; } viaProxy = true; sv.src = ST.src; };
		return;
	}
	if (!window.Hls || !Hls.isSupported()) { sv.src = ST.src; return; }
	const start = src => {
		if (hlsObj) hlsObj.destroy();
		hlsObj = new Hls({ maxBufferLength: 30, startFragPrefetch: true, enableWorker: true, lowLatencyMode: false, startLevel: -1 });
		hlsObj.on(Hls.Events.ERROR, (e, d) => {
			if (!d.fatal) return;
			if (d.type === Hls.ErrorTypes.NETWORK_ERROR && !viaProxy) { viaProxy = true; const t = sv.currentTime; start(ST.src); sv.addEventListener("loadedmetadata", () => { if (t) sv.currentTime = t; }, { once: true }); return; }
			if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return hlsObj.recoverMediaError();
			if (wait) { wait.style.display = ""; wait.textContent = "Запись не грузится: " + (d.details || "ошибка сети"); }
		});
		hlsObj.loadSource(src); hlsObj.attachMedia(sv);
	};
	start(ST.direct || ST.src);
}
async function drawStream() {
	stopLoop();
	const hs = (ST.heights || []).filter(h => h >= 360);
	$("#sbody").innerHTML = `<div class="title">${esc(ST.title || "")}${ST.duration ? " · " + hms(ST.duration) : ""}</div>
		<div style="display:grid;grid-template-columns:1fr 300px;gap:18px;align-items:start"><div>
		<div class="srcwrap"><video id="sv" playsinline preload="auto"></video><div class="sload ov" id="svWait"><i class="spin"></i>Загружаю видео…</div></div>
		<div class="ctrl"><button class="btn" id="spp">▶</button><button class="btn" data-j="-10">−10с</button><button class="btn" data-j="-2">−2с</button><button class="btn" data-j="2">+2с</button><button class="btn" data-j="10">+10с</button>
			<div style="flex:1;position:relative"><input type="range" id="sseek" min="0" max="1000" value="0" style="width:100%"><div id="mbar"></div></div><span id="stm" class="hint" style="margin:0;width:120px;text-align:right"></span></div>
		<div class="hint">Пробел — пауза, ← → — на 2 секунды, <b>[</b> — начало здесь, <b>]</b> — конец здесь.</div>
		</div><div class="card">
			<div class="title">Отрезок для клипа</div>
			<div class="f"><label>Начало</label><div class="row"><input type="text" id="ca" placeholder="—"><button class="btn" id="setA">⟦ сейчас</button></div></div>
			<div class="f"><label>Конец</label><div class="row"><input type="text" id="cb" placeholder="—"><button class="btn" id="setB">сейчас ⟧</button></div></div>
			<div class="stat" id="clen">Отметь начало и конец</div>
			<div class="row" style="margin-top:10px"><button class="btn" id="playCut" style="flex:1">▶ Проиграть отрезок</button></div>
			<div class="f" style="margin-top:12px"><label>Качество клипа</label><select id="cq">${(hs.length ? hs : [480, 720, 1080]).slice().reverse().map(h => `<option value="${h}">${h}p</option>`).join("")}</select></div>
			<button class="btn main" id="doCut" style="width:100%;margin-top:6px">✂ Вырезать клип</button>
			${ED ? `<label class="sw"><span>Сразу добавить в «${esc(ED.name)}»</span><input type="checkbox" id="toEdit" checked></label>` : ""}
			<div class="hint">Скачается только этот кусок и появится в исходниках слева. Можно вырезать несколько кусков подряд.</div>
		</div></div>
		<div class="card" style="margin-top:12px"><div class="title">⭐ Найти лучшие моменты</div>
			<div class="row" style="flex-wrap:wrap;gap:14px">
				<label class="sw" style="margin:0;gap:6px" title="Моменты, которые ты отметил в Minecraft с модом Aurora HUD"><span>🎮 по меткам из игры</span><input type="checkbox" id="moMarks" checked></label>
				<label class="sw" style="margin:0;gap:6px"><span>💬 по чату</span><input type="checkbox" id="moChat" checked></label>
				<label class="sw" style="margin:0;gap:6px"><span>🔊 по громкости</span><input type="checkbox" id="moLoud" checked></label>
				<label class="sw" style="margin:0;gap:6px"><span>🎬 по клипам</span><input type="checkbox" id="moClips"></label>
				<label class="sw" style="margin:0;gap:6px"><span>🗣 по словам (долго)</span><input type="checkbox" id="moWords"></label>
				<button class="btn main" id="moGo">⭐ Искать</button><button class="btn main" id="moAC" title="Найти моменты и сразу сделать из них шортсы">⚡ Нарезать весь стрим</button></div>
			<input type="text" id="moKw" style="margin-top:8px" placeholder="Слова для поиска через запятую" value="${esc((S.моменты || {}).слова || "")}">
			<div class="hint">Чат: записывается во время стримов (начнётся со следующего стрима). Клипы: нужен ключ приложения Twitch в настройках. Громкость: скачается только звук записи.</div>
			<div id="moList" class="molist">${(ST.moments || []).length ? "" : ""}</div></div>`;
	const sv = $("#sv");
	if (ST.hls) { try { await loadHls(); } catch (e) {} }
	attachStream(sv);
	const vdur = () => sv.duration && isFinite(sv.duration) ? sv.duration : (ST.duration || 0);
	$("#spp").onclick = () => sv.paused ? sv.play() : sv.pause();
	sv.onplay = () => $("#spp").textContent = "❚❚"; sv.onpause = () => $("#spp").textContent = "▶";
	document.querySelectorAll("[data-j]").forEach(b => b.onclick = () => sv.currentTime = Math.max(0, sv.currentTime + +b.dataset.j));
	$("#sseek").oninput = e => sv.currentTime = e.target.value / 1000 * vdur();
	const upd = () => {
		const ok = cutA != null && cutB != null && cutB > cutA;
		$("#ca").value = cutA == null ? "" : hms(cutA); $("#cb").value = cutB == null ? "" : hms(cutB);
		$("#clen").textContent = ok ? `Длина клипа: ${(cutB - cutA).toFixed(1)} с` + (cutB - cutA > 180 ? " — длинновато для TikTok" : "") : "Отметь начало и конец";
		$("#doCut").disabled = !ok; $("#playCut").disabled = !ok;
	};
	$("#setA").onclick = () => { cutA = sv.currentTime; if (cutB != null && cutB <= cutA) cutB = null; upd(); };
	$("#setB").onclick = () => { cutB = sv.currentTime; if (cutA != null && cutA >= cutB) cutA = null; upd(); };
	$("#ca").onchange = () => { const t = parseT($("#ca").value); cutA = t; upd(); if (t != null) sv.currentTime = t; };
	$("#cb").onchange = () => { const t = parseT($("#cb").value); cutB = t; upd(); if (t != null) sv.currentTime = t; };
	let stopAt = null;
	$("#playCut").onclick = () => { sv.currentTime = cutA; stopAt = cutB; sv.play(); };
	$("#doCut").onclick = async () => { startJob(await api("/api/stream/cut", { token: ST.token, start: cutA, end: cutB, height: +$("#cq").value })); toast("Вырезаю кусок стрима…"); };
	upd();
	const drawMo = () => {
		const list = ST.moments || [], d = vdur() || ST.duration || 1;
		$("#mbar").innerHTML = list.map((m, i) => `<i style="left:${m.t / d * 100}%" title="${hms(m.t)}" data-i="${i}"></i>`).join("");
		$("#moList").innerHTML = list.length ? list.map((m, i) => `<div class="mo" data-i="${i}"><b>${hms(m.t)}</b><span data-notr>${esc(m.why.join(" · "))}</span><button class="btn sm" data-take="${i}">✂ ±15 с</button></div>`).join("") : "";
		$$("#mbar i, #moList .mo").forEach(e => e.onclick = ev => { if (ev.target.dataset.take) return; const m = list[+e.dataset.i]; sv.currentTime = Math.max(0, m.t - 5); sv.play(); });
		$$("#moList [data-take]").forEach(b => b.onclick = () => { const m = list[+b.dataset.take]; cutA = Math.max(0, m.t - 15); cutB = Math.min(vdur() || 1e9, m.t + 15); upd(); sv.currentTime = cutA; toast("Отрезок выставлен — поправь и жми «✂ Вырезать клип»"); });
	};
	ST.drawMo = drawMo; drawMo();
	$("#moKw").onkeydown = e => e.stopPropagation();
	$("#moAC").onclick = () => { stopLoop(); sv.pause(); openAutocut({ url: ST.url }); };
	$("#moGo").onclick = async () => {
		const j = await api("/api/stream/moments", { token: ST.token, marks: $("#moMarks").checked, chat: $("#moChat").checked, loud: $("#moLoud").checked, clips: $("#moClips").checked, words: $("#moWords").checked, keywords: $("#moKw").value });
		if (j.error) return toast(j.error);
		startJob(j); ST.moJob = j.id; $("#moList").innerHTML = `<div class="hint">Ищу… прогресс — слева внизу.</div>`;
	};
	const loop = () => {
		if (mode !== "stream" || !document.body.contains(sv)) return;
		const d = vdur();
		if (d) { if (document.activeElement !== $("#sseek")) $("#sseek").value = sv.currentTime / d * 1000; $("#stm").textContent = hms(sv.currentTime) + " / " + hms(d); }
		if (stopAt != null && sv.currentTime >= stopAt) { sv.pause(); stopAt = null; }
		loopId = requestAnimationFrame(loop);
	};
	loop();
	document.onkeydown = e => {
		if (mode !== "stream") return;
		if (mode !== "stream" || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
		if (e.code === "Space") { e.preventDefault(); sv.paused ? sv.play() : sv.pause(); }
		else if (e.key === "ArrowLeft") sv.currentTime -= 2; else if (e.key === "ArrowRight") sv.currentTime += 2;
		else if (e.key === "[" || e.key === "х" || e.key === "Х") $("#setA").click(); else if (e.key === "]" || e.key === "ъ" || e.key === "Ъ") $("#setB").click();
	};
}


