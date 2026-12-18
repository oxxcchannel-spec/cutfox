// ================================================================== таймлайн как в Премьере (canvas)
// Сверху вниз: Субтитры · Зумы · Vn…V2 · V1 (главная) · A1 (звук V1) · A2…An.
// Инструменты: V выделение, C лезвие, A всё дальше, Y сдвиг содержимого, H рука. Магнит (G) — V1 встык.
const TL = {
	cv: null, ctx: null, off: document.createElement("canvas"), W: 0, H: 0, dpr: 1,
	sx: 0, sy: 0, headW: 136, rulerH: 30, sbH: 14, tool: "select", snapLine: null, marq: null, drag: null,
	needStatic: true, rows: [], items: [], hover: null, follow: true,
};
let pxps = 60, snapOn = true, magnet = false;
const COL = { clip: "#3d2b63", frz: "#1f3a5c", image: "#6b4b16", video: "#7a2440", clipo: "#24507a", text: "#8a5a12", fx: "#5c2b8f", sound: "#1f5f5a", music: "#3f5a1f", zoom: "#2d4f8a", sub: "#3b2a5c", clipA: "#2c4a3a" };
const tracksV = () => (ED.tracks = ED.tracks || { V: [], A: [] }).V, tracksA = () => (ED.tracks = ED.tracks || { V: [], A: [] }).A;
function ensureTracks() {
	ED.tracks = ED.tracks || {}; ED.tracks.V = ED.tracks.V || []; ED.tracks.A = ED.tracks.A || [];
	while (ED.tracks.V.length < 3) ED.tracks.V.push({ name: "V" + (ED.tracks.V.length + 1) });
	while (ED.tracks.A.length < 3) ED.tracks.A.push({ name: "A" + (ED.tracks.A.length + 1) });
	const needV = Math.max(1, ...ED.inserts.filter(x => VK(x)).map(x => x.track || 2), ...ED.texts.map(x => x.track || 3), ...ED.fxl.map(x => x.track || 2));
	const needA = Math.max(1, ...ED.inserts.filter(x => !VK(x)).map(x => x.track || 2));
	while (ED.tracks.V.length < needV) ED.tracks.V.push({ name: "V" + (ED.tracks.V.length + 1) });
	while (ED.tracks.A.length < needA) ED.tracks.A.push({ name: "A" + (ED.tracks.A.length + 1) });
}
const VK = x => ["image", "video", "clip"].includes(x.kind);
const trOf = (k, n) => (k === "V" ? tracksV() : tracksA())[n - 1] || {};
const locked = (k, n) => !!trOf(k, n).lock;

// ---------------------------------------------------------------- строки и элементы
function tlRows() {
	ensureTracks();
	const rows = []; let y = TL.rulerH - TL.sy;
	const add = (key, kind, n, h, label) => { rows.push({ key, kind, n, y, h, label }); y += h; };
	add("SUB", "sub", 0, 24, "Субтитры");
	add("Z", "zoom", 0, 20, "Зумы");
	for (let n = tracksV().length; n >= 1; n--) add("V" + n, "V", n, trOf("V", n).h || (n === 1 ? 60 : 34), trOf("V", n).name || "V" + n);
	y += 6;
	for (let n = 1; n <= tracksA().length; n++) add("A" + n, "A", n, trOf("A", n).h || (n === 1 ? 40 : 34), trOf("A", n).name || "A" + n);
	add("ADD", "add", 0, 24, "");
	TL.contentH = y + TL.sy;
	return TL.rows = rows;
}
function tlItems() {
	const out = [], D = dur();
	for (const c of ED.clips) {
		out.push({ type: "clip", id: c.id, row: "V1", s: c.start, e: c.start + clen(c), o: c });
		out.push({ type: "clip", id: c.id, row: "A1", s: c.start, e: c.start + clen(c), o: c, linked: true });
	}
	for (const x of ED.inserts) {
		const e = x.kind === "music" && x.full ? Math.max(x.start + 0.1, D) : x.start + (x.dur || 0);
		out.push({ type: "ins", id: x.id, row: (VK(x) ? "V" : "A") + (x.track || 2), s: x.start, e, o: x });
	}
	for (const x of ED.texts) out.push({ type: "text", id: x.id, row: "V" + (x.track || 3), s: x.start, e: x.start + x.dur, o: x });
	for (const x of ED.fxl) out.push({ type: "fx", id: x.id, row: "V" + (x.track || 2), s: x.start, e: x.start + x.dur, o: x });
	for (const z of ED.zooms || []) out.push({ type: "zoom", id: z.id, row: "Z", s: z.start, e: z.start + z.dur, o: z });
	for (const ch of CH) out.push({ type: "sub", id: ch.key, row: "SUB", s: ch.s, e: Math.min(ch.e, D || ch.e), o: ch });
	return TL.items = out;
}
const tX = t => TL.headW + t * pxps - TL.sx;
const xT = x => (x - TL.headW + TL.sx) / pxps;
const rowAt = y => TL.rows.find(r => y >= r.y && y < r.y + r.h);
const rowByKey = k => TL.rows.find(r => r.key === k);

// ---------------------------------------------------------------- инициализация
function tlMount(box) {
	box.innerHTML = `<div class="tbar" id="tbar">
		<span class="tools">${[["select", "▸", "Выделение (V)"], ["razor", "✂", "Лезвие (C) — клик режет, Shift — все дорожки"], ["track", "⇥", "Выделить всё дальше (A)"], ["slip", "⇔", "Сдвиг содержимого куска (Y)"], ["hand", "✋", "Рука (H)"]]
			.map(([t, i, n]) => `<button class="btn tool ${TL.tool === t ? "on" : ""}" data-tool="${t}" title="${n}">${i}</button>`).join("")}</span>
		<span class="sep"></span>
		<button class="btn ${snapOn ? "on" : ""}" id="bSnap" title="Привязка к краям, курсору, маркерам (S)">🧲 Привязка</button>
		<button class="btn ${magnet ? "on" : ""}" id="bMag" title="Магнит: V1 всегда встык, удаление сдвигает остальное (G)">⧓ Магнит</button>
		<span class="sep"></span>
		<button class="btn" id="bSplit" title="Разрезать в точке курсора (Ctrl+K)">✂ Разрезать</button>
		<button class="btn" id="bFrz" title="Стоп-кадр (F)">❄</button>
		<button class="btn" id="bMark" title="Маркер (M)">◆ Маркер</button>
		<button class="btn" id="bIn" title="In (I)">⟦</button><button class="btn" id="bOut" title="Out (O)">⟧</button>
		<select id="bSpeed" title="Скорость выбранных кусков"><option value="">скорость</option>${[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map(v => `<option value="${v}">${v}×</option>`).join("")}</select>
		<span class="sep"></span>
		<button class="btn" id="bSil" title="Разрезать по тишине и удалить паузы">🔇 Тишина</button>
		<button class="btn" id="bZoomA" title="Зумы на громкие места">🔍 Зумы</button>
		<button class="btn" id="bBeat" title="Зумы в такт музыке">🥁 В такт</button>
		<button class="btn main" id="recBtn" title="Распознать речь в кусках на таймлайне">🧠 Субтитры</button>
		<div class="sp"></div>
		<button class="btn" id="zOut" title="Отдалить (−)">−</button><input type="range" id="zRange" min="0" max="1000" title="Масштаб"><button class="btn" id="zIn" title="Приблизить (=)">＋</button><button class="btn" id="zFit" title="Всё на экране (\\)">⤢</button>
	</div><div id="tlbox"><canvas id="tlc"></canvas></div>`;
	TL.cv = $("#tlc"); TL.ctx = TL.cv.getContext("2d");
	$$("#tbar [data-tool]").forEach(b => b.onclick = () => setTool(b.dataset.tool));
	$("#bSnap").onclick = () => { snapOn = !snapOn; $("#bSnap").classList.toggle("on", snapOn); };
	$("#bMag").onclick = toggleMagnet;
	$("#bSplit").onclick = () => splitAt(P.t, false); $("#bFrz").onclick = freezeHere; $("#bMark").onclick = addMark;
	$("#bIn").onclick = () => setIO(0); $("#bOut").onclick = () => setIO(1);
	$("#bSpeed").onchange = () => { const v = +$("#bSpeed").value; $("#bSpeed").value = ""; if (v) setSpeed(v); };
	$("#bSil").onclick = async () => { pause(); await saveNow(); startJob(await api("/api/edit/auto", { id: ED.id, what: "silence" })); };
	$("#bZoomA").onclick = async () => { pause(); await saveNow(); startJob(await api("/api/edit/auto", { id: ED.id, what: "zooms" })); };
	$("#bBeat").onclick = async () => { if (!ED.inserts.some(x => x.kind === "music")) return toast("Сначала добавь музыку (вкладка 🎵)"); await saveNow(); const r = await api("/api/edit/beats", { id: ED.id }); pushHist(); ED = r.edit; afterChange(false); toast(`Зумов в такт: ${r.n}`); };
	$("#recBtn").onclick = async () => { await saveNow(); startJob(await api("/api/edit/recognize", { id: ED.id })); toast("Распознаю речь в кусках на таймлайне…"); };
	$("#zOut").onclick = () => setZoom(pxps / 1.4); $("#zIn").onclick = () => setZoom(pxps * 1.4); $("#zFit").onclick = zoomFit;
	$("#zRange").oninput = e => setZoom(Math.exp(Math.log(4) + (+e.target.value / 1000) * (Math.log(900) - Math.log(4))));
	bindTL(); TL.resize(); renderTimeline();
}
TL.resize = () => {
	const box = $("#tlbox"); if (!box || !TL.cv) return;
	const r = box.getBoundingClientRect(); TL.dpr = window.devicePixelRatio || 1;
	TL.W = Math.max(100, r.width); TL.H = Math.max(60, r.height);
	TL.cv.width = TL.W * TL.dpr; TL.cv.height = TL.H * TL.dpr; TL.cv.style.width = TL.W + "px"; TL.cv.style.height = TL.H + "px";
	TL.off.width = TL.cv.width; TL.off.height = TL.cv.height; TL.needStatic = true;
};
function setTool(t) { TL.tool = t; $$("#tbar [data-tool]").forEach(b => b.classList.toggle("on", b.dataset.tool === t)); TL.cv && (TL.cv.style.cursor = { razor: "crosshair", hand: "grab", slip: "ew-resize", track: "e-resize" }[t] || "default"); }
function toggleMagnet() { magnet = !magnet; const b = $("#bMag"); if (b) b.classList.toggle("on", magnet); if (magnet && ED) { pushHist(); packV1(); afterChange(); } toast(magnet ? "Магнит: куски V1 встык" : "Магнит выключен: куски ставятся куда угодно"); }
function renderTimeline() { if (!ED || !TL.cv) return; CH = chunksTW(); TL.needStatic = true; syncZoomRange(); }
function syncZoomRange() { const z = $("#zRange"); if (z) z.value = Math.round((Math.log(pxps) - Math.log(4)) / (Math.log(900) - Math.log(4)) * 1000); }
function setZoom(v, anchorT) {
	const at = anchorT ?? (P.t >= xT(TL.headW) && P.t <= xT(TL.W) ? P.t : xT(TL.headW + (TL.W - TL.headW) / 2));
	const sx0 = tX(at); pxps = clamp(v, 4, 900);
	TL.sx = Math.max(0, TL.headW + at * pxps - sx0); TL.needStatic = true; syncZoomRange();
}
function zoomFit() { const D = Math.max(1, dur()); pxps = clamp((TL.W - TL.headW - 30) / D, 4, 900); TL.sx = 0; TL.needStatic = true; syncZoomRange(); }
function maxScroll() { return Math.max(0, (Math.max(dur(), xT(TL.W) - TL.sx / pxps) + 10) * pxps - (TL.W - TL.headW) * 0.5); }

