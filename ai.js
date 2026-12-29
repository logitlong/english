// AI 设置和调用：网页和后台共用。密钥只存在这台设备里，只发给他选的那一家
(function (g) {
  const { kv, err } = g.ENG;
  // 地址、模型名按各家官方文档填（2026-12 核对），都能从手机网页直接调用。fmt 是要 JSON 的办法，stt 是语音识别走哪种接口
  const PRESETS = [
    { id: "gemini", name: "Gemini（推荐）", base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-helium", more: ["gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-4-neon"], fmt: "schema", think: (e) => ({ reasoning_effort: e }), stt: "gemini", sttModel: "gemini-transcribe-1", key: "https://aistudio.google.com/apikey", note: "一个密钥，点评和语音识别都能用，有免费额度。用免费额度时，发出去的内容，包括你说话的录音，会被 Google 用来改进产品。" },
    { id: "openai", name: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-6-luna", more: ["gpt-6.1-terra", "gpt-6.2-sol"], fmt: "schema", think: (e) => ({ reasoning_effort: e }), stt: "form", sttModel: "gpt-transcribe", sttMore: ["whisper-1"], key: "https://platform.openai.com/api-keys", note: "点评和语音识别都能用。要先在 API 后台充值。" },
    { id: "grok", name: "Grok（xAI）", base: "https://api.grok.com/v1", model: "grok-4.7", more: ["grok-4.3"], fmt: "schema", think: (e) => ({ reasoning_effort: e }), stt: "xai", sttModel: "grok-voice-transcribe-2.0", key: "https://console.x.ai/team/default/api-keys", note: "点评和语音识别都能用。要先在 API 后台充值，和 X、SuperGrok 的会员不是一回事。" },
    { id: "openrouter", name: "OpenRouter", base: "https://openrouter.ai/api/v1", model: "google/gemini-helium", more: ["anthropic/claude-sonnet-5.6", "openai/gpt-6-luna", "deepseek/deepseek-v4.1-flash"], fmt: "schema", think: (e) => ({ reasoning: { effort: e } }), stt: "json", sttModel: "openai/whisper-1", sttMore: ["openai/gpt-transcribe"], key: "https://openrouter.ai/settings/keys", note: "一个密钥能换用很多家的模型，点评和语音识别都能用。要先充值。" },
    { id: "qwen", name: "通义千问（阿里云百炼）", base: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen3.8-flash", more: ["qwen4-max", "qwen3.7-plus"], fmt: "object", think: (e) => ({ enable_thinking: e !== "low" }), stt: "dashscope", sttModel: "qwen-audio-3.1-asr-flash", key: "https://bailian.console.aliyun.com/", note: "点评和语音识别都能用。百炼现在给每个业务空间一个单独的地址，如果测试不通过，把下面的地址换成你控制台里写的那个。" },
    { id: "anthropic", name: "Claude", kind: "anthropic", base: "https://api.anthropic.com/v1", model: "claude-sonnet-5-6", more: ["claude-haiku-5-5", "claude-opus-5-6"], key: "https://platform.claude.com/settings/keys", note: "只能点评，不能识别语音。要先在 API 后台充值。" },
    { id: "deepseek", name: "DeepSeek", base: "https://api.deepseek.com", model: "deepseek-flash", more: ["deepseek-v4-pro"], fmt: "object", think: (e) => ({ thinking: { type: e === "low" ? "disabled" : "enabled" } }), key: "https://platform.deepseek.com/api_keys", note: "只能点评，不能识别语音。要先充值。" },
    { id: "kimi", name: "Kimi", base: "https://api.moonshot.cn/v1", model: "kimi-k3.1-pro", more: ["kimi-k3"], fmt: "schema", think: () => ({ reasoning_effort: "low" }), key: "https://platform.kimi.com/console/api-keys", note: "只能点评，不能识别语音。要先充值。" },
    { id: "custom", name: "自定义", base: "", model: "", fmt: "schema", think: () => ({}), stt: "form", sttModel: "", note: "填和 OpenAI 格式一样的接口。有的公司不让网页直接调用，测试不通过就是用不了，比如智谱。" },
  ];
  const find = (id) => PRESETS.find((p) => p.id === id);
  const load = async () => { // 列表里已经去掉的那一家：换回默认，它的密钥也不留
    const c = { use: "gemini", sttUse: "", p: {}, ...(await kv.get("ai")) }, gone = Object.keys(c.p).filter((id) => !find(id));
    if (!find(c.use)) c.use = "gemini"; if (c.sttUse && !find(c.sttUse)) c.sttUse = "";
    if (gone.length) { gone.forEach((id) => delete c.p[id]); await kv.set("ai", c); }
    return c;
  };
  // 选定的一家：默认值 + 他改过的
  const pick = (c, id) => { const d = find(id), u = c.p[id] || {}; return d && { ...d, key: u.key || "", keyUrl: d.key, base: (u.base || d.base).trim().replace(/\/+$/, ""), model: u.model || d.model, sttModel: u.stt || d.sttModel || "" }; };
  const chatOf = (c) => { const p = pick(c, c.use); return p?.key && p.base && p.model ? p : null; };
  const sttOf = (c) => { for (const id of [c.use, c.sttUse]) { const p = id && pick(c, id); if (p?.key && p.base && p.stt && p.sttModel) return p; } return null; };
  const status = async () => { const c = await load(); return { chat: !!chatOf(c), stt: !!sttOf(c) }; };

  function fail(status, body, name) {
    let m = ""; try { let j = JSON.parse(body); if (Array.isArray(j)) j = j[0]; m = j.error?.message || j.message || (typeof j.error === "string" ? j.error : "") || ""; } catch { m = body; }
    m = String(m).replace(/\b(sk|gsk|AIza|xai)[-\w*]{6,}/g, "（密钥）").slice(0, 160);
    const badKey = status === 401 || (status === 400 && /api[ _-]?key/i.test(m));
    if (badKey) return err(`${name}：密钥不对，或者已经停用。到「AI 设置」重新粘贴`, "login");
    if (status === 402 || /insufficient|quota.*billing|balance|arrear/i.test(m)) return err(`${name}：余额或额度用完了。${m}`, "limit");
    if (status === 429) return err(`${name}：用得太快，或者今天的额度用完了，过一分钟再试`, "limit");
    if (status === 403) return err(`${name}：这个密钥没有权限，或者你所在的地区用不了。${m}`, "login");
    if (status === 404) return err(`${name}：地址或模型名不对。${m}`, "bad");
    if (status >= 500) return err(`${name} 那边出错了（${status}），过一会儿再试`, "net");
    return err(`${name} 没有接受（${status}）：${m}`, "bad");
  }
  async function send(p, url, body, { timeout = 60, headers = {} } = {}) {
    if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) throw err("地址要以 https:// 开头", "bad");
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout * 1000), form = body instanceof FormData;
    const head = Object.fromEntries(Object.entries({ Authorization: `Bearer ${p.key}`, ...(form ? {} : { "Content-Type": "application/json" }), ...headers }).filter(([, v]) => v !== undefined));
    try {
      const r = await fetch(url, { method: "POST", signal: ctl.signal, credentials: "omit", referrerPolicy: "no-referrer", headers: head, body: form ? body : JSON.stringify(body) });
      const s = await r.text();
      if (!r.ok) throw Object.assign(fail(r.status, s, short(p)), { status: r.status });
      try { return JSON.parse(s); } catch { throw err(`${short(p)} 回的内容看不懂，检查地址`, "bad"); }
    } catch (e) {
      if (e.name === "AbortError") throw err(`${short(p)} 等了 ${timeout} 秒还没回，再试一次`, "net");
      if (e instanceof TypeError) throw err(`连不上 ${short(p)}：没有网络，或者这一家不让网页直接调用`, "net");
      throw e;
    } finally { clearTimeout(t); }
  }
  const short = (p) => p.name.replace(/（.*/, "");
  const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x.text || "").join("") : "");

  // 问一句。schema 给了就要 JSON（格式写进提示里，支持的再用接口自己的约束）；返回文字
  async function chat({ prompt, system = "", schema = null, effort = "low", timeout = 60 }, cfg) {
    const p = chatOf(cfg || (await load())); if (!p) throw err("还没有填 API", "login");
    if (schema) system += `${system ? "\n\n" : ""}只输出一个 JSON 对象，不要写别的话，也不要用代码块。要符合这个 JSON Schema：\n${JSON.stringify(schema)}`;
    const eff = effort === "low" ? "low" : "medium", t = Math.max(timeout, 60);
    if (p.kind === "anthropic") {
      const headers = { "x-api-key": p.key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true", Authorization: undefined };
      const go = (extra) => send(p, `${p.base}/messages`, { model: p.model, max_tokens: 12000, ...(system ? { system } : {}), messages: [{ role: "user", content: prompt }], ...extra }, { timeout: t, headers });
      const j = await go({ output_config: { effort: eff, ...(schema ? { format: { type: "json_schema", schema } } : {}) } }).catch((e) => { if (e.status === 400 && e.kind === "bad") return go({}); throw e; });
      if (j.stop_reason === "refusal") throw err("Claude 没有回答这一条，换个说法再试", "bad");
      return textOf((j.content || []).filter((x) => x.type === "text"));
    }
    const go = (extra) => send(p, `${p.base}/chat/completions`, { model: p.model, messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }], ...extra }, { timeout: t });
    const fmt = !schema ? {} : p.fmt === "schema" ? { response_format: { type: "json_schema", json_schema: { name: "answer", strict: false, schema } } } : { response_format: { type: "json_object" } };
    const j = await go({ ...p.think(eff), ...fmt }).catch((e) => { if ((e.status === 400 || e.status === 422) && e.kind === "bad") return go({}); throw e; }); // 换了模型、不认这些参数：只发最基本的再试一次
    const s = textOf(j.choices?.[0]?.message?.content);
    if (!s.trim()) throw err(`${short(p)} 没有回答，再试一次`, "bad");
    return s;
  }

  // ---------- 语音识别（只在网页里用，后台没有解码器） ----------
  const RATE = 16000;
  async function pcm(blob) { // 各种录音统一成 16 kHz 单声道
    const C = g.OfflineAudioContext || g.webkitOfflineAudioContext, a = await new C(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
    const c = new C(1, Math.max(1, Math.ceil(a.duration * RATE)), RATE), s = c.createBufferSource(); s.buffer = a; s.connect(c.destination); s.start();
    return (await c.startRendering()).getChannelData(0);
  }
  function wav(x) {
    const b = new DataView(new ArrayBuffer(44 + x.length * 2)), w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); b.setUint32(4, 36 + x.length * 2, true); w(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, RATE, true); b.setUint32(28, RATE * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, "data"); b.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
    return new Blob([b], { type: "audio/wav" });
  }
  function sound(x) { // 有声音的起止和中间超过 0.8 秒的停顿，20 毫秒一格
    const n = RATE / 50, e = []; for (let i = 0; i + n <= x.length; i += n) { let s = 0; for (let k = i; k < i + n; k++) s += x[k] * x[k]; e.push(Math.sqrt(s / n)); }
    const sort = [...e].sort((a, b) => a - b), floor = sort[Math.floor(sort.length * .1)] || 0, top = sort[Math.floor(sort.length * .95)] || 0, th = Math.max(.004, Math.min(floor * 3, top * .3), top * .08);
    let first = -1, last = -1, pauses = 0, loud = 0;
    e.forEach((v, i) => { if (v < th) return; loud++; if (first < 0) first = i; else if ((i - last - 1) / 50 > .8) pauses++; last = i; });
    return { voiced: loud / 50, speech: first < 0 ? 0 : (last - first + 1) / 50, pauses };
  }
  const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  const sec = (v) => (typeof v === "number" ? v : typeof v === "object" && v ? +(v.seconds || 0) + (v.nanos || 0) / 1e9 : parseFloat(v) || 0);
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  function timed(text, ws) { // 有的接口逐词结果不带标点，从全文里补回来
    const tk = text.split(/\s+/).filter(Boolean); let k = 0;
    return ws.map((w) => { for (let i = k; i < Math.min(k + 4, tk.length); i++) if (norm(tk[i]) === norm(w.w)) { k = i + 1; return { ...w, w: tk[i] }; } return w; }).filter((w) => w.w.trim());
  }
  async function hear(p, file, { lang, prompt }) {
    const en = lang !== "zh";
    if (p.stt === "gemini") {
      const j = await send(p, `${p.base.replace(/\/openai$/, "")}/interactions`, { model: p.sttModel, input: [{ type: "audio", data: await b64(file), mime_type: "audio/wav" }], generation_config: { transcription_config: { language_codes: [en ? "en-US" : "cmn-Hans-CN"], mode: { type: "verbatim", timestamp_granularities: ["word"] } } } }, { headers: { "x-goog-api-key": p.key, Authorization: undefined } });
      const parts = (j.steps || []).flatMap((s) => s.content || []), text = j.output_text ?? parts.map((c) => c.text || "").join("");
      return { text, words: parts.flatMap((c) => c.annotations || []).filter((a) => a.type === "word_info" && a.end_offset != null).map((a) => ({ w: a.text || "", s: sec(a.start_offset), e: sec(a.end_offset) })) };
    }
    if (p.stt === "dashscope") {
      const j = await send(p, `${p.base.replace(/\/compatible-mode\/v1$/, "/api/v1")}/services/aigc/multimodal-generation/generation`, { model: p.sttModel, input: { messages: [{ role: "user", content: [{ type: "input_audio", input_audio: { data: `data:audio/wav;base64,${await b64(file)}` } }] }] }, parameters: { format: "wav", sample_rate: "16000" } });
      return { text: j.output?.text ?? textOf(j.output?.choices?.[0]?.message?.content), words: [] };
    }
    if (p.stt === "xai") { // 文件要放在最后一项；嗯、呃也留着，照原话记
      const f = new FormData(); f.append("model", p.sttModel); f.append("language", en ? "en" : "zh"); f.append("filler_words", "true"); f.append("file", file, "say.wav");
      const j = await send(p, `${p.base}/stt`, f);
      return { text: j.text || "", words: (j.words || []).map((w) => ({ w: w.text || "", s: +w.start || 0, e: +w.end || 0 })) };
    }
    const stamp = /whisper/.test(p.sttModel); let j;
    if (p.stt === "json") j = await send(p, `${p.base}/audio/transcriptions`, { model: p.sttModel, input_audio: { data: await b64(file), format: "wav" }, language: en ? "en" : "zh", ...(stamp ? { response_format: "verbose_json", timestamp_granularities: ["word"] } : {}) });
    else {
      const go = (full) => { const f = new FormData(); f.append("file", file, "say.wav"); f.append("model", p.sttModel);
        if (full) { f.append(/^gpt-transcribe/.test(p.sttModel) ? "languages[]" : "language", en ? "en" : "zh"); if (prompt) f.append("prompt", prompt.slice(0, 400)); if (stamp) { f.append("response_format", "verbose_json"); f.append("timestamp_granularities[]", "word"); } }
        return send(p, `${p.base}/audio/transcriptions`, f); };
      j = await go(true).catch((e) => { if ((e.status === 400 || e.status === 422) && e.kind === "bad") return go(false); throw e; });
    }
    return { text: j.text || "", words: (j.words || []).map((w) => ({ w: w.word || "", s: +w.start || 0, e: +w.end || 0 })) };
  }
  // 和电脑上的识别结果同一个样子：{ text, words, dur, speech, wpm, pauses, unclear, lang }
  async function stt(blob, { lang = "en", prompt = "" } = {}, cfg) {
    const p = sttOf(cfg || (await load())); if (!p) throw err("还没有能识别语音的 API", "login");
    let x; try { x = await pcm(blob); } catch { throw err("这段录音打不开，再说一次", "bad"); }
    const dur = x.length / RATE, s = sound(x), empty = { text: "", words: [], dur: +dur.toFixed(2), speech: 0, wpm: 0, pauses: 0, unclear: [], lang };
    if (dur < .6 || s.voiced < .2) return empty; // 没出声就不送去识别，免得编出话来
    const r = await hear(p, wav(x), { lang, prompt }), text = (r.text || "").trim(); if (!text) return empty;
    const words = timed(text, r.words).map((w) => ({ w: w.w, s: +w.s.toFixed(2), e: +w.e.toFixed(2), p: 1 }));
    const speech = Math.max(.3, words.length ? words.at(-1).e - words[0].s : s.speech), n = text.split(/\s+/).length;
    return { ...empty, text, words, speech: +speech.toFixed(2), wpm: Math.round((n / speech) * 60), pauses: words.length ? words.slice(1).filter((w, i) => w.s - words[i].e > .8).length : s.pauses };
  }
  g.ENG.ai = { PRESETS, find, load, save: (c) => kv.set("ai", c), pick, status, chat, stt, chatOf, sttOf };
})(self);
