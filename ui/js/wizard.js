// ------------------------------------------------------------------ мастер первого запуска и обновления
async function checkFirst() {
	const f = await api("/api/first");
	if (f.first) openWizard(f);
}
async function openWizard(f) {
	f = f || await api("/api/first");
	const W = { step: 0, lang: S.общее.язык || "ru", channel: S.общее.канал || "", type: "аватар", model: f.models && f.models.some(m => /turbo/.test(m)) ? "large-v3-turbo" : "small", font: f.mcfont ? "Minecraft Pixel" : "Montserrat ExtraBold", migrate: !!f.old, mc: false, tags: "#shorts #twitch #стрим #рекомендации" };
	const md = $("#modal"); md.classList.add("on");
	const steps = [
		() => `<h2 class="mc">Привет! Это Cutfox 🦊</h2><p class="hint">Программа превращает стримы и длинные видео в вертикальные шортсы для TikTok, YouTube Shorts и Reels. Настроим всё за минуту.</p>
			<div class="f"><label>Язык / Language</label><div class="kinds"><div class="kind ${W.lang === "ru" ? "on" : ""}" data-l="ru">Русский</div><div class="kind ${W.lang === "en" ? "on" : ""}" data-l="en">English</div></div></div>`,
		() => `<h2 class="mc">Твой канал</h2><div class="f"><label>Ник или ссылка на канал (Twitch / YouTube)</label><input type="text" id="wCh" value="${esc(W.channel)}" placeholder="например, finioxx"></div>
			<p class="hint">Ник появится на видео (можно выключить), а для Twitch — пригодится для поиска лучших моментов по чату.</p>`,
		() => `<h2 class="mc">Что у тебя на стриме?</h2><div class="pgrid wide">${[["аватар", "🧸", "Аватар / VTuber"], ["вебка", "📷", "Вебка"], ["без камеры", "🎮", "Только игра"], ["подкаст", "🎙", "Говорящая голова"]].map(([k, i, n]) => `<div class="pbtn ${W.type === k ? "on" : ""}" data-t="${k}"><b>${i}</b>${n}</div>`).join("")}</div>
			<p class="hint">От этого зависит раскладка по умолчанию. Где именно камера и игра на кадре — покажешь в «Раскладке», когда откроешь первый клип.</p>`,
		() => `<h2 class="mc">Субтитры</h2><div class="f"><label>Распознавание речи</label><div class="kinds">
			<div class="kind ${W.model === "small" ? "on" : ""}" data-m="small">Быстро (~480 МБ)</div><div class="kind ${W.model === "large-v3-turbo" ? "on" : ""}" data-m="large-v3-turbo">Точнее (~1.6 ГБ)</div></div>
			<p class="hint">Модель скачается один раз при первых субтитрах.</p></div>
			<div class="f"><label>Шрифт субтитров</label><div class="fgrid" id="wFonts">${fontGridHTML(W.font)}</div></div>
			${f.minecraft && !f.mcfont ? `<label class="sw"><span>⛏ Сделать шрифт из твоего Minecraft (он установлен на этом компьютере)</span><input type="checkbox" id="wMc" ${W.mc ? "checked" : ""}></label>` : ""}`,
		() => `<h2 class="mc">Хештеги</h2><div class="f"><label>Добавляются к подписи каждого ролика</label><textarea id="wTags" rows="3">${esc(W.tags)}</textarea></div>
			${f.old ? `<label class="sw"><span>📦 Перенести всё из старой «Aurora Clips» (${esc(f.old)}): клипы, монтажи, вставки, модель речи</span><input type="checkbox" id="wMig" ${W.migrate ? "checked" : ""}></label>` : ""}
			<p class="hint">Видео и проекты будут лежать в: <b>${esc(f.work)}</b> (можно поменять в настройках).</p>`,
	];
	const draw = () => {
		$("#modalBody").innerHTML = `<div class="wiz"><div class="wdots">${steps.map((_, i) => `<i class="${i === W.step ? "on" : ""}"></i>`).join("")}</div>${steps[W.step]()}
			<div class="row" style="margin-top:18px"><button class="btn" id="wBack" ${W.step ? "" : "style='visibility:hidden'"}>← Назад</button><div class="sp" style="flex:1"></div><button class="btn main" id="wNext">${W.step === steps.length - 1 ? "Готово ✓" : "Дальше →"}</button></div></div>`;
		$$("#modalBody [data-l]").forEach(e => e.onclick = () => { W.lang = e.dataset.l; draw(); });
		$$("#modalBody [data-t]").forEach(e => e.onclick = () => { W.type = e.dataset.t; draw(); });
		$$("#modalBody [data-m]").forEach(e => e.onclick = () => { W.model = e.dataset.m; draw(); });
		bindFontGrid($("#wFonts"), fam => { W.font = fam; });
		const keep = () => { if ($("#wCh")) W.channel = $("#wCh").value.trim(); if ($("#wTags")) W.tags = $("#wTags").value; if ($("#wMc")) W.mc = $("#wMc").checked; if ($("#wMig")) W.migrate = $("#wMig").checked; };
		$("#modalBody").querySelectorAll("input,textarea").forEach(i => i.onkeydown = e => e.stopPropagation());
		$("#wBack").onclick = () => { keep(); W.step--; draw(); };
		$("#wNext").onclick = async () => {
			keep();
			if (W.step < steps.length - 1) { W.step++; return draw(); }
			const nick = W.channel.replace(/^https?:\/\/(www\.)?(twitch\.tv|youtube\.com)\/(@)?/i, "").replace(/\/.*$/, "");
			const lay = { "аватар": "разделить", "вебка": "разделить", "без камеры": "игра", "подкаст": "аватар" }[W.type];
			const settings = { общее: { язык: W.lang, канал: nick }, распознавание: { модель: W.model, язык: W.lang === "en" ? "en" : "ru" },
				субтитры: { шрифт: W.mc ? "Minecraft Pixel" : W.font }, оформление: { ник: nick, водяной_знак: !!nick }, раскладка: { по_умолчанию: lay } };
			await api("/api/first/done", { settings, hashtags: W.tags });
			if (W.migrate) startJob(await api("/api/migrate", {}));
			if (W.mc) startJob(await api("/api/mcfont", {}));
			md.classList.remove("on"); $("#modalBody").innerHTML = "";
			if (W.lang !== (S.общее.язык || "ru")) return location.reload();
			const st = await api("/api/state"); S = st.settings; buildSettings(st); await refresh(true); renderMain();
			toast("Готово! Добавь первый клип слева в «Медиа»");
		};
	};
	draw();
}
async function checkUpdate() {
	if (!S.общее.проверять_обновления) return;
	const u = await api("/api/update");
	if (!u.newer) return;
	const b = document.createElement("button"); b.className = "btn sm main"; b.id = "updBtn";
	const mb = u.size ? Math.max(1, Math.round(u.size / 1048576)) : null;
	b.textContent = `⬆ Обновить до ${u.latest}` + (mb ? ` (${mb} МБ)` : ""); b.title = u.notes || "";
	b.onclick = async () => {
		if (!confirm(u.mode === "patch" ? `Обновить Cutfox до ${u.latest}? Скачается ${mb || "?"} МБ, программа перезапустится за пару секунд.` : `Установить Cutfox ${u.latest}? Нужна полная установка (поменялся движок), программа перезапустится.`)) return;
		startJob(await api("/api/update/install", { url: u.url, mode: u.mode, version: u.latest })); toast("Скачиваю обновление…");
	};
	$("#hdr").insertBefore(b, $("#jobsBtn"));
}
