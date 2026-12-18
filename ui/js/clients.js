// ================================================================== заказчики: Twitch-ссылка → доступ к YouTube / TikTok / Instagram
const PL_ICON = { youtube: "▶", tiktok: "♪", instagram: "◎" };
let CONN = null, CONN_T = null, CLI_TAB = "list";
const ago = t => { if (!t) return ""; const s = Math.round(Date.now() / 1000 - t); return s < 60 ? "только что" : s < 3600 ? Math.round(s / 60) + " мин назад" : s < 86400 ? Math.round(s / 3600) + " ч назад" : Math.round(s / 86400) + " дн назад"; };
async function openClients(focus) {
	const md = $("#modal"); md.classList.add("on"); mode = mode === "edit" ? "edit" : mode;
	await loadClients();
	drawClients(focus);
}
function closeClients() { stopConnPoll(); CONN = null; $("#modal").classList.remove("on"); $("#modalBody").innerHTML = ""; if (panel === "export") renderPanel(); }
function drawClients(focus) {
	const C = CLIENTS, cl = C.clients || [], K = C.keys || {};
	const ready = p => (K[p] || {}).ready;
	$("#modalBody").innerHTML = `<div class="wiz cli" style="max-width:900px">
		<div class="row"><div class="logo mc" style="padding:0;font-size:18px;flex:1">👥 ЗАКАЗЧИКИ</div>
			<button class="btn ${CLI_TAB === "list" ? "on" : ""}" data-ct="list">Заказчики</button><button class="btn ${CLI_TAB === "keys" ? "on" : ""}" data-ct="keys">🔑 Ключи ${["youtube", "tiktok", "instagram"].filter(ready).length}/3</button><button class="btn ${CLI_TAB === "hist" ? "on" : ""}" data-ct="hist">История</button><button class="btn main" id="cClose">Готово</button></div>
		${CLI_TAB === "keys" ? keysHTML(K) : CLI_TAB === "hist" ? `<div id="hist" class="hint">Загружаю…</div>` : `
		<div class="hint">Вставь ссылку на Twitch: свою или заказчика. Чтобы клипы загружались на его аккаунт, он один раз даёт доступ с телефона (без пароля). Нет доступа — клип просто сохранится на компьютер в его папку.</div>
		<div class="row" style="margin-top:8px"><input type="text" id="cUrl" placeholder="https://twitch.tv/ник"><label class="sw" style="margin:0 6px;gap:6px;white-space:nowrap"><span>это я</span><input type="checkbox" id="cMe" ${cl.length ? "" : "checked"}></label><button class="btn main" id="cAdd">＋ Добавить</button></div>
		${!["youtube", "tiktok", "instagram"].some(ready) ? `<div class="warn">Сначала один раз вставь ключи площадок во вкладке <b>🔑 Ключи</b> — там пошаговая инструкция.</div>` : ""}
		<div class="clist">${cl.map(c => cliCard(c, focus, ready)).join("") || `<div class="hint">Пока никого нет.</div>`}</div>`}
	</div>`;
	$$("#modalBody [data-ct]").forEach(b => b.onclick = () => { CLI_TAB = b.dataset.ct; drawClients(focus); });
	$("#cClose").onclick = closeClients;
	$$("#modalBody input").forEach(i => i.onkeydown = e => { e.stopPropagation(); if (e.key === "Enter" && i.id === "cUrl") $("#cAdd").click(); });
	if (CLI_TAB === "keys") return bindKeys();
	if (CLI_TAB === "hist") return loadHist();
	$("#cAdd").onclick = async () => { const r = await api("/api/client/add", { url: $("#cUrl").value, me: $("#cMe").checked }); if (r.error) return toast(r.error); await loadClients(); drawClients(r.client.id); toast("Добавлен: " + r.client.name); };
	$$("#modalBody [data-me]").forEach(b => b.onclick = async () => { const c = cl.find(x => x.id === b.dataset.me); await api("/api/client/add", { url: c.twitch, me: true }); await loadClients(); drawClients(c.id); });
	$$("#modalBody [data-del]").forEach(b => b.onclick = async () => { const c = cl.find(x => x.id === b.dataset.del); if (!confirm(`Удалить «${c.name}» и все его доступы из Cutfox?`)) return; await api("/api/client/delete", { id: c.id }); await loadClients(); drawClients(); });
	$$("#modalBody [data-chk]").forEach(b => b.onclick = async () => { b.disabled = true; b.textContent = "проверяю…"; await api("/api/client/check", { id: b.dataset.chk }); await loadClients(); drawClients(b.dataset.chk); });
	$$("#modalBody [data-dis]").forEach(b => b.onclick = async () => { const [id, p] = b.dataset.dis.split(":"); if (!confirm("Отключить доступ? Заказчику придётся дать его заново.")) return; await api("/api/client/disconnect", { id, platform: p }); await loadClients(); drawClients(id); });
	$$("#modalBody [data-con]").forEach(b => b.onclick = () => { const [id, p, m] = b.dataset.con.split(":"); startConnect(id, p, m); });
	$$("#modalBody [data-fold]").forEach(b => b.onclick = () => api("/api/open", { folder: "client", id: b.dataset.fold }));
	if (CONN) bindConn();
}
function cliCard(c, focus, ready) {
	const pl = c.platforms || {};
	const row = p => {
		const x = pl[p] || {}, st = x.status, conn = CONN && CONN.client === c.id && CONN.platform === p;
		const status = st === "ok" ? `<b class="ok">✓ доступ есть</b> ${esc(x.account || "")}${x.err ? ` <small class="bad">${esc(x.err)}</small>` : ""}` : st === "нет" ? `<b class="bad">✗ нет доступа</b> <small>${esc(x.err || "")}</small>` : st ? `<b class="bad">⚠ ${esc(st)}</b> <small>${esc(x.err || "")}</small>` : `<span class="dim">не подключено</span>`;
		const btns = !ready(p) ? `<small class="dim">нужны ключи</small>` : st === "ok" ? `<button class="btn xs" data-dis="${c.id}:${p}">Отключить</button>`
			: p === "tiktok" ? `<button class="btn xs main" data-con="${c.id}:tiktok:qr">QR-код</button><button class="btn xs" data-con="${c.id}:tiktok:link">Ссылкой</button>`
			: `<button class="btn xs main" data-con="${c.id}:${p}:">${st ? "Подключить заново" : "Подключить"}</button>`;
		return `<div class="prow"><span class="pic">${PL_ICON[p]}</span><span class="pn">${esc(CLIENTS.platforms[p])}</span><span class="ps">${status}${x.checked ? ` <small class="dim">· ${ago(x.checked)}</small>` : ""}</span><span class="pb">${btns}</span></div>${conn ? connHTML() : ""}`;
	};
	return `<div class="ccard ${focus === c.id ? "focus" : ""}"><div class="row">${c.avatar ? `<img class="ava" src="${esc(c.avatar)}" referrerpolicy="no-referrer">` : `<div class="ava">${esc((c.name || "?")[0])}</div>`}
		<div style="flex:1"><b>${esc(c.name)}</b> ${c.me ? `<span class="tagme">⭐ это я</span>` : `<button class="btn xs" data-me="${c.id}">это я</button>`}<div class="dim"><a href="#" onclick="window.open('https://twitch.tv/${esc(c.twitch)}','_blank');return false">twitch.tv/${esc(c.twitch)}</a></div></div>
		<button class="btn sm" data-chk="${c.id}" title="Проверить, есть ли доступ">⟳ Проверить</button><button class="btn sm" data-fold="${c.id}" title="Папка с клипами">📂</button><button class="btn sm" data-del="${c.id}" title="Удалить">🗑</button></div>
		<div class="prows">${["youtube", "tiktok", "instagram"].map(row).join("")}</div></div>`;
}
// ---------------------------------------------------------------- подключение
async function startConnect(id, p, m) {
	stopConnPoll(); CONN = { client: id, platform: p, mode: m, wait: true };
	drawClients(id);
	const r = await api("/api/client/connect", { id, platform: p, mode: m || "qr" });
	if (r.error) { CONN = null; drawClients(id); return toast(r.error); }
	Object.assign(CONN, r, { wait: false, status: "wait", msg: "" }); drawClients(id);
	CONN_T = setInterval(async () => {
		if (!CONN || !CONN.state) return stopConnPoll();
		const s = await api("/api/client/pending?state=" + encodeURIComponent(CONN.state));
		CONN.status = s.status; CONN.msg = s.msg;
		const el = $("#connSt"); if (el) { el.textContent = s.msg || ""; el.className = s.status === "ok" ? "ok" : s.status === "error" ? "bad" : ""; }
		if (s.status !== "wait") { stopConnPoll(); toast(s.msg || ""); if (s.status === "ok") { CONN = null; await loadClients(); drawClients(id); } }
	}, 2000);
}
function stopConnPoll() { if (CONN_T) clearInterval(CONN_T); CONN_T = null; }
function connHTML() {
	const c = CONN; if (c.wait) return `<div class="conn">Готовлю…</div>`;
	const paste = c.platform === "instagram" || (c.platform === "tiktok" && c.mode === "link");
	return `<div class="conn">
		${c.code ? `<div class="bigcode">${esc(c.code)}</div><div class="hint" style="text-align:center;margin:0 0 8px">на <b>${esc(c.url)}</b></div>` : ""}
		${c.qr ? `<div style="text-align:center"><img class="qr" src="${fileUrl(c.qr)}"><div class="hint">Сохрани QR или сделай скриншот и отправь заказчику. Сканировать в TikTok: поиск → значок сканера.</div></div>` : ""}
		<div class="f"><label>Сообщение заказчику</label><textarea id="connInv" rows="4" readonly>${esc(c.invite || "")}</textarea></div>
		<div class="row"><button class="btn sm main" id="connCopy">📋 Скопировать сообщение</button>${c.url && !c.code ? `<button class="btn sm" id="connOpen" title="Если это твой аккаунт — открой здесь">Открыть здесь</button>` : ""}${c.qr ? `<button class="btn sm" id="connQr">🖼 Открыть QR</button>` : ""}<button class="btn sm" id="connX">Отмена</button></div>
		${paste ? `<div class="f" style="margin-top:8px"><label>Заказчик прислал ссылку или код — вставь сюда</label><div class="row"><input type="text" id="connCode" placeholder="https://…?code=… или код"><button class="btn sm main" id="connGo">Готово</button></div></div>` : ""}
		<div id="connSt" class="${c.status === "ok" ? "ok" : c.status === "error" ? "bad" : ""}">${esc(c.msg || "Жду, пока заказчик подтвердит…")}</div></div>`;
}
function bindConn() {
	if (!CONN || CONN.wait) return;
	const cp = $("#connCopy"); if (cp) cp.onclick = async () => { const t = $("#connInv").value; try { await navigator.clipboard.writeText(t); } catch (e) { $("#connInv").select(); document.execCommand("copy"); } toast("Скопировано — отправь заказчику"); };
	const op = $("#connOpen"); if (op) op.onclick = () => window.open(CONN.url, "_blank");
	const qr = $("#connQr"); if (qr) qr.onclick = () => window.open(fileUrl(CONN.qr), "_blank");
	const cx = $("#connX"); if (cx) cx.onclick = () => { stopConnPoll(); const id = CONN.client; CONN = null; drawClients(id); };
	const go = $("#connGo"); if (go) go.onclick = async () => { const r = await api("/api/client/code", { text: $("#connCode").value }); if (r.error) return toast(r.error); toast("Доступ получен!"); stopConnPoll(); const id = CONN.client; CONN = null; await loadClients(); drawClients(id); };
}
// ---------------------------------------------------------------- ключи площадок
const GUIDE = "https://github.com/oxxcchannel-spec/cutfox/blob/main/docs/%D0%9F%D0%9E%D0%94%D0%9A%D0%9B%D0%AE%D0%A7%D0%95%D0%9D%D0%98%D0%95.md";
function keysHTML(K) {
	const blk = (p, name, idL, secL, steps) => `<div class="card"><div class="row"><b style="flex:1">${name} ${(K[p] || {}).ready ? `<span class="ok">✓ готово</span>` : ""}</b></div>
		<ol class="steps">${steps.map(s => `<li>${s}</li>`).join("")}</ol>
		<div class="grid2"><span>${idL}</span><input type="text" data-kid="${p}" value="${esc((K[p] || {}).id || "")}"><span>${secL}</span><input type="password" data-ksec="${p}" placeholder="${(K[p] || {}).secret ? "сохранён (вставь, чтобы заменить)" : ""}"></div>
		<button class="btn sm main" data-ksave="${p}" style="margin-top:6px">Сохранить</button></div>`;
	return `<div class="hint">Ключи — это «паспорт» твоего приложения Cutfox на площадке. Регистрация бесплатная, делается один раз. Хранятся зашифрованными только на этом компьютере.
		<a href="#" id="kGuide">Подробная инструкция с картинками →</a></div>
		${blk("youtube", "▶ YouTube Shorts", "Client ID", "Client secret", ["console.cloud.google.com → новый проект → включи <b>YouTube Data API v3</b>", "Google Auth Platform: Audience <b>External</b> → <b>Publish app</b> (In production)", "Clients → Create client → тип <b>TVs and Limited Input devices</b>", "Пока YouTube не проверил приложение — видео загружаются скрытыми (заявка на проверку бесплатная)"])}
		${blk("tiktok", "♪ TikTok", "Client key", "Client secret", ["developers.tiktok.com → Manage apps → Connect an app", "Продукты: <b>Login Kit</b> (Desktop redirect: <code>http://127.0.0.1:*/callback/</code>) и <b>Content Posting API</b> (Upload)", "Scopes: user.info.basic, video.upload, video.publish → Submit for review", "До проверки: заказчиков добавляй в Sandbox → Target users. Клипы приходят им в «Входящие» TikTok"])}
		${blk("instagram", "◎ Instagram Reels", "Instagram App ID", "Instagram App Secret", ["developers.facebook.com → Create app → Instagram API", "API setup with Instagram login → redirect: <code>" + esc(K.auth_page || "") + "</code>", "Разрешения: instagram_business_basic, instagram_business_content_publish", "До проверки Meta: заказчика добавь в Roles → Instagram Testers. Аккаунт — профессиональный"])}
		<div class="hint">Страница авторизации (для Instagram и ссылок): включи GitHub Pages для репозитория — Settings → Pages → main /docs.</div>`;
}
function bindKeys() {
	$("#kGuide").onclick = e => { e.preventDefault(); window.open(GUIDE, "_blank"); };
	$$("#modalBody [data-ksave]").forEach(b => b.onclick = async () => {
		const p = b.dataset.ksave, id = $(`[data-kid="${p}"]`).value.trim(), sec = $(`[data-ksec="${p}"]`).value.trim();
		const r = await api("/api/client/keys", { platform: p, values: { id, secret: sec || null } });
		CLIENTS.keys = r.keys; toast(r.keys[p].ready ? "Ключи сохранены ✓" : "Сохранено (не хватает ID или секрета)"); drawClients();
	});
}
async function loadHist() {
	const r = await api("/api/client/history"), byId = Object.fromEntries((CLIENTS.clients || []).map(c => [c.id, c]));
	const h = r.history || [];
	$("#hist").innerHTML = h.length ? h.map(x => `<div class="upr"><b>${new Date(x.t * 1000).toLocaleString()}</b> · ${esc((byId[x.client] || {}).name || "?")} · ${esc(x.video)}<br>${(x.res || []).map(r => `${r.ok ? "✓" : "✗"} ${esc(CLIENTS.platforms[r.platform] || r.platform)}${r.url ? ` <a href="#" data-u="${esc(r.url)}">открыть</a>` : ""} ${esc(r.error || "")}`).join(" · ")}${x.saved ? " · 💾 на ПК" : ""}</div>`).join("") : "Загрузок пока не было.";
	$$("#hist [data-u]").forEach(a => a.onclick = e => { e.preventDefault(); window.open(a.dataset.u, "_blank"); });
}
