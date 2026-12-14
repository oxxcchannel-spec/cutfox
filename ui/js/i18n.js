// ------------------------------------------------------------------ язык интерфейса
// Интерфейс написан по-русски; для английского текст переводится на лету по словарю (i18n/en.json).
// Текст с числами («Выделено: 6 кусков») ищется по шаблону, где числа заменены на {0}, {1}…
let I18N = null, I18N_PAT = [];
const LANG = () => (S && S.общее && S.общее.язык) || "ru";
function trText(s) {
	if (!I18N || !s || !/[А-Яа-яЁё]/.test(s)) return s;
	const lead = s.match(/^\s*/)[0], tail = s.match(/\s*$/)[0], core = s.trim();
	if (I18N[core] != null) return lead + I18N[core] + tail;
	const nums = []; const key = core.replace(/-?\d+(?:[.,:]\d+)*/g, m => { nums.push(m); return "{" + (nums.length - 1) + "}"; });
	if (nums.length && I18N[key] != null) return lead + I18N[key].replace(/\{(\d+)\}/g, (_, i) => nums[+i] ?? "") + tail;
	// длинные строки: переводим известные куски внутри
	let out = core;
	for (const [ru, en] of I18N_PAT) if (out.includes(ru)) out = out.split(ru).join(en);
	return lead + out + tail;
}
function trNode(root) {
	if (!I18N) return;
	const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
	let n = root;
	while (n) {
		if (n.nodeType === 3) { const p = n.parentNode; if (p && !/SCRIPT|STYLE|TEXTAREA/.test(p.nodeName) && !p.isContentEditable && !(p.closest && p.closest("[data-notr]"))) { const t = trText(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; } }
		else if (n.nodeType === 1) { for (const a of ["title", "placeholder"]) if (n.hasAttribute && n.hasAttribute(a)) { const v = n.getAttribute(a), t = trText(v); if (t !== v) n.setAttribute(a, t); } }
		n = walk.nextNode();
	}
}
async function i18nInit() {
	if (LANG() !== "en") return;
	try { I18N = await fetch("i18n/en.json").then(r => r.json()); } catch (e) { return; }
	I18N_PAT = Object.entries(I18N).filter(([k]) => k.length > 3 && !k.includes("{")).sort((a, b) => b[0].length - a[0].length);
	document.documentElement.lang = "en";
	trNode(document.body);
	new MutationObserver(ms => { for (const m of ms) { if (m.type === "characterData") { const t = trText(m.target.nodeValue); if (t !== m.target.nodeValue) m.target.nodeValue = t; } else m.addedNodes.forEach(x => trNode(x)); } })
		.observe(document.body, { childList: true, subtree: true, characterData: true });
	const _confirm = window.confirm, _prompt = window.prompt;
	window.confirm = m => _confirm(trText(m)); window.prompt = (m, d) => _prompt(trText(m), d);
}
