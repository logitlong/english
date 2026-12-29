// 工作台页面里的 /web、/audio、/phrases、/api/tts 都从私有仓库（或这台设备的缓存）取。
importScripts("./lib.js");
const SHELL = "eng-shell-5385175314", FILES = ["./", "./boot.js", "./lib.js", "./ai.js", "./worker.mjs", "./pyodide/pyodide.mjs", "./pyodide/pyodide.asm.mjs", "./pyodide/pyodide.asm.wasm", "./pyodide/python_stdlib.zip", "./pyodide/pyodide-lock.json", "./pyodide/numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl"];
const TYPE = { js: "text/javascript", css: "text/css", html: "text/html", m4a: "audio/mp4", mp3: "audio/mpeg", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", json: "application/json" };
const typeOf = (p) => (TYPE[p.split(".").pop()] || "application/octet-stream");
self.addEventListener("install", (e) => e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("eng-shell-") && k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
let man = null;
self.addEventListener("message", (e) => { if (e.data === "manifest") man = null; });
async function media(path) { man ||= await ENG.manifest(); return man.media[path]; }
function ranged(blob, req, type) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || ""), n = blob.size, h = { "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
  if (!m || (!m[1] && !m[2])) return new Response(blob, { headers: { ...h, "Content-Length": String(n) } });
  const a = m[1] ? +m[1] : Math.max(0, n - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1;
  if (a >= n || a > b) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${n}` } });
  return new Response(blob.slice(a, b + 1, type), { status: 206, headers: { ...h, "Content-Range": `bytes ${a}-${b}/${n}`, "Content-Length": String(b - a + 1) } });
}
async function serve(req, path, type) {
  try {
    const x = await media(path);
    if (!x) return new Response("没有这个文件", { status: 404 });
    return ranged(await ENG.blob(x[0], type), req, type);
  } catch (e) { return new Response(e.message, { status: 503 }); }
}
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url), root = new URL("./", self.location).pathname;
  if (u.origin !== self.location.origin || e.request.method !== "GET") return;
  const p = decodeURIComponent(u.pathname);
  if (p.startsWith("/web/")) return e.respondWith((async () => {     // 页面代码已经解压在这台设备上
    const x = await (await caches.open("eng-web")).match(u.origin + p);
    return x || new Response("", { status: 404 });
  })());
  if (/^\/(audio|phrases|words)\//.test(p)) return e.respondWith(serve(e.request, p, typeOf(p)));
  if (p === "/api/tts") {
    const q = u.searchParams, r = +(q.get("rate") || 1);     // 单词发音是提前做好的（原速）；别的没有，页面会改用手机自带的朗读
    return e.respondWith(r === 1 ? serve(e.request, `tts:${q.get("voice") || "en"}:${q.get("text")}`, "audio/mpeg") : new Response("", { status: 404 }));
  }
  if (p.startsWith("/rec/")) return e.respondWith((async () => {     // 他自己的录音，只在这台设备里
    const x = await (await caches.open("eng-rec")).match(u.origin + p);
    return x ? ranged(await x.blob(), e.request, x.headers.get("Content-Type")) : new Response("", { status: 404 });
  })());
  if (p.startsWith(root)) e.respondWith((async () => {
    const c = await caches.open(SHELL);
    return (await c.match(e.request.mode === "navigate" ? new URL("./", self.location) : e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