// ---------------------------------------------------------------- рисование
const thumbImg = {};
function thumbFor(src) {
	const s = SRC[src]; if (!s || !s.thumbs) return null;
	if (!thumbImg[src]) { const im = new Image(); im.onload = () => TL.needStatic = true; im.src = fileUrl(s.thumbs.file); thumbImg[src] = im; }
	return thumbImg[src].complete && thumbImg[src].naturalWidth ? thumbImg[src] : null;
}
const PEAKS = {};
function peaksFor(file) {
	if (!file) return null;
	if (PEAKS[file] === undefined) { PEAKS[file] = null; api("/api/peaks?file=" + encodeURIComponent(file)).then(r => { if (r.peaks) { PEAKS[file] = r; TL.needStatic = true; } }); }
	return PEAKS[file];
}
const imgCache = {};
function imgFor(file) { if (!imgCache[file]) { const im = new Image(); im.onload = () => TL.needStatic = true; im.src = fileUrl(file); imgCache[file] = im; } return imgCache[file].complete && imgCache[file].naturalWidth ? imgCache[file] : null; }
function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); }
function fmtTC(t, frames) { t = Math.max(0, t); const m = Math.floor(t / 60), s = Math.floor(t % 60), f = Math.floor((t * 30 + 1e-6) % 30); return frames ? `${m}:${String(s).padStart(2, "0")}:${String(f).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`; }
function drawStatic() {
	const ctx = TL.off.getContext("2d"), W = TL.W, H = TL.H; TL.needStatic = false;
	ctx.setTransform(TL.dpr, 0, 0, TL.dpr, 0, 0);
	ctx.fillStyle = "#0e0916"; ctx.fillRect(0, 0, W, H);
	tlRows(); tlItems();
	const D = dur();
	// фон дорожек
	for (const r of TL.rows) {
		if (r.y + r.h < TL.rulerH || r.y > H) continue;
		ctx.fillStyle = r.kind === "V" ? (r.n === 1 ? "#171026" : "#130d20") : r.kind === "A" ? "#0f1a1a" : r.kind === "add" ? "#0e0916" : "#120c1c";
		ctx.fillRect(TL.headW, r.y, W - TL.headW, r.h);
		ctx.fillStyle = "#211833"; ctx.fillRect(TL.headW, r.y + r.h - 1, W - TL.headW, 1);
		if ((r.kind === "V" || r.kind === "A") && locked(r.kind, r.n)) { ctx.save(); ctx.globalAlpha = .12; ctx.strokeStyle = "#fff"; for (let x = TL.headW - (r.y % 12); x < W; x += 12) { ctx.beginPath(); ctx.moveTo(x, r.y + r.h); ctx.lineTo(x + r.h, r.y); ctx.stroke(); } ctx.restore(); }
	}
	// область после конца монтажа
	const ex = tX(D); if (ex < W) { ctx.fillStyle = "#0008"; ctx.fillRect(Math.max(TL.headW, ex), TL.rulerH, W - Math.max(TL.headW, ex), H); }
	// In/Out
	if (ED.io) { const a = tX(ED.io[0]), b = tX(ED.io[1]); ctx.fillStyle = "rgba(180,108,255,.08)"; ctx.fillRect(Math.max(TL.headW, a), TL.rulerH, Math.max(0, b - Math.max(TL.headW, a)), H); }
	// элементы
	ctx.save(); ctx.beginPath(); ctx.rect(TL.headW, TL.rulerH, W - TL.headW, H - TL.rulerH - TL.sbH); ctx.clip();
	const x0 = xT(TL.headW) - 1, x1 = xT(W) + 1;
	for (const it of TL.items) {
		if (it.e < x0 || it.s > x1) continue;
		const r = rowByKey(it.row); if (!r || r.y + r.h < TL.rulerH || r.y > H) continue;
		drawItem(ctx, it, r);
	}
	// стыки V1 (переходы)
	const v1r = rowByKey("V1");
	if (v1r) for (const [i, B, tr] of joinsJS()) {
		const x = tX(B); if (x < TL.headW || x > W) continue;
		const c = ED.clips[i], ty = (tr && tr.type) || "нет", on = ty !== "нет", xf = (S && TRANS_X.includes(ty));
		if (on) { const d = (tr.dur || (xf ? 0.5 : 0.3)) * pxps; ctx.fillStyle = xf ? "rgba(255,212,59,.28)" : "rgba(255,120,160,.3)"; rr(ctx, x - d / 2, v1r.y + 2, d, v1r.h - 4, 4); ctx.fill(); }
		ctx.fillStyle = isSelK("trans", c.id) ? "#ffd43b" : on ? "#ffd43b" : "#cbb8ef"; ctx.font = "14px Segoe UI"; ctx.textAlign = "center"; ctx.fillText(on ? "◆" : "◇", x, v1r.y + 15); ctx.textAlign = "left";
	}
	ctx.restore();
	// заголовки дорожек
	for (const r of TL.rows) {
		if (r.y + r.h < TL.rulerH || r.y > H) continue;
		ctx.fillStyle = "#1b1329"; ctx.fillRect(0, r.y, TL.headW, r.h); ctx.fillStyle = "#35284d"; ctx.fillRect(0, r.y + r.h - 1, TL.headW, 1); ctx.fillRect(TL.headW - 1, r.y, 1, r.h);
		ctx.font = "600 11.5px Segoe UI"; ctx.textBaseline = "middle";
		if (r.kind === "add") { ctx.fillStyle = "#9d90b6"; ctx.fillText("＋ V     ＋ A", 12, r.y + r.h / 2); continue; }
		const isV = r.kind === "V", isA = r.kind === "A";
		ctx.fillStyle = isV ? (r.n === 1 ? "#d9c2ff" : "#b9a6dd") : isA ? "#9fe3c8" : "#9d90b6";
		ctx.fillText(isV || isA ? r.key : r.label, 8, r.y + Math.min(r.h / 2, 13));
		if (isV || isA) {
			const t = trOf(r.kind, r.n), by = r.y + Math.min(r.h / 2, 13);
			if (t.name && t.name !== r.key) { ctx.fillStyle = "#9d90b6"; ctx.font = "11px Segoe UI"; ctx.fillText(t.name.slice(0, 12), 8, r.y + Math.min(r.h - 9, 28)); }
			const btns = isV ? [["👁", !t.hide, "hide"], ["🔒", !!t.lock, "lock"]] : [["M", !!t.mute, "mute"], ["S", !!t.solo, "solo"], ["🔒", !!t.lock, "lock"]];
			r.btns = [];
			btns.forEach(([ic, on, f], k) => {
				const bx = TL.headW - 26 - k * 24, bw = 21;
				ctx.fillStyle = (f === "hide" ? !on : on) ? (f === "mute" ? "#7a2440" : f === "solo" ? "#8a6a12" : f === "lock" ? "#5a4a80" : "#7a2440") : "#241a37";
				rr(ctx, bx, by - 9, bw, 18, 4); ctx.fill();
				ctx.fillStyle = "#fff"; ctx.font = (ic.length === 1 ? "700 11px" : "11px") + " Segoe UI"; ctx.textAlign = "center";
				ctx.globalAlpha = f === "hide" && !on ? .5 : 1; ctx.fillText(ic, bx + bw / 2, by + 1); ctx.globalAlpha = 1; ctx.textAlign = "left";
				r.btns.push({ x: bx, w: bw, f });
			});
		}
	}
	// линейка
	ctx.fillStyle = "#1b1329"; ctx.fillRect(0, 0, W, TL.rulerH); ctx.fillStyle = "#35284d"; ctx.fillRect(0, TL.rulerH - 1, W, 1);
	const steps = [1 / 30, 2 / 30, 5 / 30, 10 / 30, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600]; const step = steps.find(s => s * pxps >= 64) || 600;
	const frames = step < 1;
	ctx.font = "10.5px Segoe UI"; ctx.textBaseline = "top";
	for (let t = Math.floor(x0 / step) * step; t <= x1; t += step) {
		const x = tX(t); if (x < TL.headW) continue;
		ctx.fillStyle = "#4a3b66"; ctx.fillRect(x, 14, 1, TL.rulerH - 14);
		ctx.fillStyle = "#9d90b6"; ctx.fillText(fmtTC(t, frames), x + 3, 3);
		for (let k = 1; k < 4; k++) { const xx = tX(t + step * k / 4); if (xx > TL.headW) { ctx.fillStyle = "#2f2445"; ctx.fillRect(xx, 22, 1, TL.rulerH - 22); } }
	}
	if (ED.io) { const a = tX(ED.io[0]), b = tX(ED.io[1]); ctx.fillStyle = "rgba(180,108,255,.45)"; ctx.fillRect(Math.max(TL.headW, a), TL.rulerH - 6, Math.max(0, b - Math.max(TL.headW, a)), 6); }
	for (const m of ED.marks || []) { const x = tX(m.t); if (x < TL.headW || x > W) continue; ctx.fillStyle = m.color || "#4ade80"; ctx.beginPath(); ctx.moveTo(x - 6, 15); ctx.lineTo(x + 6, 15); ctx.lineTo(x + 6, 22); ctx.lineTo(x, 28); ctx.lineTo(x - 6, 22); ctx.fill(); if (m.name) { ctx.fillStyle = "#fff"; ctx.fillText(m.name.slice(0, 18), x + 8, 15); } }
	ctx.fillStyle = "#1b1329"; ctx.fillRect(0, 0, TL.headW, TL.rulerH);
	ctx.fillStyle = "#ece6f7"; ctx.font = "600 13px Segoe UI"; ctx.textBaseline = "middle"; ctx.fillText(fmtTC(P.t, true), 10, TL.rulerH / 2); TL.tcDrawnAt = P.t;
	// полоса прокрутки = масштаб (тянуть края)
	const sbY = H - TL.sbH, total = Math.max(D + 5, xT(W) + 1), vis = (W - TL.headW) / pxps, a0 = xT(TL.headW) / total, a1 = Math.min(1, a0 + vis / total);
	ctx.fillStyle = "#120c1c"; ctx.fillRect(0, sbY, W, TL.sbH);
	const tx0 = TL.headW + a0 * (W - TL.headW - 4), tx1 = TL.headW + a1 * (W - TL.headW - 4);
	ctx.fillStyle = "#35284d"; rr(ctx, tx0, sbY + 2, Math.max(16, tx1 - tx0), TL.sbH - 4, 6); ctx.fill();
	ctx.fillStyle = "#6c4aa0"; ctx.beginPath(); ctx.arc(tx0 + 6, sbY + TL.sbH / 2, 4, 0, 7); ctx.arc(Math.max(tx0 + 16, tx1) - 6, sbY + TL.sbH / 2, 4, 0, 7); ctx.fill();
	TL.sb = { y: sbY, x0: tx0, x1: Math.max(tx0 + 16, tx1), total };
}
function drawItem(ctx, it, r) {
	const o = it.o, x = tX(it.s), w = Math.max(3, (it.e - it.s) * pxps), y = r.y + 2, h = r.h - 5;
	const sel = isSelK(it.type, it.id) || (it.type === "clip" && isSelK("clip", it.id));
	const off = o.off || (r.kind === "V" && trOf("V", r.n).hide) || (r.kind === "A" && trOf("A", r.n).mute);
	let col = it.type === "clip" ? (it.linked ? COL.clipA : o.kind === "freeze" ? COL.frz : COL.clip) : it.type === "ins" ? (o.kind === "clip" ? COL.clipo : COL[o.kind]) : COL[it.type];
	ctx.save(); ctx.globalAlpha = off ? .38 : 1;
	rr(ctx, x, y, w, h, 5); ctx.fillStyle = col; ctx.fill(); ctx.save(); ctx.clip();
	if (it.type === "clip" && !it.linked) {
		const im = thumbFor(o.src), th = SRC[o.src] && SRC[o.src].thumbs;
		if (im && th && h > 26) {
			const thh = h - 14, tw = thh * 16 / 9, a = Math.max(x, TL.headW - tw), b = Math.min(x + w, TL.W);
			for (let xx = x + Math.floor((a - x) / tw) * tw; xx < b; xx += tw) {
				const ts = o.kind === "freeze" ? o.in : srcTime(o, (xx - x + tw / 2) / pxps), idx = clamp(Math.floor(ts / th.step), 0, th.n - 1);
				ctx.drawImage(im, (idx % th.cols) * 160, Math.floor(idx / th.cols) * 90, 160, 90, xx, y + 14, tw, thh);
			}
		}
	} else if ((it.type === "clip" && it.linked) || (it.type === "ins" && o.kind === "clip")) {
		const s = SRC[o.src], vk = o.mute ? 0 : Math.min(2, o.vol ?? 1);
		if (s && s.rms && s.rms.length && vk) {
			ctx.fillStyle = "rgba(120,230,180,.75)"; const mid = y + h / 2 + 3;
			const a = Math.max(x, TL.headW), b = Math.min(x + w, TL.W);
			for (let xx = a; xx < b; xx += 2) { const ts = it.type === "clip" ? srcTime(o, (xx - x) / pxps) : (o.in || 0) + (xx - x) / pxps; const v = (s.rms[Math.floor(ts / s.hop)] || 0) * vk, hh = Math.min(h / 2 - 3, Math.sqrt(v) * h); ctx.fillRect(xx, mid - hh, 2, hh * 2); }
		}
	} else if (it.type === "ins" && (o.kind === "sound" || o.kind === "music" || o.kind === "video")) {
		const pk = peaksFor(o.file);
		if (pk && r.kind === "A") {
			ctx.fillStyle = "rgba(160,240,200,.7)"; const mid = y + h / 2 + 3, a = Math.max(x, TL.headW), b = Math.min(x + w, TL.W), vk = Math.min(2, o.vol ?? 1) * (o.kind === "music" ? 3 : 1);
			for (let xx = a; xx < b; xx += 2) { let ts = (o.in || 0) + (xx - x) / pxps; if (o.kind === "music" && pk.dur) ts %= pk.dur; const v = (pk.peaks[Math.floor(ts / pk.hop)] || 0) * vk, hh = Math.min(h / 2 - 3, v * h * 0.5); ctx.fillRect(xx, mid - hh, 2, Math.max(1, hh * 2)); }
		}
		if (o.kind === "video" && r.kind === "V") { const im = o.thumb ? imgFor(o.thumb) : null; if (im) ctx.drawImage(im, x, y + 12, (h - 12) * im.naturalWidth / im.naturalHeight, h - 12); }
	} else if (it.type === "ins" && o.kind === "image") {
		const im = imgFor(o.file); if (im && h > 20) { const tw = (h - 12) * im.naturalWidth / im.naturalHeight; for (let xx = x; xx < Math.min(x + w, TL.W); xx += tw + 4) ctx.drawImage(im, xx, y + 12, tw, h - 12); }
	}
	// затухания звука
	if ((r.kind === "A" || it.type === "fx") && (o.fi || o.fo || o.fadein || o.fadeout)) {
		ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 1.5; ctx.beginPath();
		const fi = (o.fi ?? o.fadein ?? 0) * pxps, fo = (o.fo ?? o.fadeout ?? 0) * pxps;
		ctx.moveTo(x, y + h); ctx.lineTo(x + fi, y + 2); ctx.lineTo(x + w - fo, y + 2); ctx.lineTo(x + w, y + h); ctx.stroke();
	}
	ctx.restore();
	// подпись
	ctx.fillStyle = "#fff"; ctx.font = "11px Segoe UI"; ctx.textBaseline = "top";
	const lab = itemLabel(it);
	const lx = Math.max(x + 4, TL.headW + 4);
	if (w > 18) { ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.fillStyle = "#000a"; const tw = Math.min(ctx.measureText(lab).width + 8, w - 4); ctx.fillRect(lx - 3, y + 1, tw, 13); ctx.fillStyle = "#fff"; ctx.fillText(lab, lx, y + 2); ctx.restore(); }
	// ключевые кадры
	const kf = o.kf; if (kf && sel) { const ts = new Set(); for (const p in kf) for (const k of kf[p] || []) ts.add(+k[0]); ctx.fillStyle = "#ffd43b"; for (const t of ts) { const kx = x + t * pxps; if (kx < x - 1 || kx > x + w + 1) continue; ctx.beginPath(); ctx.moveTo(kx, y + h - 9); ctx.lineTo(kx + 5, y + h - 4); ctx.lineTo(kx, y + h + 1); ctx.lineTo(kx - 5, y + h - 4); ctx.fill(); } }
	if (sel) { ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 2; rr(ctx, x + 1, y + 1, w - 2, h - 2, 5); ctx.stroke(); }
	else { ctx.strokeStyle = "#ffffff22"; ctx.lineWidth = 1; rr(ctx, x + .5, y + .5, w - 1, h - 1, 5); ctx.stroke(); }
	if (o.kind === "music" && o.full) { ctx.fillStyle = "#fff8"; ctx.fillText("→ до конца", x + w - 70, y + h - 14); }
	ctx.restore();
}
function itemLabel(it) {
	const o = it.o;
	if (it.type === "clip") { const b = []; if (o.kind === "freeze") b.push("❄"); if (o.reverse) b.push("⟲"); if (o.speed && o.speed !== 1 && o.kind !== "freeze") b.push(o.speed + "×"); if ((o.fx || []).length) b.push("✨" + o.fx.length); if (o.kf && Object.keys(o.kf).length) b.push("◇"); if (o.mute && it.linked) b.push("🔇"); if (o.voice && o.voice !== "нет" && it.linked) b.push("🎙"); return b.join(" ") + " " + (it.linked ? "" : o.src.replace(/\.[^.]+$/, "")); }
	if (it.type === "ins") return ({ sound: "🔊", image: "🖼", video: "🎬", music: "🎵", clip: "🎞" }[o.kind] || "") + " " + (o.title || (o.src || "").replace(/\.[^.]+$/, "") || "");
	if (it.type === "text") return "T " + String(o.text || "").replace(/\n/g, " ");
	if (it.type === "fx") return "✨ " + (o.fx || []).map(f => (FXCAT[f.id] || {}).name || f.id).join(", ");
	if (it.type === "zoom") return "🔍" + (o.shake ? "⚡" : "") + (o.beat ? "♪" : "");
	if (it.type === "sub") return o.words.map(w => w.t).join(" ");
	return "";
}
function drawTL() {
	if (!TL.cv || !ED || mode !== "edit") return;
	if (TL.needStatic || (Math.abs((TL.tcDrawnAt ?? -1) - P.t) > 0.02 && !P.playing)) drawStatic();
	const ctx = TL.ctx; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(TL.off, 0, 0);
	ctx.setTransform(TL.dpr, 0, 0, TL.dpr, 0, 0);
	if (P.playing) { ctx.fillStyle = "#1b1329"; ctx.fillRect(0, 0, TL.headW, TL.rulerH); ctx.fillStyle = "#ece6f7"; ctx.font = "600 13px Segoe UI"; ctx.textBaseline = "middle"; ctx.fillText(fmtTC(P.t, true), 10, TL.rulerH / 2); }
	const x = tX(P.t);
	if (x >= TL.headW && x <= TL.W) { ctx.fillStyle = "#ff4d6d"; ctx.fillRect(x - 1, 0, 2, TL.H - TL.sbH); ctx.beginPath(); ctx.moveTo(x - 7, 0); ctx.lineTo(x + 7, 0); ctx.lineTo(x + 7, 8); ctx.lineTo(x, 15); ctx.lineTo(x - 7, 8); ctx.fill(); }
	if (TL.snapLine != null) { const sx = tX(TL.snapLine); ctx.fillStyle = "#ffd43b"; ctx.fillRect(sx - 0.5, TL.rulerH, 1.5, TL.H - TL.rulerH - TL.sbH); }
	if (TL.marq) { const m = TL.marq; ctx.strokeStyle = "#b46cff"; ctx.setLineDash([4, 3]); ctx.strokeRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0)); ctx.setLineDash([]); ctx.fillStyle = "rgba(180,108,255,.1)"; ctx.fillRect(Math.min(m.x0, m.x1), Math.min(m.y0, m.y1), Math.abs(m.x1 - m.x0), Math.abs(m.y1 - m.y0)); }
	if (TL.ghost) { const g = TL.ghost, r = rowByKey(g.row); if (r) { ctx.fillStyle = "rgba(255,212,59,.25)"; ctx.fillRect(tX(g.s), r.y + 2, Math.max(4, (g.e - g.s) * pxps), r.h - 5); } }
	if (TL.tip) { ctx.font = "12px Segoe UI"; const w = ctx.measureText(TL.tip.text).width + 12; ctx.fillStyle = "#000c"; ctx.fillRect(TL.tip.x + 12, TL.tip.y - 26, w, 20); ctx.fillStyle = "#ffd43b"; ctx.textBaseline = "middle"; ctx.fillText(TL.tip.text, TL.tip.x + 18, TL.tip.y - 16); }
}
function followPlayhead() {
	if (!TL.cv) return; const x = tX(P.t);
	if (x > TL.W - 40) { TL.sx += (TL.W - TL.headW) * 0.75; TL.needStatic = true; }
	else if (x < TL.headW) { TL.sx = Math.max(0, TL.sx - (TL.headW - x) - 60); TL.needStatic = true; }
}

