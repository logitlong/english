// 打开网页：令牌 → 下载内容 → 启动后台 → 换成工作台自己的页面
const { kv, testToken, blob, manifest, prune } = self.ENG, box = document.getElementById("boot");
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NEW = "https://github.com/settings/personal-access-tokens/new?name=english-study&description=" + encodeURIComponent("英语听说工作台（手机）") + "&expires_in=365&contents=write";
const show = (msg, pct) => { box.innerHTML = `<h1>英语听说工作台</h1><p id="msg" role="status">${esc(msg)}</p><div id="bar"><i style="width:${pct}%"></i></div>${pct < 100 ? "<p style='font-size:.85rem'>第一次打开要下载约 25 MB，以后会快很多。</p>" : ""}`; };

function form(why) {
  box.innerHTML = `<h1>英语听说工作台</h1><p>内容放在你自己的私有仓库里，每台设备填一次令牌就能用。</p>
    <ol><li>打开 <a href="${NEW}" target="_blank" rel="noopener noreferrer">GitHub 建令牌的页面</a>，用你的账号（logitlong）登录。</li>
    <li>Repository access 选 <b>Only select repositories</b>，只勾 <b>english-study</b>。</li>
    <li>Permissions 里的 <b>Contents</b> 是 <b>Read and write</b>（一般已经选好）。</li>
    <li>点 Generate token，复制，贴到下面。</li></ol>
    <form><input type="password" id="tok" aria-label="令牌" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" spellcheck="false" required><button>保存并打开</button></form>
    <p class="err" role="alert">${esc(why || "")}</p><p style="font-size:.85rem">令牌只存在这台设备里，只用来读写 english-study。</p>`;
  const f = box.querySelector("form"), e = box.querySelector(".err");
  f.onsubmit = async (ev) => {
    ev.preventDefault(); const t = f.tok.value.trim(), b = f.querySelector("button"); b.disabled = true; e.textContent = "检查中…";
    try { await testToken(t); await kv.set("token", t); navigator.storage?.persist?.(); start(); } catch (x) { e.textContent = x.message; b.disabled = false; }
  };
}

async function control() {   // 页面要先由 Service Worker 接管，录音和页面代码才取得到
  if (!("serviceWorker" in navigator)) throw new Error("这个浏览器用不了，请用 Safari 或 Chrome 的普通窗口打开（不要用无痕模式）");
  await navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((ok) => { navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }); setTimeout(ok, 4000); });
  if (!navigator.serviceWorker.controller) { if (sessionStorage.getItem("re")) throw new Error("网页没有准备好，关掉这个标签页再打开一次"); sessionStorage.setItem("re", "1"); location.reload(); await new Promise(() => {}); }
  sessionStorage.removeItem("re");
}

async function start() {
  try {
    show("准备网页", 5); await control();
    show("读取内容清单", 15);
    const m = await manifest(true);
    if (!m.bundles) return fail("令牌已经存好了。内容还在上传，过一会儿再打开这个网页就能用。");
    navigator.serviceWorker.controller.postMessage("manifest");
    show("下载题目", 20);
    const web = JSON.parse(await (await blob(m.bundles.web.sha)).text());
    if ((await kv.get("web")) !== m.bundles.web.sha) {
      const c = await caches.open("eng-web"), T = { js: "text/javascript", css: "text/css", html: "text/html", svg: "image/svg+xml" };
      for (const [p, s] of Object.entries(web)) await c.put(location.origin + p, new Response(s, { headers: { "Content-Type": `${T[p.split(".").pop()] || "text/plain"}; charset=utf-8` } }));
      await kv.set("web", m.bundles.web.sha);
    }
    await backend(); prune(m).catch(() => {});
    show("好了", 100); ahead(location.hash); mount(web["/web/index.html"]);
  } catch (e) { console.error(e); e.kind === "token" ? form(e.message) : fail(e.message); }
}
function fail(msg) { box.innerHTML = `<h1>没能打开</h1><p class="err">${esc(msg)}</p><button>再试一次</button>`; box.querySelector("button").onclick = () => location.reload(); }

