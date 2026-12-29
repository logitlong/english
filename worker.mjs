// 后台：在浏览器里跑工作台自己的 Python 代码，练习记录存这台设备，再同步到私有仓库的 progress 分支。
import "./lib.js";
import "./ai.js";
import { loadPyodide } from "./pyodide/pyodide.mjs";
const { kv, gh, blob, manifest, err } = self.ENG;
let py, call, dump, put, aiNew;
const aiOn = async () => { self.eng_ai_on = (await self.ENG.ai.status()).chat; };
// 后台的 Python 问 AI：密钥留在这边，Python 只拿到回答
self.eng_ai = async (q) => { try { return JSON.stringify({ text: await self.ENG.ai.chat(JSON.parse(q)) }); } catch (e) { return JSON.stringify({ error: e.message || String(e), kind: e.kind || "" }); } };
const say = (msg, pct) => postMessage({ t: "progress", msg, pct });

async function boot() {
  const m = await manifest(); await aiOn();
  say("启动练习引擎", 35);
  const [p, app, data] = await Promise.all([loadPyodide({ indexURL: new URL("./pyodide/", self.location).href, packages: ["numpy"] }), blob(m.bundles.app.sha), blob(m.bundles.data.sha)]);
  py = p; say("整理题目", 75);
  py.unpackArchive(await app.arrayBuffer(), "zip", { extractDir: "/eng/app" });
  py.unpackArchive(await data.arrayBuffer(), "zip", { extractDir: "/eng/data" });
  py.runPython("import sys; sys.path[:0] = ['/eng/app/online/lib', '/eng/app', '/eng/app/online']");
  const main = py.pyimport("online_main");
  call = main.call; dump = main.dirty; put = main.put; aiNew = main.ai_changed;
  await pull().catch(() => {});                                  // 先把别的设备上的记录拿下来；没网就用这台的
  for (const [k, v] of Object.entries((await kv.get("progress")) || {})) put(k, JSON.stringify(v));
}

// ---------- 练习记录 ----------
let sha = null, state = { at: 0, error: "", pending: false }, chain = Promise.resolve();
const lock = (f) => (chain = chain.then(f, f));
const enc = (s) => { const b = new TextEncoder().encode(s); let o = ""; for (let i = 0; i < b.length; i += 0x8000) o += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(o); };
const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((x) => [x, v[x]])) : v));
const same = (a, b) => canon(a) === canon(b), obj = (x) => x && typeof x === "object" && !Array.isArray(x);
// 三方合并：上次同步后只有一边改过的听那一边；两边都改了，字典逐项合，列表取并集，别的用这台的
export function merge(base, mine, theirs) {
  if (same(mine, theirs) || same(theirs, base)) return mine;
  if (same(mine, base)) return theirs;
  if (obj(mine) && obj(theirs)) {
    const out = {};
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) { const v = merge(obj(base) ? base[k] : undefined, mine[k], theirs[k]); if (v !== undefined) out[k] = v; }
    return out;
  }
  if (Array.isArray(mine) && Array.isArray(theirs)) { const seen = new Set(mine.map(canon)); return [...theirs.filter((x) => !seen.has(canon(x)) && !(Array.isArray(base) && base.some((b) => same(b, x)))), ...mine]; }
  return mine === undefined ? theirs : mine;
}
const report = () => postMessage({ t: "sync", ...state });
async function remote() {
  const r = await gh("/contents/progress.json?ref=progress");
  if (r.status === 404) { sha = null; return {}; }
  if (!r.ok) throw err(`读取练习记录失败（${r.status}）`, "net");
  const j = await r.json(); sha = j.sha;
  const b = await gh(`/git/blobs/${sha}`, { accept: "application/vnd.github.raw+json" });
  if (!b.ok) throw err(`读取练习记录失败（${b.status}）`, "net");
  return (await b.json()).files || {};
}
async function pull() {
  return lock(async () => {
    try {
      const mine = (await kv.get("progress")) || {}, base = (await kv.get("base")) || {}, theirs = await remote(), now = merge(base, mine, theirs);
      await kv.set("progress", now); await kv.set("base", theirs);
      if (put) for (const [k, v] of Object.entries(now)) if (!same(v, mine[k])) put(k, JSON.stringify(v));
      state = { at: Date.now(), error: "", pending: !same(now, theirs) };
    } catch (e) { state = { ...state, error: e.message, pending: true }; throw e; } finally { report(); }
  });
}
async function sync() {
  for (let i = 0; i < 4; i++) {
    await pull(); if (!state.pending) return;
    const again = await lock(async () => {
      const now = await kv.get("progress");
      const r = await gh("/contents/progress.json", { method: "PUT", body: JSON.stringify({ message: `练习记录 ${new Date().toLocaleString("zh-CN")}`, branch: "progress", content: enc(JSON.stringify({ v: 1, files: now })), ...(sha ? { sha } : {}) }) });
      if (r.status === 409 || r.status === 422) return true;
      if (!r.ok) { state = { ...state, error: r.status === 403 || r.status === 404 ? "令牌只能读，练习记录没传上去。请把 Contents 设成 Read and write" : `练习记录没传上去（${r.status}）`, pending: true }; report(); return false; }
      await kv.set("base", now); state = { at: Date.now(), error: "", pending: false }; report(); return false;
    });
    if (!again) return;
  }
}
let timer = 0;
const later = () => { state.pending = true; report(); clearTimeout(timer); timer = setTimeout(() => sync().catch(() => {}), 15000); };
async function save() {
  const d = JSON.parse(dump()); if (!Object.keys(d).length) return;
  await lock(async () => { await kv.set("progress", { ...((await kv.get("progress")) || {}), ...d }); });
  later();
}

const ready = boot().then(() => postMessage({ t: "ready" }), (e) => { console.error(e); postMessage({ t: "fail", msg: e.kind ? e.message : "练习引擎没启动：" + String(e.message || e).slice(-300), kind: e.kind || "" }); throw e; });
ready.catch(() => {});
self.onmessage = async ({ data: q }) => {
  if (q.t === "sync") return void ready.then(() => sync()).catch(() => {});
  if (q.t === "ai") { await ready.catch(() => {}); await aiOn(); aiNew?.(); return void postMessage({ t: "api", id: q.id, status: 200, body: "{}" }); }
  if (q.t !== "api") return;
  await (async () => {     // 不排队：等 AI 的时候，别的请求照样有回应
    try {
      await ready;
      const [status, body] = (await call(q.method, q.url, q.body || "")).toJs();
      if (q.method !== "GET" || /today|next|overview|progress/.test(q.url)) await save();
      postMessage({ t: "api", id: q.id, status, body });
    } catch (e) { console.error(e); postMessage({ t: "api", id: q.id, status: 500, body: JSON.stringify({ detail: "出错了：" + String(e.message || e).trim().split("\n").pop() }) }); }
  })();
};