// ---------------------------------------------------------------- попадание
function hitTL(px, py) {
	if (py >= TL.H - TL.sbH) return { area: "sb" };
	if (py < TL.rulerH) { if (px < TL.headW) return { area: "corner" }; const t = xT(px); const m = (ED.marks || []).find(m => Math.abs(tX(m.t) - px) < 7); return { area: "ruler", t, marker: m }; }
	const r = rowAt(py);
	if (px < TL.headW) {
		if (!r) return { area: "none" };
		if (r.kind === "add") return { area: "add", which: px < TL.headW / 2 ? "V" : "A" };
		const b = (r.btns || []).find(b => px >= b.x && px <= b.x + b.w);
		const edge = py > r.y + r.h - 5 && (r.kind === "V" || r.kind === "A");
		return { area: "head", row: r, btn: b && b.f, edge };
	}
	const t = xT(px);
	if (!r) return { area: "empty", t };
	if (r.key === "V1") for (const [i, B] of joinsJS()) if (Math.abs(tX(B) - px) < 7 && py < r.y + 22) return { area: "join", t, clip: ED.clips[i], row: r };
	const cands = TL.items.filter(it => it.row === r.key && px >= tX(it.s) - 3 && px <= tX(it.e) + 3);
	let it = cands.reverse().find(it => px >= tX(it.s) && px <= tX(it.e)) || cands[0];
	if (!it) return { area: "empty", t, row: r };
	const x = tX(it.s), x2 = tX(it.e), wpx = x2 - x;
	if (isSelK(it.type, it.id) && it.o.kf && py > r.y + r.h - 12) {
		for (const p in it.o.kf) for (const k of it.o.kf[p]) if (Math.abs(x + k[0] * pxps - px) < 6) return { area: "kf", it, t, kt: +k[0], row: r };
	}
	const ez = Math.min(8, wpx / 4);
	const edge = it.type === "sub" ? null : px - x < ez ? "l" : x2 - px < ez ? "r" : null;
	return { area: "item", it, edge, t, row: r };
}