// ---------- 后台 ----------
const wait = new Map(); let w, n = 0;
function backend() {
  return new Promise((ok, no) => {
    w = new Worker("./worker.mjs", { type: "module" });
    w.onerror = (e) => no(new Error("练习引擎没启动：" + (e.message || "这个浏览器版本太旧")));
    w.onmessage = ({ data: d }) => {
      if (d.t === "progress") show(d.msg, d.pct);
      else if (d.t === "ready") ok();
      else if (d.t === "fail") no(Object.assign(new Error(d.msg), { kind: d.kind }));
      else if (d.t === "sync") { ENG.sync = d; dispatchEvent(new CustomEvent("eng-sync", { detail: d })); }
      else if (d.t === "api") { if (d.status === 200) soon(d.body); wait.get(d.id)?.(new Response(d.body, { status: d.status, headers: { "Content-Type": "application/json" } })); wait.delete(d.id); }
    };
  });
}
const real = window.fetch.bind(window);
window.fetch = async (input, init = {}) => {
  const u = new URL(typeof input === "string" ? input : input.url || String(input), location.href);
  if (u.origin !== location.origin || !u.pathname.startsWith("/api/") || u.pathname === "/api/tts") return real(input, init);
  const no = (s, d) => new Response(JSON.stringify({ detail: d }), { status: s, headers: { "Content-Type": "application/json" } });
  if (u.pathname === "/api/stt" && init.body instanceof FormData) {
    const f = init.body, audio = f.get("audio");
    if (!(await ENG.ai.status()).stt) return no(503, "语音识别要先在「AI 设置」里填 API。现在可以点「打字」来答");
    try { const [r, rec] = await Promise.all([ENG.ai.stt(audio, { lang: f.get("lang"), prompt: f.get("prompt") }), keep(audio)]); return new Response(JSON.stringify({ ...r, rec }), { headers: { "Content-Type": "application/json" } }); }
    catch (e) { return no(503, e.message); }
  }
  if (init.body instanceof FormData) return no(503, "这个功能要在电脑上用");
  return new Promise((ok) => { if (/section/.test(u.pathname)) ahead(u.pathname + u.search); if (u.pathname === "/api/extensive/state") { const go = ok; ok = (r) => { r.clone().json().then((j) => j.last?.sec && ahead("listen/" + j.last.sec)).catch(() => {}); go(r); }; } const id = ++n; wait.set(id, ok); w.postMessage({ t: "api", id, method: init.method || "GET", url: u.pathname + u.search, body: init.body }); });
};
// 他的录音只留在这台设备，给「我说的」重放用，不进仓库；最多留最近 100 段
async function keep(blob) {
  const rec = `phone/${Date.now()}.${blob.type.includes("mp4") ? "mp4" : "webm"}`;
  try { const c = await caches.open("eng-rec"); await c.put(`${location.origin}/rec/${rec}`, new Response(blob, { headers: { "Content-Type": blob.type.split(";")[0] || "audio/mp4" } })); for (const r of (await c.keys()).slice(0, -100)) await c.delete(r); } catch { return ""; }
  return rec;
}
ENG.aiChanged = () => new Promise((ok) => { const id = ++n; wait.set(id, ok); w.postMessage({ t: "ai", id }); });
// 打开哪一段，就先把那一段的录音取下来：手机上点播放时录音已经在，不会因为等太久被浏览器拦住
async function ahead(text) {
  const m = /(\d+-\d)(?:\/s?(\d))?/.exec(decodeURIComponent(text)); if (!m || !/intensive|exam\/(mock|practice)|retell|listen/.test(text)) return;
  const man = await manifest().catch(() => null); if (!man) return;
  for (const n of m[2] ? [m[2]] : [1, 2, 3, 4]) { const x = man.media[`/audio/${m[1]}/audio/s${n}.m4a`]; if (x) await blob(x[0], "audio/mp4").catch(() => {}); }
}
addEventListener("hashchange", () => ahead(location.hash));
ENG.ahead = (sec) => ahead("listen/" + sec);      // 泛听放着这一段，就把下一段先取好，锁屏时才接得上
// 要练、要连着听的单词小段都很小，拿到名单就按顺序先取好，换到下一个词时不用等
let queue = [], pumps = 0;
function soon(body) {
  if (!/"(word|audio|examples|zh_src)":/.test(body) || /"added":(true|false),"audio"/.test(body)) return;      // 只是看词表的不取，点了再取
  const xs = body.match(/\/(words|phrases)\/[^"\\]+\.(m4a|mp3)/g) || []; if (!xs.length) return;
  queue = [...new Set([...xs, ...queue])].slice(0, 600);
  while (pumps < 4) { pumps++; pump(); }
}
async function pump() {
  try {
    const man = await manifest();
    for (let p; (p = queue.shift());) { const x = man.media[p]; if (x) await blob(x[0], p.endsWith("mp3") ? "audio/mpeg" : "audio/mp4"); }
  } catch { queue = []; } finally { pumps--; }
}
ENG.syncNow = () => w?.postMessage({ t: "sync" });
document.addEventListener("visibilitychange", () => ENG.syncNow()); addEventListener("online", () => ENG.syncNow());

function mount(html) {
  const d = new DOMParser().parseFromString(html, "text/html"), { theme } = localStorage.getItem("eng.theme") ? { theme: localStorage.getItem("eng.theme") } : {};
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  if (localStorage.getItem("eng.rail") === '"off"') document.documentElement.dataset.rail = "off";
  const css = [...d.querySelectorAll('link[rel="stylesheet"]')].map((l) => new Promise((ok) => { const x = document.createElement("link"); x.rel = "stylesheet"; x.href = l.getAttribute("href"); x.onload = x.onerror = ok; document.head.append(x); }));
  const js = [...d.querySelectorAll("script[src]")].map((s) => s.getAttribute("src")); d.querySelectorAll("script").forEach((s) => s.remove());
  Promise.all(css).then(async () => { document.getElementById("bootcss").remove(); document.body.innerHTML = d.body.innerHTML; for (const s of js) await import(s); }).catch((e) => { document.body.innerHTML = ""; document.body.append(box); fail(e.message); });
}
(await kv.get("token")) ? start() : form();
