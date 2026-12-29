// 网页、Service Worker、后台三边共用：令牌、读私有仓库、缓存。令牌只存在这台设备里，只发给 api.github.com
(function (g) {
  const REPO = "logitlong/english-study", API = `https://api.github.com/repos/${REPO}`, CACHE = "eng-content-v1";
  let dbp = null;
  const db = () => (dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open("eng-online", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => { r.result.onclose = () => (dbp = null); ok(r.result); };
    r.onerror = () => { dbp = null; no(r.error); };
  }));
  const tx = async (mode, f) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("kv", mode), q = f(t.objectStore("kv")); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
  const kv = { get: (k) => tx("readonly", (s) => s.get(k)), set: (k, v) => tx("readwrite", (s) => s.put(v, k)), del: (k) => tx("readwrite", (s) => s.delete(k)) };
  const err = (m, kind) => Object.assign(new Error(m), { kind });
  async function gh(path, opts = {}, token) {
    token ||= await kv.get("token");
    if (!token) throw err("还没有填令牌", "token");
    let r;
    try {
      r = await fetch(API + path, { ...opts, cache: "no-store", headers: { Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", Accept: opts.accept || "application/vnd.github+json", ...(opts.body ? { "Content-Type": "application/json" } : {}) } });
    } catch { throw err("连不上网络", "net"); }
    if (r.status === 401) throw err("令牌无效或已过期，请重新填写", "token");
    if ((r.status === 403 || r.status === 429) && (r.headers.get("x-ratelimit-remaining") === "0" || r.headers.get("retry-after"))) throw err("GitHub 请求太频繁，过一会儿再试", "net");
    return r;
  }
  async function testToken(token) {
    if (!/^[A-Za-z0-9_]+$/.test(token)) throw err("令牌里有不该有的字符，请重新复制", "token");
    const r = await gh("", {}, token);
    if (r.status === 404 || r.status === 403) throw err("这个令牌看不到 english-study 仓库。检查建令牌时有没有选中它", "token");
    if (!r.ok) throw err(`GitHub 返回 ${r.status}`, "net");
    if (!(await r.json()).private) throw err("仓库不是私有的，先不要用", "token");
    const c = await gh("/contents/manifest.json?ref=main", { accept: "application/vnd.github.raw+json" }, token);
    if (c.status === 403 || c.status === 404) throw err("令牌缺少 Contents 权限。请把 Contents 设成 Read and write", "token");
  }
  const key = (sha) => `https://eng.cache/${sha}`, busy = new Map();
  // 按内容指纹（git blob sha）取文件：内容换了指纹就变，不会放到旧录音
  function blob(sha, type) {
    if (busy.has(sha)) return busy.get(sha);
    const p = (async () => {
      const c = await caches.open(CACHE), hit = await c.match(key(sha));
      if (hit) return hit.blob();
      const r = await gh(`/git/blobs/${sha}`, { accept: "application/vnd.github.raw+json" });
      if (!r.ok) throw err(`读取失败（${r.status}）`, "net");
      const b = new Blob([await r.arrayBuffer()], { type: type || "application/octet-stream" });
      try { await c.put(key(sha), new Response(b, { headers: { "Content-Type": b.type } })); } catch {}
      return b;
    })().finally(() => busy.delete(sha));
    busy.set(sha, p); return p;
  }
  const has = async (sha) => !!(await (await caches.open(CACHE)).match(key(sha)));
  const cached = async () => new Set((await (await caches.open(CACHE)).keys()).map((r) => r.url.split("/").pop()));
  // 清单：有网取最新的，没网用上次的
  async function manifest(fresh) {
    const old = await kv.get("manifest");
    if (old && !fresh) return old;
    try {
      const r = await gh("/contents/manifest.json?ref=main", { accept: "application/vnd.github.raw+json" });
      if (r.status === 404 || r.status === 403) throw err("内容还没有传好，或者令牌没有权限", "token");
      if (!r.ok) throw err(`读取失败（${r.status}）`, "net");
      const m = await r.json(); await kv.set("manifest", m); return m;
    } catch (e) { if (old && e.kind === "net") return old; throw e; }
  }
  // 清掉已经不用的旧文件
  async function prune(m) {
    const keep = new Set([...Object.values(m.bundles).map((x) => x.sha), ...Object.values(m.media).map((x) => x[0])]), c = await caches.open(CACHE);
    for (const r of await c.keys()) if (!keep.has(r.url.split("/").pop())) await c.delete(r);
  }
  g.ENG = { REPO, CACHE, kv, gh, testToken, blob, has, cached, manifest, prune, err };
})(self);