// ---------------------------------------------------------------- привязка
function snapPoints(exclude) {
	const pts = [0, P.t, dur(), ...(ED.marks || []).map(m => m.t)];
	if (ED.io) pts.push(ED.io[0], ED.io[1]);
	for (const it of TL.items) if (!exclude.has(it.type + ":" + it.id) && it.type !== "sub") pts.push(it.s, it.e);
	return pts;
}
function snapTo(t, pts) {
	TL.snapLine = null; if (!snapOn) return t;
	let best = t, bd = 9 / pxps;
	for (const p of pts) { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } }
	if (best !== t) TL.snapLine = best;
	return best;
}
const frameT = t => Math.round(t * 30) / 30;

// ---------------------------------------------------------------- доступ к элементам
function objOf(type, id) {
	if (type === "clip" || type === "trans") return ED.clips.find(c => c.id === id);
	if (type === "ins") return ED.inserts.find(x => x.id === id);
	if (type === "text") return ED.texts.find(x => x.id === id);
	if (type === "fx") return ED.fxl.find(x => x.id === id);
	if (type === "zoom") return (ED.zooms || []).find(x => x.id === id);
	if (type === "sub") return CH.find(c => c.key === id);
}
const iStart = (type, o) => o.start;
const iDur = (type, o) => type === "clip" ? clen(o) : (o.kind === "music" && o.full ? Math.max(0.1, dur() - o.start) : o.dur);
function rowOfObj(type, o) { return type === "clip" ? "V1" : type === "ins" ? (VK(o) ? "V" : "A") + (o.track || 2) : type === "zoom" ? "Z" : "V" + (o.track || (type === "text" ? 3 : 2)); }
function selected() { return [...msel].map(k => { const i = k.indexOf(":"), type = k.slice(0, i), id = k.slice(i + 1); return { type, id, o: objOf(type, id) }; }).filter(x => x.o && x.type !== "sub" && x.type !== "trans"); }
function rowLocked(key) { const k = key[0], n = +key.slice(1); return (k === "V" || k === "A") && n ? locked(k, n) : false; }

// ---------------------------------------------------------------- мышь
function bindTL() {
	const cv = TL.cv;
	const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
	cv.onpointerdown = e => {
		closeCtx(); if (e.button === 1 || TL.tool === "hand") return startHand(e);
		if (e.button === 2) return;
		const [px, py] = pos(e), h = hitTL(px, py);
		cv.setPointerCapture(e.pointerId);
		if (h.area === "ruler" || h.area === "corner") {
			if (h.marker) return dragMarker(e, h.marker);
			pause(); seekTL(h.t ?? 0);
			return drag(e, m => { const [mx] = pos(m); seekTL(snapTo(xT(mx), snapPoints(new Set()))); }, () => { TL.snapLine = null; });
		}
		if (h.area === "sb") return dragScrollbar(e, px);
		if (h.area === "add") { pushHist(); if (h.which === "V") tracksV().push({ name: "V" + (tracksV().length + 1) }); else tracksA().push({ name: "A" + (tracksA().length + 1) }); return afterChange(); }
		if (h.area === "head") {
			const k = h.row.kind, n = h.row.n;
			if (h.btn) { pushHist(); const t = trOf(k, n); t[h.btn] = !t[h.btn]; return afterChange(); }
			if (h.edge) { const t = trOf(k, n), h0 = h.row.h, y0 = e.clientY; return drag(e, m => { t.h = clamp(Math.round(h0 + m.clientY - y0), 24, 160); TL.needStatic = true; }, () => saveEdit()); }
			if (k === "V" || k === "A") { const items = TL.items.filter(it => it.row === h.row.key && !it.linked); msel = new Set(e.ctrlKey ? msel : []); items.forEach(it => msel.add(it.type + ":" + it.id)); sel = items[0] ? { type: items[0].type, id: items[0].id } : null; TL.needStatic = true; renderPanel(); }
			return;
		}
		if (h.area === "join") { clickSelect(e, { type: "trans", id: h.clip.id }); panel = "props"; renderPanelTabs(); renderPanel(); return; }
		if (h.area === "kf") return dragKey(e, h);
		if (TL.tool === "razor" && h.area === "item") { const t = snapTo(h.t, snapPoints(new Set())); TL.snapLine = null; return e.shiftKey ? splitAt(t, true) : splitItem(h.it, t); }
		if (TL.tool === "track" && (h.area === "item" || h.area === "empty")) {
			const t = h.t; msel = new Set();
			for (const it of TL.items) if (it.s >= t - 1e-3 && !it.linked && it.type !== "sub" && (!e.shiftKey || (h.row && it.row === h.row.key))) msel.add(it.type + ":" + it.id);
			const f = [...msel][0]; sel = f ? { type: f.split(":")[0], id: f.slice(f.indexOf(":") + 1) } : null; TL.needStatic = true; renderPanel();
			if (msel.size) return moveDrag(e, h, null);
			return;
		}
		if (h.area === "empty") {
			const add = e.ctrlKey || e.shiftKey, before = new Set(msel), x0 = px, y0 = py; let moved = false;
			return drag(e, m => {
				const [mx, my] = pos(m); if (Math.abs(mx - x0) + Math.abs(my - y0) > 5) moved = true; if (!moved) return;
				TL.marq = { x0, y0, x1: mx, y1: my };
				const ta = xT(Math.min(x0, mx)), tb = xT(Math.max(x0, mx)), ya = Math.min(y0, my), yb = Math.max(y0, my);
				msel = new Set(add ? before : []);
				for (const it of TL.items) { const r = rowByKey(it.row); if (!r || it.linked) continue; if (it.e > ta && it.s < tb && r.y + r.h > ya && r.y < yb) msel.add(it.type + ":" + it.id); }
				TL.needStatic = true;
			}, () => {
				TL.marq = null;
				if (!moved) { if (!add) selectOnly(null); pause(); seekTL(h.t); renderPanel(); TL.needStatic = true; return; }
				const f = [...msel][0]; sel = f ? { type: f.split(":")[0], id: f.slice(f.indexOf(":") + 1) } : null; renderPanel(); TL.needStatic = true;
			});
		}
		if (h.area !== "item") return;
		const it = h.it;
		if (it.type === "sub") { clickSelect(e, { type: "sub", id: it.id }); seekTL(it.s + 0.01); panel = "props"; renderPanelTabs(); renderPanel(); return; }
		if (!h.edge && !(TL.tool === "slip")) { if (!isSelK(it.type, it.id) || e.ctrlKey || e.shiftKey) clickSelect(e, { type: it.type, id: it.id }); else { sel = { type: it.type, id: it.id }; renderPanel(); } }
		else if (!isSelK(it.type, it.id)) { selectOnly({ type: it.type, id: it.id }); renderPanel(); }
		panel = "props"; renderPanelTabs(); TL.needStatic = true;
		if (e.ctrlKey || (e.shiftKey && !h.edge)) return;
		if (rowLocked(it.row)) return toast("Дорожка закрыта 🔒");
		if (TL.tool === "slip") return slipDrag(e, it);
		if (h.edge) return trimDrag(e, it, h.edge);
		return moveDrag(e, h, it);
	};
	cv.onpointermove = e => {
		if (TL.drag) return;
		const [px, py] = pos(e), h = hitTL(px, py);
		let cur = { razor: "crosshair", hand: "grab", slip: "ew-resize", track: "e-resize" }[TL.tool] || "default";
		if (TL.tool === "select") { if (h.area === "item" && h.edge) cur = h.edge === "l" ? "w-resize" : "e-resize"; else if (h.area === "kf") cur = "ew-resize"; else if (h.area === "head" && h.edge) cur = "ns-resize"; else if (h.area === "ruler") cur = "col-resize"; }
		cv.style.cursor = cur;
	};
	cv.ondblclick = e => {
		const [px, py] = pos(e), h = hitTL(px, py);
		if (h.area === "ruler" && h.marker) { const n = prompt("Название маркера:", h.marker.name || ""); if (n != null) { pushHist(); h.marker.name = n; afterChange(); } }
		else if (h.area === "head" && (h.row.kind === "V" || h.row.kind === "A")) { const t = trOf(h.row.kind, h.row.n), n = prompt("Название дорожки:", t.name || h.row.key); if (n != null) { pushHist(); t.name = n.trim() || h.row.key; afterChange(); } }
		else if (h.area === "item" && h.it.type === "text") { panel = "props"; renderPanel(); setTimeout(() => { const i = $("#txT"); if (i) { i.focus(); i.select(); } }, 30); }
	};
	cv.oncontextmenu = e => { e.preventDefault(); const [px, py] = pos(e); tlMenu(e, hitTL(px, py)); };
	cv.onwheel = e => {
		e.preventDefault();
		const [px] = pos(e);
		if (e.ctrlKey || e.altKey) setZoom(pxps * (e.deltaY < 0 ? 1.18 : 0.85), xT(Math.max(TL.headW, px)));
		else if (e.shiftKey || px < TL.headW) { TL.sy = clamp(TL.sy + e.deltaY, 0, Math.max(0, TL.contentH - TL.H + TL.sbH + 10)); }
		else { TL.sx = clamp(TL.sx + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY), 0, maxScroll()); }
		TL.needStatic = true;
	};
	// перетаскивание из библиотеки
	cv.ondragover = e => {
		e.preventDefault(); const [px, py] = pos(e), r = rowAt(py), t = Math.max(0, xT(px));
		TL.ghost = r && r.kind !== "add" ? { row: r.key, s: snapTo(t, snapPoints(new Set())), e: snapTo(t, snapPoints(new Set())) + 2 } : null;
	};
	cv.ondragleave = () => { TL.ghost = null; TL.snapLine = null; };
	cv.ondrop = e => { e.preventDefault(); const g = TL.ghost; TL.ghost = null; TL.snapLine = null; const [px, py] = pos(e); let d = null; try { d = JSON.parse(e.dataTransfer.getData("application/x-cutfox") || "null"); } catch (x) {} if (!d) return; dropOnTL(d, rowAt(py), g ? g.s : Math.max(0, xT(px)), hitTL(px, py)); };
}
function drag(e, move, up) {
	TL.drag = true;
	const mv = m => { move(m); autoscroll(m); };
	const u = m => { removeEventListener("pointermove", mv); removeEventListener("pointerup", u); TL.drag = false; TL.tip = null; clearInterval(TL.asi); TL.asi = null; up && up(m); TL.needStatic = true; };
	addEventListener("pointermove", mv); addEventListener("pointerup", u);
}
function autoscroll(m) {
	const r = TL.cv.getBoundingClientRect(), x = m.clientX - r.left;
	TL.asx = x > TL.W - 30 ? 14 : x < TL.headW + 20 && x > TL.headW - 40 ? -14 : 0;
	if (TL.asx && !TL.asi) TL.asi = setInterval(() => { if (!TL.asx) return; TL.sx = clamp(TL.sx + TL.asx, 0, maxScroll()); TL.needStatic = true; }, 30);
}
function startHand(e) { const sx0 = TL.sx, sy0 = TL.sy, x0 = e.clientX, y0 = e.clientY; TL.cv.style.cursor = "grabbing"; drag(e, m => { TL.sx = clamp(sx0 - (m.clientX - x0), 0, maxScroll()); TL.sy = clamp(sy0 - (m.clientY - y0), 0, Math.max(0, TL.contentH - TL.H + TL.sbH + 10)); TL.needStatic = true; }); }
function dragScrollbar(e, px) {
	const sb = TL.sb; if (!sb) return; const x0 = e.clientX, sx0 = TL.sx, p0 = pxps, wpx = TL.W - TL.headW - 4;
	const which = Math.abs(px - sb.x0) < 10 ? "l" : Math.abs(px - sb.x1) < 10 ? "r" : px > sb.x0 && px < sb.x1 ? "m" : "jump";
	if (which === "jump") { TL.sx = clamp((px - TL.headW) / wpx * sb.total * pxps - (TL.W - TL.headW) / 2, 0, maxScroll()); TL.needStatic = true; return; }
	const t0 = xT(TL.headW), t1 = xT(TL.W);
	drag(e, m => {
		const dt = (m.clientX - x0) / wpx * sb.total;
		if (which === "m") TL.sx = clamp(sx0 + dt * p0, 0, maxScroll());
		else { const a = which === "l" ? clamp(t0 + dt, 0, t1 - 0.2) : t0, b = which === "r" ? Math.max(t0 + 0.2, t1 + dt) : t1; pxps = clamp((TL.W - TL.headW) / (b - a), 4, 900); TL.sx = Math.max(0, a * pxps); syncZoomRange(); }
		TL.needStatic = true;
	});
}
function dragMarker(e, m) { const snap = JSON.stringify(ED), x0 = e.clientX, t0 = m.t; let moved = false; drag(e, mm => { moved = true; m.t = Math.max(0, frameT(t0 + (mm.clientX - x0) / pxps)); TL.needStatic = true; }, () => { if (moved) { hist.push(snap); fut = []; afterChange(); } else { pause(); seekTL(m.t); } }); }
function dragKey(e, h) {
	const o = h.it.o, snap = JSON.stringify(ED), x0 = e.clientX, kt = h.kt; let moved = false, cur = kt;
	drag(e, m => {
		const nt = clamp(frameT(kt + (m.clientX - x0) / pxps), 0, iDur(h.it.type, o)); if (Math.abs(m.clientX - x0) > 2) moved = true; if (!moved) return;
		for (const p in o.kf) for (const k of o.kf[p]) if (Math.abs(k[0] - cur) < 1e-4) k[0] = +nt.toFixed(3);
		cur = nt; TL.tip = { x: m.clientX - TL.cv.getBoundingClientRect().left, y: m.clientY - TL.cv.getBoundingClientRect().top, text: "◆ " + fmtTC(o.start + nt, true) }; TL.needStatic = true; dirty = true;
	}, () => { if (moved) { for (const p in o.kf) o.kf[p].sort((a, b) => a[0] - b[0]); hist.push(snap); fut = []; afterChange(); } else { pause(); seekTL(o.start + kt); } });
}
// ---------------------------------------------------------------- перемещение
function moveDrag(e, h, grab) {
	const snap0 = JSON.stringify(ED), x0 = e.clientX, y0 = e.clientY; let moved = false;
	let group = selected().filter(x => !rowLocked(rowOfObj(x.type, x.o)));
	const dupMode = e.altKey;
	const orig = new Map(group.map(x => [x.o, { s: x.o.start, row: rowOfObj(x.type, x.o) }]));
	const ex = new Set(group.map(x => x.type + ":" + x.id));
	const pts = snapPoints(ex);
	const gs = Math.min(...group.map(x => x.o.start)), ge = Math.max(...group.map(x => x.o.start + iDur(x.type, x.o)));
	const startRow = h.row ? h.row.key : null;
	let rowShift = 0;
	drag(e, m => {
		const dxp = m.clientX - x0, dyp = m.clientY - y0;
		if (!moved && Math.abs(dxp) + Math.abs(dyp) < 4) return;
		if (!moved) { moved = true; if (dupMode) { group = duplicateSel(); for (const x of group) orig.set(x.o, { s: x.o.start, row: rowOfObj(x.type, x.o) }); } }
		let dt = dxp / pxps;
		const ns = snapTo(gs + dt, pts), ne = snapTo(ge + dt, pts);
		if (TL.snapLine != null) dt = (Math.abs(ns - (gs + dt)) <= Math.abs(ne - (ge + dt)) && ns !== gs + dt) ? ns - gs : (ne !== ge + dt ? ne - ge : ns - gs);
		dt = Math.max(dt, -gs);
		for (const x of group) x.o.start = +(orig.get(x.o).s + dt).toFixed(3);
		// вертикально: сменить дорожку (одна дорожка в выделении)
		const r = rowAt(m.clientY - TL.cv.getBoundingClientRect().top);
		const rows = new Set(group.map(x => orig.get(x.o).row));
		if (r && startRow && rows.size === 1 && (r.kind === "V" || r.kind === "A")) {
			const kind0 = startRow[0], n0 = +startRow.slice(1);
			if (r.kind === kind0) rowShift = r.n - n0;
		}
		TL.ghostRows = rowShift; TL.needStatic = true; dirty = true;
		const T = group.length ? Math.min(...group.map(x => x.o.start)) : 0;
		TL.tip = { x: m.clientX - TL.cv.getBoundingClientRect().left, y: m.clientY - TL.cv.getBoundingClientRect().top, text: fmtTC(T, true) + (dt >= 0 ? "  +" : "  −") + fmtTC(Math.abs(dt), true) + (rowShift ? `  → ${startRow[0]}${+startRow.slice(1) + rowShift}` : "") };
		if (magnet && group.some(x => x.type === "clip")) { const g0 = group.find(x => x.type === "clip"); TL.insertAt = g0.o.start; }
	}, () => {
		TL.snapLine = null;
		if (!moved) { if (!e.ctrlKey && !e.shiftKey && grab) { selectOnly({ type: grab.type, id: grab.id }); renderPanel(); } pause(); seekTL(h.t); return; }
		if (rowShift) for (const x of group) changeTrack(x, rowOfObj(x.type, x.o), rowShift);
		const clipsMoved = group.filter(x => x.type === "clip").map(x => x.o);
		if (clipsMoved.length) { if (magnet) magnetReorder(clipsMoved); else v1Overwrite(clipsMoved); }
		hist.push(snap0); fut = []; afterChange();
	});
}
function changeTrack(x, row, shift) {
	const kind = row[0], n = +row.slice(1), nn = Math.max(1, n + shift);
	if (kind === "V") {
		if (x.type === "clip" && nn > 1) { // V1 → V2+: кусок становится «картинкой в картинке»
			const c = x.o; ED.clips = ED.clips.filter(q => q !== c);
			const [W] = fmtWH();
			ED.inserts.push({ id: c.id, kind: "clip", src: c.src, in: c.in, start: c.start, dur: +((c.out - c.in) / (c.speed || 1)).toFixed(3), track: nn, x: Math.round(W / 2), y: Math.round(fmtWH()[1] / 2), w: Math.round(W * .62), fi: 0, fo: 0 });
			return;
		}
		if (x.type === "ins" && x.o.kind === "clip" && nn === 1) { // V2+ → V1
			const o = x.o; ED.inserts = ED.inserts.filter(q => q !== o);
			ED.clips.push({ id: o.id, src: o.src, in: o.in || 0, out: +((o.in || 0) + o.dur).toFixed(3), speed: 1, start: o.start, layout: S.раскладка.по_умолчанию || "разделить" });
			return;
		}
		if (x.type === "clip") return;
		if (nn === 1) return toast("На V1 — только куски видео. Текст и вставки — на V2 и выше");
		while (tracksV().length < nn) tracksV().push({ name: "V" + (tracksV().length + 1) });
		x.o.track = nn;
	} else if (kind === "A" && x.type === "ins") {
		if (nn === 1) return toast("A1 — звук кусков V1. Звуки и музыку ставь на A2 и ниже");
		while (tracksA().length < nn) tracksA().push({ name: "A" + (tracksA().length + 1) });
		x.o.track = nn;
	}
}
// ---------------------------------------------------------------- V1: перезапись / магнит
function packV1() { sortClips(); let t = 0; for (const c of ED.clips) { c.start = +t.toFixed(3); t += clen(c); } }
function magnetReorder(moved) {
	const rest = ED.clips.filter(c => !moved.includes(c)).sort((a, b) => a.start - b.start);
	const at = Math.min(...moved.map(c => c.start)); let idx = rest.length, t = 0;
	for (let i = 0; i < rest.length; i++) { if (at < t + clen(rest[i]) / 2) { idx = i; break; } t += clen(rest[i]); }
	moved.sort((a, b) => a.start - b.start); rest.splice(idx, 0, ...moved); ED.clips = rest; packV1();
}
function trimHead(o, type, ns) { const d = ns - o.start; if (type === "clip") { if (o.kind === "freeze") o.hold = +(o.hold - d).toFixed(3); else if (o.reverse) o.out = +(o.out - d * o.speed).toFixed(3); else o.in = +(o.in + d * o.speed).toFixed(3); } else { o.dur = +(o.dur - d).toFixed(3); if (o.in != null || o.kind === "video" || o.kind === "clip" || o.kind === "sound" || o.kind === "music") o.in = +((o.in || 0) + d).toFixed(3); } o.start = +ns.toFixed(3); shiftKf(o, -d); }
function trimTail(o, type, ne) { const d = (o.start + iDur(type, o)) - ne; if (type === "clip") { if (o.kind === "freeze") o.hold = +(o.hold - d).toFixed(3); else if (o.reverse) o.in = +(o.in + d * o.speed).toFixed(3); else o.out = +(o.out - d * o.speed).toFixed(3); } else { o.dur = +(o.dur - d).toFixed(3); if (o.full) o.full = false; } }
function shiftKf(o, d) { if (!o.kf) return; for (const p in o.kf) { o.kf[p] = o.kf[p].map(k => [+(k[0] + d).toFixed(3), ...k.slice(1)]).filter(k => k[0] >= -0.001); if (!o.kf[p].length) delete o.kf[p]; } }
function v1Overwrite(top) {
	// новые/перемещённые куски «перезаписывают» то, что под ними (как в Премьере)
	sortClips(); const out = [];
	for (const c of ED.clips) {
		if (top.includes(c)) { out.push(c); continue; }
		let parts = [c];
		for (const t of top) {
			const a = t.start, b = t.start + clen(t), np = [];
			for (const p of parts) {
				const s = p.start, e = s + clen(p);
				if (e <= a + 1e-3 || s >= b - 1e-3) { np.push(p); continue; }
				if (s < a - 1e-3) { const l = JSON.parse(JSON.stringify(p)); l.id = uid(); trimTail(l, "clip", a); np.push(l); }
				if (e > b + 1e-3) { const r = JSON.parse(JSON.stringify(p)); r.id = uid(); trimHead(r, "clip", b); np.push(r); }
			}
			parts = np;
		}
		if (parts.length === 1 && parts[0] !== c) parts[0].id = c.id;
		out.push(...parts.filter(p => clen(p) > 0.02));
	}
	ED.clips = out; sortClips();
}
function sortClips() { ED.clips.sort((a, b) => a.start - b.start); }
// ---------------------------------------------------------------- обрезка краёв
function trimDrag(e, it, edge) {
	const o = it.o, type = it.type, snap0 = JSON.stringify(ED), x0 = e.clientX; let moved = false;
	const o0 = JSON.parse(JSON.stringify(o)); const s0 = o.start, e0 = o.start + iDur(type, o);
	const pts = snapPoints(new Set([type + ":" + it.id]));
	const s = type === "clip" ? SRC[o.src] : null;
	const words = s && s.words && type === "clip" ? s.words.flatMap(w => [o.start + (w.s - o.in) / o.speed, o.start + (w.e - o.in) / o.speed]) : [];
	const after = magnet && type === "clip" ? ED.clips.filter(c => c.start >= e0 - 1e-3 && c !== o) : [];
	const afterStart = new Map(after.map(c => [c, c.start]));
	// пределы: исходник и соседи на V1
	const prev = type === "clip" && !magnet ? ED.clips.filter(c => c !== o && c.start + clen(c) <= s0 + 1e-3).reduce((m, c) => Math.max(m, c.start + clen(c)), 0) : 0;
	const next = type === "clip" && !magnet ? ED.clips.filter(c => c !== o && c.start >= e0 - 1e-3).reduce((m, c) => Math.min(m, c.start), 1e9) : 1e9;
	const sp = o.speed || 1, srcDur = s && s.info ? s.info.dur : 1e9;
	drag(e, m => {
		const dx = (m.clientX - x0) / pxps; if (Math.abs(m.clientX - x0) > 2) moved = true; if (!moved) return;
		Object.assign(o, JSON.parse(JSON.stringify(o0)));
		if (edge === "l") {
			let ns = snapTo(s0 + dx, pts.concat(words));
			if (type === "clip") {
				if (o.kind === "freeze") ns = clamp(ns, prev, e0 - 0.1);
				else if (o.reverse) ns = clamp(ns, Math.max(prev, e0 - (srcDur - o0.in) / sp), e0 - 0.1);
				else ns = clamp(ns, Math.max(prev, s0 - o0.in / sp), e0 - 0.1);
				if (magnet) { const d = ns - s0; trimHead(o, type, ns); o.start = s0; for (const c of after) c.start = +(afterStart.get(c) - d).toFixed(3); }
				else trimHead(o, type, ns);
			} else {
				const maxBack = (o.kind === "video" || o.kind === "clip" || o.kind === "sound") ? (o0.in || 0) : 1e9;
				ns = clamp(ns, Math.max(0, s0 - maxBack), e0 - 0.05); trimHead(o, type, ns);
			}
		} else {
			let ne = snapTo(e0 + dx, pts.concat(words));
			if (type === "clip") {
				if (o.kind === "freeze") ne = clamp(ne, s0 + 0.1, next);
				else if (o.reverse) ne = clamp(ne, s0 + 0.1, Math.min(next, s0 + o0.out / sp));
				else ne = clamp(ne, s0 + 0.1, Math.min(next, s0 + (srcDur - o0.in) / sp));
				trimTail(o, type, ne);
				if (magnet) { const d = ne - e0; for (const c of after) c.start = +(afterStart.get(c) + d).toFixed(3); }
			} else trimTail(o, type, Math.max(s0 + 0.05, ne));
		}
		const L = iDur(type, o);
		TL.tip = { x: m.clientX - TL.cv.getBoundingClientRect().left, y: m.clientY - TL.cv.getBoundingClientRect().top, text: (edge === "l" ? "◀ " : "▶ ") + fmtTC(L, true) };
		if (type === "clip") seek(edge === "l" ? o.start + 0.001 : o.start + L - 0.02);
		TL.needStatic = true; dirty = true;
	}, () => { TL.snapLine = null; if (moved) { hist.push(snap0); fut = []; afterChange(); } });
}
function slipDrag(e, it) {
	const o = it.o; if (!(it.type === "clip" && o.kind !== "freeze") && !(it.type === "ins" && ["clip", "video", "sound", "music"].includes(o.kind))) return toast("Сдвиг содержимого — для кусков видео и звуков");
	const snap0 = JSON.stringify(ED), x0 = e.clientX, a0 = o.in || 0, b0 = o.out, sp = o.speed || 1;
	const srcDur = it.type === "clip" && SRC[o.src] ? SRC[o.src].info.dur : 1e9; let moved = false;
	drag(e, m => {
		const d = -(m.clientX - x0) / pxps * sp; moved = true;
		if (it.type === "clip") { const dd = clamp(d, -a0, srcDur - b0); o.in = +(a0 + dd).toFixed(3); o.out = +(b0 + dd).toFixed(3); seek(o.start + 0.001); }
		else o.in = +Math.max(0, a0 + d).toFixed(3);
		TL.tip = { x: m.clientX - TL.cv.getBoundingClientRect().left, y: 40, text: "содержимое: " + fmtTC(o.in, true) };
		TL.needStatic = true; dirty = true;
	}, () => { if (moved) { hist.push(snap0); fut = []; afterChange(); } });
}
// ---------------------------------------------------------------- разрезать
function splitItem(it, t) {
	const o = it.o, type = it.type; if (type === "sub" || rowLocked(it.row)) return;
	const s = o.start, e = s + iDur(type, o); if (t <= s + 0.03 || t >= e - 0.03) return toast("Курсор на краю элемента");
	pushHist();
	const r = JSON.parse(JSON.stringify(o)); r.id = uid();
	if (o.kind === "music" && o.full) { o.full = false; o.dur = +(dur() - o.start).toFixed(3); r.full = false; r.dur = o.dur; }
	trimTail(o, type, t); trimHead(r, type, t);
	if (type === "clip") { r.trans = o.trans; o.trans = null; ED.clips.push(r); sortClips(); }
	else if (type === "ins") ED.inserts.push(r); else if (type === "text") ED.texts.push(r); else if (type === "fx") ED.fxl.push(r); else if (type === "zoom") ED.zooms.push(r);
	selectOnly({ type, id: r.id }); afterChange();
}
function splitAt(t, all) {
	t = frameT(t); const its = TL.items.filter(it => !it.linked && it.type !== "sub" && it.s < t - 0.03 && it.e > t + 0.03 && !rowLocked(it.row));
	let target = all ? its : its.filter(it => isSelK(it.type, it.id));
	if (!target.length) target = its.filter(it => it.type === "clip");
	if (!target.length) return toast("Под курсором нечего резать");
	pushHist(); const nsel = [];
	for (const it of target) {
		const o = it.o, type = it.type, r = JSON.parse(JSON.stringify(o)); r.id = uid();
		if (o.kind === "music" && o.full) { o.full = false; o.dur = +(dur() - o.start).toFixed(3); r.full = false; r.dur = o.dur; }
		trimTail(o, type, t); trimHead(r, type, t);
		if (type === "clip") { r.trans = o.trans; o.trans = null; ED.clips.push(r); }
		else if (type === "ins") ED.inserts.push(r); else if (type === "text") ED.texts.push(r); else if (type === "fx") ED.fxl.push(r); else if (type === "zoom") ED.zooms.push(r);
		nsel.push(type + ":" + r.id);
	}
	sortClips(); msel = new Set(nsel); const f = nsel[0]; sel = f ? { type: f.split(":")[0], id: f.slice(f.indexOf(":") + 1) } : null; afterChange();
}
// ---------------------------------------------------------------- удалить / со сдвигом
function delSel(ripple) {
	const items = selected();
	if (!items.length) { if ([...msel].some(k => k.startsWith("trans:"))) { pushHist(); for (const id of selItems("trans")) { const c = ED.clips.find(x => x.id === id); if (c) c.trans = null; } selectOnly(null); return afterChange(); } return toast("Сначала выбери что-нибудь на таймлайне"); }
	if (items.every(x => rowLocked(rowOfObj(x.type, x.o)))) return toast("Дорожка закрыта 🔒");
	pushHist();
	const gone = items.filter(x => !rowLocked(rowOfObj(x.type, x.o)));
	const ids = new Set(gone.map(x => x.o));
	ED.clips = ED.clips.filter(c => !ids.has(c)); ED.inserts = ED.inserts.filter(c => !ids.has(c)); ED.texts = ED.texts.filter(c => !ids.has(c)); ED.fxl = ED.fxl.filter(c => !ids.has(c)); ED.zooms = (ED.zooms || []).filter(c => !ids.has(c));
	if (ripple || magnet) {
		// закрыть дырки: от конца к началу сдвигаем всё, что после удалённого
		const spans = gone.filter(x => x.type === "clip" || ripple).map(x => [x.o.start, x.o.start + iDur(x.type, x.o)]).sort((a, b) => b[0] - a[0]);
		const merged = []; for (const [a, b] of spans.sort((a, b) => a[0] - b[0])) { if (merged.length && a <= merged[merged.length - 1][1] + 1e-3) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], b); else merged.push([a, b]); }
		for (const [a, b] of merged.reverse()) rippleShift(b, -(b - a));
	}
	selectOnly(null); afterChange();
}
function rippleShift(from, d) {
	// сдвигает всё, что начинается не раньше from, на d секунд (на всех открытых дорожках)
	for (const c of ED.clips) if (c.start >= from - 1e-3 && !locked("V", 1)) c.start = +Math.max(0, c.start + d).toFixed(3);
	for (const x of ED.inserts) if (x.start >= from - 1e-3 && !rowLocked(rowOfObj("ins", x))) x.start = +Math.max(0, x.start + d).toFixed(3);
	for (const x of ED.texts) if (x.start >= from - 1e-3 && !rowLocked(rowOfObj("text", x))) x.start = +Math.max(0, x.start + d).toFixed(3);
	for (const x of ED.fxl) if (x.start >= from - 1e-3 && !rowLocked(rowOfObj("fx", x))) x.start = +Math.max(0, x.start + d).toFixed(3);
	for (const z of ED.zooms || []) if (z.start >= from - 1e-3) z.start = +Math.max(0, z.start + d).toFixed(3);
	for (const m of ED.marks || []) if (m.t >= from - 1e-3) m.t = +Math.max(0, m.t + d).toFixed(3);
	sortClips();
}
function rippleTrim(side) {
	const a = clipAt(P.t); if (!a) return toast("Под курсором нет куска на V1");
	const c = a.c, t = frameT(P.t), s = c.start, e = s + clen(c);
	if (t - s < 0.04 || e - t < 0.04) return;
	pushHist();
	if (side === "in") { const d = t - s; trimHead(c, "clip", t); c.start = s; rippleShift(e, -d); seek(s); }
	else { const d = e - t; trimTail(c, "clip", t); rippleShift(e, -d); }
	afterChange();
}
// ---------------------------------------------------------------- бросить из библиотеки
async function dropOnTL(d, r, t, h) {
	if (!ED) return;
	t = Math.max(0, frameT(t));
	if (d.kind === "src") {
		let s = SRC[d.name] || await api("/api/source?src=" + encodeURIComponent(d.name));
		if (!s.ready) { pendingAdd[d.name] = { t, row: r ? r.key : "V1" }; startJob(await api("/api/source/prepare", { src: d.name })); return toast("Готовлю исходник…"); }
		SRC[d.name] = s; return placeSource(d.name, t, r ? r.key : "V1");
	}
	if (d.kind === "ins") { return addInsert(d.data, t, r && (r.kind === "V" || r.kind === "A") ? r.n : null); }
	if (d.kind === "insr") { return dropInsertResult(d.item, t, r && (r.kind === "V" || r.kind === "A") ? r.n : null); }
	if (d.kind === "fx") {
		if (h && h.area === "item" && (h.it.type === "clip" || h.it.type === "fx")) { pushHist(); const o = h.it.o; (o.fx = o.fx || []).push({ id: d.id, k: (FXCAT[d.id] || {}).p?.k ?? 0.7 }); selectOnly({ type: h.it.type, id: h.it.id }); afterChange(); return toast("Эффект добавлен"); }
		return addFxLayer(d.id, t, r && r.kind === "V" && r.n > 1 ? r.n : null);
	}
	if (d.kind === "trans") { const j = joinsJS().map(([i, B]) => [i, B]).sort((a, b) => Math.abs(a[1] - t) - Math.abs(b[1] - t))[0]; if (!j) return toast("Нужно два куска встык на V1"); pushHist(); ED.clips[j[0]].trans = { type: d.type, dur: TRANS_X.includes(d.type) ? 0.5 : 0.3 }; afterChange(); return toast("Переход: " + d.type); }
	if (d.kind === "text") return addText(Object.assign({}, d.pre, { start: t }), r && r.kind === "V" && r.n > 1 ? r.n : null);
}
function placeSource(name, t, rowKey) {
	const s = SRC[name]; pushHist();
	const L = +s.info.dur.toFixed(3);
	if (rowKey && rowKey[0] === "V" && +rowKey.slice(1) > 1) {
		const [W, H] = fmtWH(); const x = { id: uid(), kind: "clip", src: name, in: 0, start: t, dur: L, track: +rowKey.slice(1), x: Math.round(W / 2), y: Math.round(H / 2), w: Math.round(W * .62), fi: 0, fo: 0 };
		ED.inserts.push(x); selectOnly({ type: "ins", id: x.id });
	} else {
		const c = { id: uid(), src: name, in: 0, out: L, speed: 1, start: t, layout: S.раскладка.по_умолчанию || "разделить" };
		ED.clips.push(c); if (magnet) magnetReorder([c]); else v1Overwrite([c]); selectOnly({ type: "clip", id: c.id });
	}
	afterChange(); toast("Добавлено на таймлайн");
}
// ---------------------------------------------------------------- контекстное меню
function tlMenu(e, h) {
	const X = e.clientX, Y = e.clientY, t = h.t ?? P.t;
	if (h.area === "item" && h.it.type !== "sub") {
		if (!isSelK(h.it.type, h.it.id)) { selectOnly({ type: h.it.type, id: h.it.id }); renderPanel(); TL.needStatic = true; }
		const o = h.it.o, isClip = h.it.type === "clip";
		return openCtx(X, Y, [
			{ label: "✂ Разрезать здесь", fn: () => splitItem(h.it, frameT(t)) },
			{ label: "Разрезать все дорожки здесь", fn: () => splitAt(t, true), key: keyOfAction("splitAll") },
			"-",
			{ label: "Копировать", fn: copySel, key: keyOfAction("copy") }, { label: "Вырезать", fn: () => { copySel(); delSel(false); }, key: keyOfAction("cut") },
			{ label: "Дублировать", fn: dupSel, key: keyOfAction("dup") },
			{ label: "Удалить", fn: () => delSel(false), key: keyOfAction("del") }, { label: "Удалить со сдвигом", fn: () => delSel(true), key: keyOfAction("rippleDel") },
			"-",
			{ label: o.off ? "✓ Включить" : "Выключить (не попадёт в видео)", fn: () => { pushHist(); o.off = !o.off; afterChange(); }, key: keyOfAction("enable") },
			...(isClip ? [{ label: "❄ Стоп-кадр здесь", fn: () => { seek(t); freezeHere(); } }, { label: "Скорость 2×", fn: () => setSpeed(2) }, { label: "Скорость 0.5×", fn: () => setSpeed(0.5) },
				{ label: o.reverse ? "Реверс: выключить" : "⟲ Реверс", fn: () => { pushHist(); o.reverse = !o.reverse; afterChange(); } },
				{ label: "Сделать «картинкой в картинке» (на V2)", fn: () => { pushHist(); changeTrack({ type: "clip", o }, "V1", 1); afterChange(); } }] : []),
			...(h.it.type === "ins" && o.kind === "music" ? [{ label: o.full ? "Не тянуть до конца" : "Тянуть до конца видео", fn: () => { pushHist(); o.full = !o.full; if (!o.full) o.dur = +(dur() - o.start).toFixed(3); afterChange(); } }] : []),
			{ label: "◇ Ключевой кадр здесь", fn: () => { seek(t); addKeyHere(); }, key: keyOfAction("key") },
		]);
	}
	if (h.area === "ruler" || h.area === "corner") return openCtx(X, Y, [
		{ label: "◆ Маркер здесь", fn: () => { seek(t); addMark(); } }, { label: "⟦ In здесь", fn: () => { seek(t); setIO(0); } }, { label: "⟧ Out здесь", fn: () => { seek(t); setIO(1); } },
		{ label: "Убрать In/Out", fn: () => setIO(-1), off: !ED.io },
		...(h.marker ? [{ label: "Удалить маркер", fn: () => { pushHist(); ED.marks = ED.marks.filter(m => m !== h.marker); afterChange(); } }] : []),
	]);
	if (h.area === "head" && (h.row.kind === "V" || h.row.kind === "A")) {
		const k = h.row.kind, n = h.row.n, list = k === "V" ? tracksV() : tracksA();
		return openCtx(X, Y, [
			{ label: "Переименовать", fn: () => { const t2 = trOf(k, n), nm = prompt("Название дорожки:", t2.name || h.row.key); if (nm != null) { pushHist(); t2.name = nm.trim() || h.row.key; afterChange(); } } },
			{ label: "＋ Дорожка " + k, fn: () => { pushHist(); list.push({ name: k + (list.length + 1) }); afterChange(); } },
			{ label: "Удалить пустую дорожку", off: n === 1 || TL.items.some(it => it.row === h.row.key), fn: () => { pushHist(); list.splice(n - 1, 1); shiftTracks(k, n); afterChange(); } },
			...(k === "A" ? [{ label: "Громкость дорожки…", fn: () => { const t2 = trOf(k, n), v = prompt("Громкость дорожки, % (100 = как есть):", Math.round((t2.vol ?? 1) * 100)); if (v != null && !isNaN(+v)) { pushHist(); t2.vol = clamp(+v / 100, 0, 3); afterChange(); } } }] : []),
		]);
	}
	if (h.area === "empty" || h.area === "join") return openCtx(X, Y, [
		{ label: "Вставить", fn: () => { seek(t); pasteSel(); }, off: !clip, key: keyOfAction("paste") },
		{ label: "T Текст здесь", fn: () => { seek(t); addText({}, h.row && h.row.kind === "V" && h.row.n > 1 ? h.row.n : null); } },
		{ label: "✨ Слой-эффект здесь", fn: () => addFxLayer("kino", t, h.row && h.row.kind === "V" && h.row.n > 1 ? h.row.n : null) },
		{ label: "◆ Маркер", fn: () => { seek(t); addMark(); } },
	]);
}
function shiftTracks(k, n) {
	const f = x => { if ((x.track || 2) > n) x.track -= 1; };
	if (k === "V") { ED.inserts.filter(VK).forEach(f); ED.texts.forEach(f); ED.fxl.forEach(f); } else ED.inserts.filter(x => !VK(x)).forEach(f);
}
function seekTL(t) { seek(t); TL.needStatic = true; }
// ---------------------------------------------------------------- клавиши таймлайна
Object.assign(KEYFN, {
	toolSelect: () => setTool("select"), toolRazor: () => setTool("razor"), toolTrack: () => setTool("track"), toolSlip: () => setTool("slip"), toolHand: () => setTool("hand"),
	snap: () => { snapOn = !snapOn; const b = $("#bSnap"); if (b) b.classList.toggle("on", snapOn); toast(snapOn ? "Привязка включена" : "Привязка выключена"); },
	magnet: toggleMagnet,
	split: () => splitAt(P.t, false), splitAll: () => splitAt(P.t, true),
	rippleIn: () => rippleTrim("in"), rippleOut: () => rippleTrim("out"),
	del: () => delSel(false), rippleDel: () => delSel(true),
	zoomIn: () => setZoom(pxps * 1.3), zoomOut: () => setZoom(pxps / 1.3), zoomFit,
});
