// Daily briefing. The layouts are in templates/ (one per screen size). This file fetches the data, works out what to
// show, and fills the template. No personal data belongs in this file: names, projects and rules come from the database.
(() => {
"use strict";
const CFG = window.JARVIS_CONFIG, $app = document.getElementById("app");

/* ---------- a small template engine: {{ path }}, <sc-if value>, <sc-for list as>, onClick ---------- */
const TPL = {}; let nid = 0;
async function loadTpl(k) {
  if (TPL[k]) return TPL[k];
  const r = await fetch(`templates/${k}.html?v=${window.BRIEF_V}`); if (!r.ok) throw new Error("template " + r.status);
  const t = document.createElement("template"); t.innerHTML = (await r.text()).trim();
  const compile = (n) => {
    if (n.nodeType === 3) return n.data ? { t: ++nid, text: parts(n.data) } : null;
    if (n.nodeType !== 1) return null;
    const tag = n.localName, kids = [...n.childNodes].map(compile).filter(Boolean), v = (a) => n.getAttribute(a).replace(/[{}\s]/g, "");
    if (tag === "sc-if") return { t: ++nid, when: v("value"), kids };
    if (tag === "sc-for") return { t: ++nid, list: v("list"), as: n.getAttribute("as"), kids };
    return { t: ++nid, el: n, kids, attrs: [...n.attributes].filter((a) => a.name !== "onclick").map((a) => [a.name, parts(a.value)]), click: n.hasAttribute("onclick") ? v("onclick") : null };
  };
  return TPL[k] = [...t.content.childNodes].map(compile).filter(Boolean);
}
const parts = (s) => s.split(/\{\{\s*([\w.]+)\s*\}\}/);
const get = (p, sc) => { let o = sc; for (const k of p.split(".")) { if (o == null) return undefined; o = o[k]; } return o; };
const fill = (ps, sc) => { if (ps.length === 1) return ps[0]; let s = ""; ps.forEach((x, i) => { const v = i % 2 ? get(x, sc) : x; s += v == null ? "" : v; }); return s; };
function flat(nodes, sc, key, out) {
  for (const n of nodes) {
    if (n.when !== undefined) { if (get(n.when, sc)) flat(n.kids, sc, key, out); }
    else if (n.list !== undefined) (get(n.list, sc) || []).forEach((item, i) => { const s = Object.create(sc); s[n.as] = item; flat(n.kids, s, key + "." + i, out); });
    else out.push({ n, sc, k: n.t + key });
  }
  return out;
}
function patch(parent, items) {
  const old = new Map(); for (const c of [...parent.childNodes]) { if (c.__k && !old.has(c.__k)) old.set(c.__k, c); else c.remove(); }
  let at = parent.firstChild;
  for (const it of items) {
    let c = old.get(it.k); old.delete(it.k);
    if (!c) { c = it.n.text ? document.createTextNode("") : it.n.el.cloneNode(false); c.__k = it.k; if (!it.n.text) { c.removeAttribute("onclick"); c.__a = {}; } }
    if (it.n.text) { const s = fill(it.n.text, it.sc); if (c.data !== s) c.data = s; }
    else {
      for (const [a, ps] of it.n.attrs) { const v = fill(ps, it.sc); if (c.__a[a] !== v) { c.__a[a] = v; c.setAttribute(a, v); } }
      if (it.n.click) c.onclick = get(it.n.click, it.sc) || null;
      patch(c, flat(it.n.kids, it.sc, "", []));
    }
    if (c === at) at = at.nextSibling; else parent.insertBefore(c, at);
  }
  old.forEach((c) => c.remove());
}

/* ---------- constants ---------- */
const HATS = {
  sps: { name: "Storytellers", full: "Smartphone Storytellers", d: "", i: "M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM11 18h2", c: "var(--l-sps) center/100% no-repeat, #e81d25", hx: "#d3202a", k: "#e81d25" },
  seacoast: { name: "Seacoast", full: "Seacoast", d: "", i: "", wi: "var(--l-sea) center/contain no-repeat", c: "var(--l-sea) center/70% no-repeat, #fff", hx: "#1b8f91", k: "#2aa7a6" },
  teaching: { name: "Teaching", full: "Teaching", d: "M2 9l10-5 10 5-10 5zM6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5", c: "#d08a12", hx: "#a86a06" },
  freelance: { name: "Freelance", full: "Freelance", d: "", i: "M4 8h16v11H4zM9 8V5h6v3M4 13h16", c: "var(--l-ace) center/86% no-repeat, #fff", hx: "#51617a", k: "#64748b" },
  writing: { name: "Writing", full: "Writing", d: "M4 20l1-4L16 5a2.1 2.1 0 0 1 3 3L8 19zM14 7l3 3", c: "#2c9a4b", hx: "#23803d" },
  speaking: { name: "Speaking", full: "Speaking", d: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4", c: "#7d5cea", hx: "#6a48dc" },
  personal: { name: "Personal", full: "Personal", d: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z", c: "#e0703c", hx: "#b4521f" },
  daily: { name: "Daily", full: "Faith and fitness", d: "M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8z", c: "#2a6df0", hx: "#0b57e3" }
};
const ORDER = Object.keys(HATS); ORDER.forEach((k) => { HATS[k].cr = "30%"; });
const IC = { today: "M4 5h16v15H4zM4 10h16M8 3v4M16 3v4M8 14h3", week: "M4 5h16v15H4zM4 10h16M9.3 10v10M14.6 10v10", projects: "M4 6h10M4 12h16M4 18h7", faith: "M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14", fitness: "M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10", time: "M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16zM12 8v4l3 2" };
const DNM = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MNM = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const COLN = ["Needs you", "Moving", "Paused"], NEGLECT = 14;
const areaOf = (s) => { s = String(s || ""); return /storytell|\bsps\b/i.test(s) ? "sps" : /seacoast/i.test(s) ? "seacoast" : /teach|moody|csu/i.test(s) ? "teaching" : /freelance|acep/i.test(s) ? "freelance" : /writing/i.test(s) ? "writing" : /speaking/i.test(s) ? "speaking" : "personal"; };

/* ---------- dates ---------- */
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dt = (s) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const plus = (s, n) => { const d = dt(s); d.setDate(d.getDate() + n); return iso(d); };
const gap = (a, b) => Math.round((dt(b) - dt(a)) / 864e5);
const nowDate = () => window.BRIEF_NOW ? new Date(window.BRIEF_NOW) : new Date();
const mins = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const hm = (m) => { const h = Math.floor(m / 60) % 24, n = m % 60; return ((h + 11) % 12 + 1) + ":" + pad(n) + (h < 12 ? " AM" : " PM"); };
const md = (s) => MNM[dt(s).getMonth()].slice(0, 3) + " " + dt(s).getDate();
const dayName = (s) => DNM[dt(s).getDay()];
const dueText = (d, t) => { const g = gap(t, d); return g < 0 ? "Late, " + md(d) : g === 0 ? "Due today" : g === 1 ? "Due tomorrow" : g < 7 ? "Due " + dayName(d) : "Due " + md(d); };
const clean = (s) => String(s || "").replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]/gu, "").replace(/\s+/g, " ").trim();
const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
// "OUTLINE the article" reads better as "Outline the article". EDIT stays, since those are names.
const nice = (s) => clean(s).replace(/^([A-Z]{3,})( UP| CONVERSATION)?(?= )/, (w) => /^(EDIT|PDF|DVC)/.test(w) ? w : cap(w.toLowerCase()));
const shorten = (s, n) => s.length <= n ? s : s.slice(0, n).replace(/[\s,;:]+\S*$/, "") + "...";

/* ---------- database ---------- */
async function rpc(name, body) {
  const r = await fetch(CFG.url + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.status === 204 ? null : r.json();
}
let code = localStorage.getItem("adambriefing_code") || "", data = null, wx = null, failed = false;
let S = { day: 0, view: "home", page: "sps", openB: null, early: false, last: null, wk: 0, pf: 0, openP: null, nx: null, nf: null, tw: null, ft: "read", skip: {}, pso: "date" };
const set = (o) => { S = Object.assign({}, S, o); draw(); };
let tm; const toast = (msg, undo) => { clearTimeout(tm); tm = setTimeout(() => set({ last: null }), 6000); set({ last: { msg, undo } }); };
const oops = () => { toast("That didn't save. Check your connection."); load(); };
let busy = 0;
async function send(name, body) { busy++; try { const r = await rpc(name, Object.assign({ p_code: code }, body)); if (r && r.error) throw new Error(r.error); return r; } finally { busy--; } }

// Saves one change made on the page. Returns a function that puts it back.
function put(key, field, value, quiet) {
  const st = data.state[key] = data.state[key] || {}, old = st[field];
  if (value == null) delete st[field]; else st[field] = value;
  draw(); send("brief_set", { p_key: key, p_field: field, p_value: value == null ? null : value }).catch(quiet ? () => {} : oops);
  return () => put(key, field, old == null ? null : old);
}
// Queues a change for the Mac to make in Things.
function cmd(kind, p) {
  const c = { id: null, kind, p, status: "queued", at: new Date().toISOString() }; data.cmds.push(c); draw();
  c.sent = send("brief_cmd", { p_kind: kind, p_payload: p }).then((r) => { c.id = r.id; }); c.sent.catch(() => { data.cmds = data.cmds.filter((x) => x !== c); oops(); });
  return () => uncmd(c);
}
async function uncmd(c) {
  data.cmds = data.cmds.filter((x) => x !== c); draw();
  try { await c.sent; const r = await send("brief_uncmd", { p_id: c.id });
    if (r.late) { if (c.kind === "complete") cmd("reopen", c.p); else if (c.kind === "date") cmd("date", { id: c.p.id, name: c.p.name, due: c.p.was || null }); else toast("Already in Things. Remove it there."); } } catch (e) { oops(); }
}
async function load() {
  if (busy) return;
  try {
    const r = await rpc("brief_get", { p_code: code || null, p_stamp: data ? data.stamp : null });
    if (busy) return;
    if (r.error) return gate(r.error);
    if (r.same) { data.now = r.now; failed = false; return draw(); }
    data = r; data.cmds.forEach((c) => { c.sent = Promise.resolve(); }); failed = false;
  } catch (e) { failed = true; if (!data) return note("Can't reach the briefing right now. It will keep trying."); }
  draw();
}

/* ---------- the model: turns the documents into what the page needs ---------- */
let M;
function model() {
  const now = nowDate(), today = iso(now), t = now.getHours() * 60 + now.getMinutes(), docs = data.docs, doc = (k) => (docs[k] || {}).v || {};
  const th = doc("things"), mo = doc("morning"), R = doc("rules"), P0 = doc("projects").list || [], st = data.state;
  const adj = st.adj || {}, mus = st.mus || {}, ticks = st.prayed || {}, pst = st.pst || {}, dec = st.dec || {}, nxt = st.next || {};
  const snap = th.at ? Date.parse(th.at) : 0, live = (c) => c.status === "queued" || (c.status === "done" && Date.parse(c.done_at) > snap);
  const done = {}, dates = {}; data.cmds.filter(live).forEach((c) => { if (c.kind === "complete") done[c.p.id] = true; if (c.kind === "reopen") done[c.p.id] = false; if (c.kind === "date") dates[c.p.id] = c.p.due; });
  Object.keys(ticks).forEach((k) => { done[k] = true; });

  // tasks: { id, t, sub, late, due, today, k, pn, r }
  const skip = R.skip ? new RegExp(R.skip, "iu") : null, projs = (th.projects || []).filter((p) => !(skip && skip.test(p.n))), byId = {}; projs.forEach((p) => { byId[p.id] = p; });
  const hidden = new Set((th.projects || []).filter((p) => skip && skip.test(p.n)).map((p) => p.id));
  const cur = P0.map((c) => Object.assign({ th: null, tk: null }, c, { thx: c.th ? new RegExp(c.th, "iu") : null, tkx: c.tk ? new RegExp(c.tk, "iu") : null }));
  const curOf = (x) => { const p = byId[x.p]; return cur.find((c) => (c.tkx && c.tkx.test(x.n) && (!c.thx || !p || c.thx.test(p.n)))) || (p && cur.find((c) => c.thx && !c.tkx && c.thx.test(p.n))); };
  const rank = (x) => { const g = x.due ? gap(today, x.due) : null; return g === 0 ? 0 : g < 0 && g !== null ? 1 + 1 / (1 - g) : x.today ? 3 : g !== null ? 4 + g : 9999; };
  const all = (th.tasks || []).filter((x) => clean(x.n) && !hidden.has(x.p)).map((x) => {
    const due = x.id in dates ? dates[x.id] : x.d || null, c = curOf(x), p = byId[x.p], late = !!due && due < today;
    const o = { id: x.id, raw: x.n, t: nice(x.n), due, late, today: !!x.t, k: c ? c.k : areaOf(x.a || (p && p.a)), c, p, some: !!x.s };
    o.sub = due ? dueText(due, today) : o.today ? "In Today" : c ? c.n : p ? clean(p.n) : "Open"; o.r = rank(o); return o; });
  data.cmds.filter((c) => c.kind === "add" && live(c)).forEach((c) => all.push({ id: "cmd:" + c.id, raw: c.p.title, t: c.p.title, due: null, late: false, today: false, k: c.p.k, sub: "Just added", r: 9000 }));
  const TASKS = {}; ORDER.forEach((k) => { TASKS[k] = all.filter((x) => x.k === k).sort((a, b) => a.r - b.r); });
  // A day's priorities: next["day:<date>"] = { l: [{ id, t, k } | { n, t, k }] }, in order. One that was typed in has n and the id "note:<n>".
  // Today falls back to the last list of the past week that still has something open. The connector (briefing-mcp/day.js) does the same.
  const pins = (k) => ((nxt[k] || {}).l || []).map((p) => p.n ? { id: "note:" + p.n, raw: p.t, t: p.t, sub: "You added this", due: null, late: false, k: p.k || "personal", item: p } : Object.assign({}, all.find((x) => x.id === p.id && !done[x.id]), { item: p })).filter((x) => x.id);
  const prios = (d) => { const own = "day:" + d; if (d !== today || nxt[own]) return pins(own); for (const k of Object.keys(nxt).filter((k) => /^day:/.test(k) && k.slice(4) < today && k.slice(4) >= plus(today, -7)).sort().reverse()) { const l = pins(k); if (l.length) return l; } return []; };
  const lead = prios(today); ORDER.forEach((k) => { const l = lead.filter((x) => x.k === k); if (l.length) TASKS[k] = l.map((x) => Object.assign({}, x, { r: -1, sub: x.due ? x.sub : "A priority today" })).concat(TASKS[k].filter((x) => !l.some((y) => y.id === x.id))); });

  // reading, prayer and workout
  const rd = mo.reading || {}, fit = mo.fitness || {}, fresh = mo.date === today;
  const wo = (d) => { const w = [fit.workout].concat(fit.workoutDays || []).find((x) => x && x.date === d); if (w) return w; const s = (fit.split || []).find((x) => x.day === dayName(d).slice(0, 3)); return s ? { title: s.what, lines: [] } : null; };
  const wT = wo(today), rest = !wT || /rest/i.test(wT.title), pr = (rd.prayer || []).map((s, i) => { const j = s.indexOf(" - "); return { n: j > 0 ? s.slice(0, j) : s, q: j > 0 ? s.slice(j + 3) : "", id: "pray:" + today + ":" + s.slice(0, 60) }; });
  const dv = rd.devotional || {}, title = (s) => /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s"'(])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/ (Or|And|The|Of|In|To|A|For|With|By|On|At) /g, (m) => m.toLowerCase());
  const day = (id, tt, sub) => ({ id: "day:" + today + ":" + id, t: tt, sub, r: 9999, k: "daily", daily: true });
  TASKS.daily = [fresh && dv.title ? day("read", "Read: " + title(dv.title), "My Utmost, " + (dv.reference || "")) : day("read", "Read My Utmost", ""), pr.length ? day("pray", "Pray through the list", pr.length + " people") : null, rest ? null : day("gym", wT.title, "")].filter(Boolean);
  const open = (k) => TASKS[k].filter((x) => !done[x.id]);

  // calendar
  const ER = (R.events || []).map((x) => [new RegExp(x[0], "i"), x[1]]), hatEv = (s) => (ER.find((x) => x[0].test(s)) || [0, R.eventDefault || "personal"])[1];
  const evs = {}, add = (d, e) => { const l = evs[d] = evs[d] || []; if (!l.some((x) => x.title === e.title && x.a === e.a)) l.push(e); };
  const lastLive = plus(today, 7), calOk = data.cal && data.cal.events && data.cal.events.length;
  (calOk ? data.cal.events : []).forEach((e) => add(e.date, e.allDay ? { title: clean(e.title).replace(/\s*\[.*\]$/, ""), all: true, raw: e.title } : { a: mins(e.start), b: Math.max(mins(e.end || e.start), mins(e.start) + 15), title: clean(e.title), loc: e.location || "" }));
  ((mo.week || {}).calendar || []).forEach((w) => (w.rows || []).forEach((e) => { if (!e.date || (calOk && e.date <= lastLive && e.date >= today)) return; add(e.date, e.start ? { a: mins(e.start), b: Math.max(mins(e.end || e.start), mins(e.start) + 15), title: clean(e.title), loc: "" } : { title: clean(e.title).replace(/\s*\[.*\]$/, ""), all: true, raw: e.title }); }));
  const seqs = {}; if (mo.today) { seqs[mo.date] = mo.today.sequence; (mo.today.sequenceDays || []).forEach((d) => { seqs[d.date] = d.sequence; }); }
  const DAY = (d) => { const l = evs[d] || [], ev = l.filter((e) => !e.all).map((e) => Object.assign({ hat: hatEv(e.title) }, e)).sort((a, b) => a.a - b.a), ad = l.filter((e) => e.all);
    const due = all.filter((x) => x.due === d && !done[x.id]), clash = []; ev.forEach((e, i) => ev.slice(i + 1).forEach((f) => { if (f.a < e.b) clash.push([e, f]); }));
    return { iso: d, n: dt(d).getDate(), wd: dt(d).getDay(), ev, all: ad.map((e) => e.title).filter((x, i, a) => a.indexOf(x) === i).join(", "), off: ad.some((e) => /closed|holiday/i.test(e.raw)), nosch: ad.some((e) => /no school|break|closed|holiday/i.test(e.raw)), due, clash, past: d < today }; };

  // the plan around the calendar: the morning briefing's own plan when it has one for that day, the usual week otherwise
  const EVE = R.evenings || {}, plan = (D) => {
    const seq = (seqs[D.iso] || []).filter((x) => x.start && x.end), P = [];
    if (seq.length) {
      const own = (x) => D.ev.some((e) => { const o = Math.min(mins(x.end), e.b) - Math.max(mins(x.start), e.a), w = e.title.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((q) => q.length > 4), s = x.what.toLowerCase(); return o > 0 && w.some((q) => s.includes(q)); });
      seq.filter((x) => !own(x)).forEach((x) => { const s = x.what.replace(/\.$/, ""), i = s.indexOf(":"), head = i > 0 && i < 30 ? s.slice(0, i) : s, tail = i > 0 && i < 30 ? cap(s.slice(i + 1).trim()) : "";
        const kind = /bible|devotion|quiet/i.test(head) ? "quiet" : /gym|circuit|workout|lift|walk/i.test(head) ? "gym" : /^family|dinner/i.test(head) ? "family" : /wind down/i.test(head) ? "wind" : /drop-?off/i.test(head) ? "drop" : "work", known = /storytell|sps|seacoast|teach|freelance|writing|speaking|coaching/i.test(head);
        const hat = { quiet: "daily", gym: "daily", wind: "daily", family: "personal", drop: "personal" }[kind] || (known ? /coaching/i.test(head) ? "speaking" : areaOf(head) : "personal");
        P.push({ a: mins(x.start), b: mins(x.end), id: (kind === "work" ? "w" : kind) + x.start.replace(":", ""), kind: kind === "work" && !known ? "other" : kind, title: kind === "quiet" ? "Quiet time" : kind === "family" ? "Family time" : kind === "gym" ? tail || head : known ? HATS[hat].full : head, hat, sub: kind === "work" && known ? tail : kind === "family" && tail ? tail : "" }); });
      if (!P.some((p) => p.b > 1320)) P.push({ a: 1320, b: 1350, id: "wind", kind: "wind", title: "Wind down", hat: "daily" });
      return P;
    }
    const add = (a, b, id, title, hat, kind) => P.push({ a, b, id, kind: kind || id, title, hat }), wd = D.wd, w = wo(D.iso);
    add(300, 330, "quiet", "Quiet time", "daily");
    if (wd > 0 && wd < 6) { add(330, 435, "sps", HATS.sps.full, "sps", "work"); if (!D.nosch) add(435, 465, "drop", "School drop-off", "personal");
      if (w && !/rest/i.test(w.title)) add(480, /circuit/i.test(w.title) ? 510 : 540, "gym", w.title, "daily");
      if (!D.off) add(540, 1020, "work", HATS.seacoast.full, "seacoast", "work");
      add(1020, 1200, "family", "Family time", "personal"); const e = EVE[wd] || ["personal", "Family night"]; add(1200, 1320, "eve", e[1], e[0], e[0] === "personal" ? "family" : "work"); }
    else if (wd === 6) add(960, 1320, "family", "Family and recovery", "personal");
    else { add(720, 1080, "family", "Family time", "personal"); add(1140, 1200, "eve", "Weekly review", "personal", "other"); }
    add(1320, 1350, "wind", "Wind down", "daily"); return P; };
  const segs = (D) => {
    const E = D.ev.map((e, j) => ({ a: e.a, b: e.b, id: "ev" + j, kind: "ev", title: e.title, loc: e.loc, hat: e.hat, ev: true }));
    const P = plan(D).map((p) => { const j = adj[D.iso + "|" + p.id] || {}; return Object.assign({}, p, { a: p.a + (j.sh || 0), b: p.b + (j.sh || 0), tt: j.tt, tid: j.tid, title: j.tt || (j.hat ? HATS[j.hat].full : p.title), hat: j.hat || p.hat, kind: j.hat || j.tt ? "work" : p.kind, sub: j.hat || j.tt ? "" : p.sub, off: j.off, mv: !!j.sh, key: D.iso + "|" + p.id }); }).filter((p) => !p.off && !(p.tid && done[p.tid]));
    const cut = (seg, list) => { let r = [[seg.a, seg.b]]; list.forEach((o) => { r = r.flatMap((q) => o.b <= q[0] || o.a >= q[1] ? [q] : [[q[0], o.a], [o.b, q[1]]]); }); return r.filter((q) => q[1] - q[0] >= 15).map((q) => Object.assign({}, seg, { a: q[0], b: q[1] })); };
    const mv = P.filter((p) => p.mv).flatMap((p) => cut(p, E)), re = P.filter((p) => !p.mv).flatMap((p) => cut(p, E.concat(mv)));
    return E.concat(mv, re).sort((x, y) => x.a - y.a); };

  // projects: the ones the notes describe, then any other open project from Things in a work area
  const list = cur.map((c) => Object.assign({ tasks: all.filter((x) => x.c === c).sort((a, b) => a.r - b.r) }, c));
  projs.forEach((p) => { if (!cur.some((c) => c.thx && c.thx.test(p.n)) && p.a && areaOf(p.a) !== "personal" && all.some((x) => x.p === p)) list.push({ k: areaOf(p.a), n: clean(p.n), w: "", nx: "", hold: !!p.s, tasks: all.filter((x) => x.p === p && !x.c).sort((a, b) => a.r - b.r) }); });
  list.forEach((p) => { const o = p.tasks.filter((x) => !done[x.id]), f = o[0], hot = o.find((x) => x.due); p.open = o; p.due = hot && (!p.due || hot.due < p.due) ? hot.due : p.due || null; p.lateP = !!p.due && p.due < today;
    const auto = p.hold ? 2 : p.ask || (p.due && gap(today, p.due) <= 1) ? 0 : p.st == null ? 1 : p.st; p.stN = pst[p.n] == null ? auto : pst[p.n];
    p.next = p.ask || (f && f.r < 9999 ? f.t : p.nx || (f ? f.t : "Needs a next step"));
    p.when = p.stale ? "Looks old" + (p.note ? ", last note " + md(p.note) : "") : p.due ? p.lateP ? "Was due " + md(p.due) : dueText(p.due, today) : (p.hold ? "On hold" : "No date") + (p.note ? ", last note " + md(p.note) : ""); p.red = p.lateP || !!p.stale;
    p.key = (paused) => !paused && p.due ? "0" + p.due : "1" + (p.note || "9999"); });

  // neglected: open tasks, and nothing finished for two weeks
  const last = {}; (th.done || []).forEach((x) => { const c = cur.find((q) => (q.thx && x.p && q.thx.test(x.p)) || (q.tkx && q.tkx.test(x.n))); if (skip && x.p && skip.test(x.p)) return; const k = c ? c.k : areaOf(x.a || x.p); if (!last[k] || x.at > last[k]) last[k] = x.at; });
  const reach = th.doneFrom && gap(th.doneFrom, today) >= NEGLECT, fin = new Set(all.filter((x) => done[x.id]).map((x) => x.k));
  const attn = (k) => k !== "daily" && reach && open(k).length > 0 && !fin.has(k) && (!last[k] || gap(last[k], today) >= NEGLECT);

  // A short task name for a Muse item: its first sentence, without anything in parentheses.
  const muName = (tx, i) => shorten((i > 12 ? tx.slice(0, i) : tx).replace(/\s*\([^)]*\)/g, "").split(/[.](\s|$)/)[0].trim(), 80);
  // Muse and opportunities. An item that was handled stays handled when the morning run rewords it.
  const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3)), seen = Object.keys(mus).filter((x) => x[0] === "m").map((x) => words(x.slice(2)));
  const like = (s) => { const a = words(s); return seen.some((b) => { let n = 0; a.forEach((w) => { if (b.has(w)) n++; }); return n / Math.max(1, Math.min(a.size, b.size)) >= 0.6; }); };
  const role = (r) => r ? areaOf(r) : "personal", mz = (x, idea) => { const tx = x.text, i = tx.search(/[:.](\s|$)/); return { t: tx, k: role(x.role), when: x.logged || "", id: "m|" + tx.slice(0, 200), nm: muName(tx, i), idea }; };
  const mu = (mo.today || {}).muse || {}, muse = (mu.notInThings || []).map((x) => mz(x, false)).concat((mu.notInVault || []).map((x) => mz(x, true))).filter((x) => !mus[x.id] && !like(x.t));
  const opp = ((mo.brief || {}).opportunities || []).map((x) => ({ k: role(x.role), t: x.title, w: x.text, nm: x.title })).concat((R.opps || []).filter((x) => !x.until || x.until >= today)).map((x) => Object.assign({ id: "o|" + x.t }, x)).filter((x, i, a) => !mus[x.id] && a.findIndex((y) => y.t === x.t) === i);
  M = { now: t, today, docs, th, mo, R, fit, fresh, rd, dv, dvT: dv.title ? title(dv.title) : "", pr, wo, TASKS, all, open, done, prios, DAY, segs, list, attn, muse, opp, adj, mus, dec, evs, snap, failedCmds: data.cmds.filter((c) => c.status === "failed" && Date.now() - Date.parse(c.at) < 864e5) };
  return M;
}

/* ---------- values for the template ---------- */
const look = (k) => ({ c: HATS[k].c, cr: HATS[k].cr, d: HATS[k].d });
const seg = (on) => ({ b: on ? "var(--now)" : "transparent", sh: on ? "var(--nows)" : "none" });
function toggle(x) {
  const on = !!M.done[x.id];
  if (/^note:/.test(x.id)) { const nx = data.state.next || {}, k = Object.keys(nx).find((k) => (nx[k].l || []).some((p) => "note:" + p.n === x.id)); if (k) toast("Done: " + x.t, put("next", k, { l: nx[k].l.filter((p) => "note:" + p.n !== x.id) })); return; }
  if (x.daily || /^pray:/.test(x.id)) { const u = put("prayed", x.id, on ? null : 1); if (!on && x.daily) toast("Done: " + x.t, u); return; }
  if (on) { const c = data.cmds.filter((q) => q.kind === "complete" && q.p.id === x.id).pop(); if (c && c.status === "queued") uncmd(c); else cmd("reopen", { id: x.id, name: x.raw }); return; }
  const u = cmd("complete", { id: x.id, name: x.raw }); toast("Done: " + x.t, u);
}
const row = (x) => { const on = !!M.done[x.id]; return Object.assign(look(x.k), { t: x.t, s: x.sub, hs: !!x.sub, sc: x.late ? "var(--red)" : "var(--mut)", on, dec: on ? "line-through" : "none", op: on ? 0.5 : 1, lab: (on ? "Undo " : "Check off ") + x.t, tap: () => toggle(x) }); };
const go = (view, o) => () => set(Object.assign({ view, openB: null, last: null, openP: null, nx: null, nf: null }, o || {}));
const join = (a) => a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0] || "";

function vals() {
  const m = model(), s = S, V = s.view, now = m.now, open = m.open;
  // week: Monday to Sunday, and on Sunday the row starts with today so tomorrow is one tap away
  const wd = dt(m.today).getDay(), base = plus(m.today, wd === 0 ? 0 : 1 - wd), mon = plus(m.today, wd === 0 ? -6 : 1 - wd);
  const sel = plus(m.today, s.day), D = m.DAY(sel), isT = s.day === 0;
  const today = m.segs(m.DAY(m.today)), cur = today.find((x) => x.a <= now && x.b > now), nxt = today.find((x) => x.a > now);
  const B = cur || { id: "free", kind: "free", title: "Open time", hat: "personal", a: now, b: nxt ? nxt.a : 1440 };
  const best = (x) => { const o = open(x.hat); if (!x.tid && o[0] && o[0].r === -1) return o[0]; if (x.tid) return o.find((y) => y.id === x.tid) || o[0]; if (x.sub) { const q = x.sub.toLowerCase(), q1 = q.split(" (")[0], hit = o.find((y) => y.t.length > 5 && (q.includes(y.t.toLowerCase()) || (q1.length > 14 && y.t.toLowerCase().startsWith(q1)))) || o.find((y) => y.c && q.includes(y.c.n.toLowerCase())); if (hit) return hit; } return o[0]; };
  const TM = plus(m.today, 1), plan = (k, d) => set({ nx: d || TM, nf: k && k !== "daily" ? k : null, openB: null, last: null });
  let L; const w = m.wo(m.today), tm1 = m.DAY(plus(m.today, 1)), tomorrow = tm1.ev.slice(0, 2).map((e) => e.title + " at " + hm(e.a)).concat(tm1.due.slice(0, 1).map((x) => x.t + " is due")).join(", ");
  const sp = { quiet: ["Read, then pray", m.dvT && m.fresh ? "My Utmost, " + (m.dv.reference || "") + ", then your prayer list" : "My Utmost, then your prayer list", "Open reading", go("faith")], gym: [B.title, "", "See the workout", go("fitness")], family: ["Work is put away", B.sub || "Nothing here needs you until " + hm(B.b), "Plan tomorrow", () => plan(null)], drop: [B.title, "", "", null], wind: ["Look at tomorrow, then bed", tomorrow, "Plan tomorrow", () => plan(null)], free: ["Nothing planned", nxt ? nxt.title + " is next, at " + hm(nxt.a) : "The day is done", "", null], other: [B.title, B.sub || "", "", null] }[B.kind];
  if (B.ev) L = { t: B.title, s: B.loc || "From your calendar" };
  else if (sp) L = { t: sp[0], s: sp[1], b: sp[2], f: sp[3] };
  else { const o = open(B.hat), f = best(B), l = f ? [f].concat(o.filter((y) => y !== f)) : [], n = l.length ? (s.skip[B.hat] || 0) % l.length : 0, x = l[n]; L = x ? { t: x.t, s: x.sub, b: "Done", f: () => toggle(x), task: l.length > 1, skip: () => set({ skip: Object.assign({}, s.skip, { [B.hat]: n + 1 }) }) } : { t: "All clear for " + HATS[B.hat].name, s: "" }; }

  const list = isT ? today : m.segs(D), past = isT ? list.filter((x) => x.b <= now) : [], shown = s.early ? list : list.filter((x) => !(isT && x.b <= now));
  const rows = shown.map((x, i) => { const on = isT && x === cur, id = sel + "|" + x.id + x.a, op = s.openB === id, ak = x.key, J = m.adj[ak] || {}, du = x.b - x.a, live = on && !op, lf = x.b - now, big = live && L.t !== x.title, H = HATS[x.hat];
    const ch = (lo, b, k, hi) => Math.round(Math.max(lo, Math.min(hi, b + du * k))) + "px", b0 = x.kind === "work" && !x.ev ? best(x) : null, sub = x.tt ? "You put this here" : x.ev ? x.loc || "Outlook" : x.sub ? x.sub : b0 ? b0.t : live ? L.s : "";
    const change = (v, msg) => { const u = put("adj", ak, v); if (msg) toast(msg, u); };
    return { more: i < shown.length - 1, act: live && !!L.b, nxw: live && !!L.b && x.kind === "work" && !x.ev, nxo: live && x.kind === "work" && !x.ev && !L.b, nxf: () => plan(x.hat), skp: live && !!L.task, bl: L.b, bf: L.f, sk: L.skip, wh: hm(x.a).replace(/ [AP]M$/, (z) => (x.a < 720) === (x.b < 720) ? "" : z) + " to " + hm(x.b), hp: ch(64, 40, .4, 196), hm: ch(52, 34, .22, 128), hs: ch(54, 36, .24, 140), big, small: !big, bt: big ? L.t : x.title, bs: big ? x.title + ", " + (lf >= 60 ? Math.floor(lf / 60) + " hr " : "") + (lf % 60 ? lf % 60 + " min " : "") + "left" : sub,
      k: H.k || H.c, wi: H.wi || "", ci: H.i || H.d, isI: !H.wi, isW: !!H.wi, now: on, op: isT && x.b <= now ? 0.55 : 1, edit: op && !x.ev, fix: op && !!x.ev, lab: x.title + ", " + hm(x.a) + " to " + hm(x.b) + (x.ev ? ", calendar event" : ", adjust"), tap: () => set({ openB: op ? null : id }),
      ear: () => change(Object.assign({}, J, { sh: (J.sh || 0) - 30 })), lat: () => change(Object.assign({}, J, { sh: (J.sh || 0) + 30 })), off: () => change(Object.assign({}, J, { off: true }), "Skipped " + x.title),
      hats: ORDER.map((k) => Object.assign(look(k), { lab: "Make this " + HATS[k].full, b: k === x.hat ? "var(--acc)" : "transparent", tap: () => change(Object.assign({}, J, { hat: k, tt: null, tid: null })) })) }; });

  // area badges
  const dueN = (k) => open(k).filter((x) => x.late || x.due === m.today).length;
  const hats = ORDER.map((k) => { const on = V === "hat" && s.page === k, a = m.attn(k), n = dueN(k); return Object.assign(look(k), { name: HATS[k].name, has: n > 0 || a, n: a ? "!" : n, bb: a ? "#f57c00" : "#d6392a", bf: a ? "#1d1206" : "#fff", on, b: on ? "var(--now)" : "transparent", sh: on ? "var(--nows)" : "none", db: on ? "#fff" : "transparent", rb: on ? "var(--card)" : "transparent", lab: "Open " + HATS[k].full + (n ? ", " + n + " late or due today" : "") + (a ? ", needs attention" : ""), tap: go("hat", { page: k }) }); });
  const strip7 = Array.from({ length: 7 }, (z, i) => { const d = plus(base, i), q = m.DAY(d), on = d === sel; return { l: DNM[q.wd][0], n: q.n, b: on ? "var(--ink)" : "transparent", f: on ? "var(--ground)" : d === m.today ? "var(--acc)" : "var(--ink)", lab: DNM[q.wd].slice(0, 3) + ", " + MNM[dt(d).getMonth()] + " " + q.n, dots: [...new Set(q.ev.map((e) => e.hat).concat(q.due.map((e) => e.k)))].slice(0, 4).map((k) => ({ c: HATS[k].k || HATS[k].hx })), tap: () => set({ day: gap(m.today, d), openB: null, early: false }) }; });

  // projects
  const PL = m.list, card = (p) => { const i = PL.indexOf(p), n = p.open.length; return Object.assign(look(p.k), { n: p.n, nx: p.next, dt: p.when, dc: p.red ? "var(--red)" : "var(--mut)", ct: n ? n + (n === 1 ? " task" : " tasks") : "", lab: "Open " + p.n, where: COLN[p.stN], wc: p.stN === 0 ? "var(--acc)" : "var(--mut)", tap: () => set({ openP: s.openP === p.n ? null : p.n }), go: go("hat", { page: p.k }),
    ask: false, ao: [], mv: COLN.map((l, j) => Object.assign({ l, tap: () => { const u = put("pst", p.n, j); toast(p.n + ": " + l, u); } }, seg(p.stN === j))) }); };
  const by = (a, b) => { const x = a.key(a.stN === 2), y = b.key(b.stN === 2); return x < y ? -1 : x > y ? 1 : 0; }, sorted = PL.slice().sort((a, b) => a.stN - b.stN || by(a, b));
  const cols = COLN.map((l, j) => { const A = s.pso === "area", a = PL.filter((p) => p.stN === j).sort((x, y) => (A ? ORDER.indexOf(x.k) - ORDER.indexOf(y.k) : 0) || by(x, y)); return Object.assign({ l, n: a.length, c: a.map((p, i) => Object.assign(card(p), { isH: A && (i === 0 || a[i - 1].k !== p.k), hd: HATS[p.k].full })), tap: () => set({ pf: j, openP: null }) }, seg(s.pf === j)); });
  const leads = ORDER.map((k) => { const l = sorted.filter((p) => p.k === k), o = open(k), of = (x) => x && l.find((p) => p.tasks.includes(x)), o0 = o[0] && (o[0].r < 9999 || k === "daily") ? o[0] : null;
    const p = of(o0) || l.find((q) => q.stN === 0) || l[0], x = o0 && (of(o0) === p || o0.r < 4) ? o0 : p ? null : o[0], own = !!x && of(x) !== p, name = own || !p ? HATS[k].full : p.n, due = x ? x.sub : p ? p.when : "", show = /^(Due|Late|Was)/.test(due);
    const up = isT && cur && cur.hat === k && cur.kind !== "family" && !cur.ev;
    return Object.assign(look(k), { n: name, nx: x ? x.t : p ? p.next : "All clear", due: show ? due : "", hasD: show, dc: (x ? x.late : p && p.lateP) ? "var(--red)" : "var(--mut)", bg: up ? "var(--now)" : "transparent", sh: up ? "var(--nows)" : "none", isN: !!up, at: m.attn(k), lab: "Open " + HATS[k].full + ": " + (p && !own ? p.n + ", " : "") + "next, " + (x ? x.t : p ? p.next : "all clear"), tap: go("hat", { page: k }) }); });
  const sp1 = s.openP && PL.find((p) => p.n === s.openP), tk = sp1 ? sp1.tasks.slice(0, 8) : [];
  const sheet = sp1 ? Object.assign(card(sp1), { w: sp1.w, hat: HATS[sp1.k].full, tk: tk.map(row), hasT: tk.length > 0, noT: !tk.length, more: sp1.tasks.length > 8, moreT: sp1.tasks.length - 8 + " more in Things", dl: sp1.when, hatGo: "Open " + HATS[sp1.k].name }) : { mv: [], ao: [], tk: [] };

  // area page
  const pk = s.page, po = open(pk), pf = po[0], others = m.TASKS[pk].filter((x) => x !== pf), soon = others.filter((x) => m.done[x.id] || x.r < 18), restL = soon.length < 3 ? soon.concat(others.filter((x) => !soon.includes(x)).slice(0, 3 - soon.length)) : soon.slice(0, 8), left = po.length - 1 - restL.filter((x) => !m.done[x.id]).length;
  const seenT = {}; Object.values(m.evs).forEach((l) => l.forEach((e) => { seenT[e.title] = (seenT[e.title] || 0) + 1; }));
  const later = po.filter((x) => x.due && x.due > m.today && !restL.includes(x) && x !== pf).map((x) => [x.due, x.t]).concat(Object.keys(m.evs).filter((d) => d > m.today).flatMap((d) => m.DAY(d).ev.filter((e) => e.hat === pk && seenT[e.title] < 3).map((e) => [d, e.title]).concat((m.evs[d] || []).filter((e) => e.all && hatOf(e.title) === pk && seenT[e.title] < 3).map((e) => [d, e.title])))).sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, 5).map((x) => ({ a: md(x[0]), b: x[1] }));
  const pseg = today.find((x) => x.hat === pk && x.b > now && x.kind !== "family");
  const HQ = place(m, pk, now);

  // the plan for a day: up to 3 priorities in order, picked from open tasks or typed in
  const nd = s.nx, nn = (d) => d === m.today ? "Today" : d === TM ? "Tomorrow" : dayName(d), cap = (d) => nn(d) + "'s priorities", P3 = nd ? m.prios(nd) : [];
  const keep = (l) => put("next", "day:" + nd, { l: l.map((x) => x.item) }), full = () => toast("You have three. Take one off first.");
  const addP = (x) => { if (P3.length > 2) return full(); keep(P3.concat({ item: x.n ? x : { id: x.id, t: x.t, k: x.k } })); draw(); };
  const nsave = () => { const el = document.getElementById("nx-in"), v = el.value.replace(/\s+/g, " ").trim().slice(0, 120); if (!v) return el.focus(); if (P3.length > 2) return full(); el.value = ""; addP({ n: Math.random().toString(36).slice(2, 10), t: v, k: s.nf || "personal" }); };
  const AK = ORDER.filter((k) => k !== "daily"), due1 = (x) => x.due && x.due <= nd ? 0 : 1;
  const pool = !nd ? [] : (s.nf ? open(s.nf).slice() : AK.flatMap((k) => open(k).slice(0, 3)).sort((a, b) => due1(a) - due1(b) || a.r - b.r)).filter((x) => !/^(note|cmd):/.test(x.id) && !P3.some((y) => y.id === x.id)).slice(0, 12);
  const N = { a: nd ? dayName(nd) + ", " + md(nd) : "", h: nd ? cap(nd) : "", more: P3.length < 3, full: P3.length > 2, none: !pool.length, lh: s.nf ? "Open in " + HATS[s.nf].name : "Suggestions",
    sl: [0, 1, 2].map((i) => { const x = P3[i]; return x ? Object.assign(look(x.k), { n: i + 1, on: true, off: false, t: x.t, s: HATS[x.k].name, up: i > 0, upL: "Move up " + x.t, upF: () => { const l = P3.slice(); l.splice(i - 1, 0, l.splice(i, 1)[0]); keep(l); draw(); }, xL: "Take off " + x.t, xF: () => { keep(P3.filter((y) => y !== x)); draw(); } }) : { n: i + 1, on: false, off: true, t: i === P3.length ? "Pick one below" : "", up: false }; }),
    ch: [null].concat(AK).map((k) => ({ l: k ? HATS[k].name : "Suggested", on: s.nf === k, bg: s.nf === k ? "var(--ink)" : "var(--well)", fg: s.nf === k ? "var(--card)" : "var(--ink)", tap: () => set({ nf: k }) })),
    l: pool.map((x) => Object.assign(look(x.k), { t: x.t, s: x.sub, sc: x.late ? "var(--red)" : "var(--mut)", lab: "Add " + x.t, tap: () => addP(x) })) };
  const pcard = (d, tick) => { const l = m.prios(d); return { h: cap(d), list: tick && l.length > 0, line: !tick || !l.length, t: l.length ? l.map((x, i) => i + 1 + ". " + x.t).join("   ") : "None picked yet", btn: l.length ? "Change" : "Plan", lab: (l.length ? "Change " : "Plan ") + cap(d).toLowerCase(), f: () => plan(null, d), l: l.map((x, i) => Object.assign(row(x), { n: i + 1 })) }; };
  const PC = V !== "home" || sel < m.today ? [] : isT ? (m.prios(sel).length ? [pcard(sel, true)] : []).concat(pcard(TM, false)) : [pcard(sel, true)];

  // Muse and opportunities
  const act = (x) => Object.assign(look(x.k), { t: x.t, w: x.w, who: HATS[x.k].name + ", logged " + x.when, s: "Logged " + x.when, has: x.nm !== "", inT: x.nm === "", la: "Add to Things: " + x.nm, ln: (x.id[0] === "m" ? "Just keep it: " : "Dismiss: ") + x.t,
    add: () => { const a = put("mus", x.id, "a"), b = cmd("add", { title: x.nm, k: x.k, area: HATS[x.k].full, notes: x.nm === x.t ? "" : (x.w || x.t) }); toast("Added to Things: " + x.nm, () => { a(); b(); }); }, no: () => { const u = put("mus", x.id, x.id[0] === "m" ? "k" : "x"); toast(x.id[0] === "m" ? "Kept in your Muse log" : "Dismissed", u); } });
  const mu = m.muse.map((x) => Object.assign(act(x), { k: x.k, idea: x.idea })), opp = m.opp.filter((x) => x.k === pk).map(act);

  // week page
  const W = Array.from({ length: 7 }, (z, i) => m.DAY(plus(mon, i + s.wk * 7))), chip = (x, t) => Object.assign(look(x), { t }), hx = (k) => HATS[k].hx;
  const placed = (d) => Object.keys(m.adj).filter((k) => k.startsWith(d + "|") && m.adj[k].tt && !m.adj[k].off && !m.done[m.adj[k].tid]);
  const days = W.map((d) => { const eve = d.past ? [] : m.segs(d).filter((x) => !x.ev && x.a >= 1140 && x.a < 1320 && !x.tt && x.kind !== "wind" && !(x.kind === "family" && x.a < 1200)).slice(0, 1), P = placed(d.iso), taken = new Set(P.map((k) => m.adj[k].tid));
    const note = d.clash.length ? d.clash[0].map((e) => e.title).join(" and ") + " overlap" : ""; return { dn: DNM[d.wd].slice(0, 3), dd: d.n, warn: !!note, calm: false, note, bg: d.iso === m.today ? "var(--acc)" : "transparent", f: d.iso === m.today ? "var(--ground)" : "var(--ink)", op: d.past ? 0.6 : 1, all: d.all, hasAll: !!d.all, ev: d.ev.map((e) => ({ a: hm(e.a), t: e.title, h: hx(e.hat) })), ep: eve.map((x) => ({ a: hm(x.a), has: true, t: x.title, h: hx(x.hat) })), due: d.due.filter((x) => !taken.has(x.id)).map((x) => chip(x.k, x.t)), pl: P.map((k) => { const x = m.segs(d).find((q) => q.key === k); return chip(m.adj[k].hat, (x ? hm(x.a) + ", " : "") + m.adj[k].tt); }) }; });
  const c0 = W.find((d) => !d.past && d.clash.length), nDue = W.reduce((n, d) => n + (d.past ? 0 : d.due.length), 0), busy1 = W.filter((d) => !d.past).sort((a, b) => b.due.length - a.due.length)[0];
  const wkT = c0 ? `${DNM[c0.wd]} has a conflict: ${c0.clash[0][0].title} ends at ${hm(c0.clash[0][0].b).replace(/ [AP]M/, "")}, and ${c0.clash[0][1].title} starts at ${hm(c0.clash[0][1].a).replace(/ [AP]M/, "")}.` : nDue ? `${nDue} ${nDue === 1 ? "task is" : "tasks are"} due${s.wk ? "" : " in what's left of this week"}${busy1 && busy1.due.length > 1 ? ", " + busy1.due.length + " of them on " + DNM[busy1.wd] : ""}.` : "Nothing is due" + (s.wk ? " next week." : " in what's left of this week.");

  // time
  const WK = ((m.docs.time || {}).v || {}).weeks || [], tw = s.tw == null || s.tw >= WK.length ? WK.length - 1 : s.tw, TG = m.R.targets || {}, wk = (WK[tw] || [0, {}])[1], TK = ORDER.filter((k) => k !== "personal" && k !== "daily");
  const tr = TK.map((k) => { const h = wk[k] || 0, g = TG[k], r = g ? h / g : 0, q = !g ? ["No target yet", "var(--mut)", "M6 12h12"] : r > 1.2 ? ["Too much", "var(--red)", "M12 19V5M6 11l6-6 6 6"] : r < 0.6 ? ["Not enough", "var(--red)", "M12 5v14M6 13l6 6 6-6"] : ["On track", "var(--good)", "M5 13l4 4L19 7"], top = g ? g * 1.4 : 14;
    return Object.assign(look(k), { n: HATS[k].name, h: h.toFixed(1) + " h", g: g ? "of " + (g % 1 ? "about " + Math.round(g) : g) + " h" : "", w: Math.min(100, h / top * 100) + "%", tk: g ? "71.4%" : "0%", to: g ? 1 : 0, st: q[0], sc: q[1], sd: q[2], sp: WK.map((z, i) => ({ h: Math.max(2, Math.min(34, (z[1][k] || 0) / top * 34)) + "px", b: i === tw ? "var(--acc)" : "var(--dim)", lab: z[0] + ": " + (z[1][k] || 0) + " h" })) }); });
  const lo = TK.filter((k) => TG[k] && (wk[k] || 0) / TG[k] < 0.6).map((k) => HATS[k].name), hi = TK.filter((k) => TG[k] && (wk[k] || 0) / TG[k] > 1.2).map((k) => HATS[k].name);

  const F = fitness(m), when = (z) => { if (!z) return ""; const d = new Date(z), i = iso(d); return (i === m.today ? "" : md(i) + ", ") + hm(d.getHours() * 60 + d.getMinutes()); };
  const wd1 = wx && wx.daily && wx.daily.time.indexOf(sel), deg = !wx ? null : isT ? wx.current && wx.current.temperature_2m : wd1 >= 0 ? wx.daily.temperature_2m_max[wd1] : null;
  return Object.assign({
    theme: matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "light", wx: deg == null ? "" : ", " + Math.round(deg) + "\u00b0" + (isT ? "" : " high"),
    leads, hats, strip7, rows, dayN: DNM[D.wd], dayD: MNM[dt(sel).getMonth()] + " " + D.n, notT: !isT, goToday: () => set({ day: 0, openB: null }), goHome: go("home"), hasEarly: past.length > 0, earlyT: s.early ? "Hide earlier" : "Show earlier today", toggleEarly: () => set({ early: !s.early }), hasAll: !!D.all, all: D.all,
    muse: mu.length, hasMuse: mu.length > 0, openMuse: go("muse"), ideas: mu.filter((x) => x.idea), hasId: mu.some((x) => x.idea), mt: mu.filter((x) => !x.idea), hasMt: mu.some((x) => !x.idea), noMuse: !mu.length, hm: mu.filter((x) => x.k === pk), hasHm: mu.some((x) => x.k === pk), opp, hasOpp: opp.length > 0,
    P: Object.assign(look(pk), { full: HATS[pk].full, name: HATS[pk].name }), hero: HATS[pk].hx, pWhen: pseg ? pseg.a <= now ? "You are here until " + hm(pseg.b) : "Next time at " + hm(pseg.a) : "No more time today", pfHas: !!pf, pfNone: !pf, pf: pf ? row(pf) : {}, rest: restL.map(row), hasRest: restL.length > 0, restM: left > 0, restMT: left + " more in Things", later: later.length ? later : [{ a: "", b: "Nothing dated yet" }], atOn: m.attn(pk), HQ: HQ || { o: [] }, hasHQ: !!HQ,
    nx: !!nd, N, nxClose: () => set({ nx: null, nf: null }), nxSave: nsave, nxOk: pk !== "daily", nxOpen: () => plan(pk), PC,
    sheet: !!sp1, closeP: () => set({ openP: null }), S: sheet, cols, col: cols[s.pf], hatC: sorted.filter((p) => p.k === pk).map(card), hasC: sorted.some((p) => p.k === pk), pso: [["date", "By date"], ["area", "By area"]].map((x) => Object.assign({ l: x[1], tap: () => set({ pso: x[0] }) }, seg(s.pso === x[0]))), pjT: cols[0].n ? cols[0].n + (cols[0].n === 1 ? " project needs" : " projects need") + " something from you. Start with " + cols[0].c[0].n + "." : "Nothing is waiting on you.",
    days, wkT, w0: Object.assign({ tap: () => set({ wk: 0 }) }, seg(!s.wk)), w1: Object.assign({ tap: () => set({ wk: 1 }) }, seg(!!s.wk)),
    tr, weeks: WK.map((x, i) => Object.assign({ l: x[0], tap: () => set({ tw: i }) }, seg(i === tw))), tmT: WK.length ? ((hi.length ? join(hi) + " ran over. " : "") + (lo.length ? join(lo) + " came up short." : "")) || "Everything was close to plan." : "No Toggl hours yet.",
    f_read: s.ft === "read", f_pray: s.ft === "pray", f_dc: s.ft === "dc", ftabs: [["read", "My Utmost"], ["pray", "Prayer"], ["dc", "Daily Creative"]].map((x) => Object.assign({ l: x[1], tap: () => set({ ft: x[0] }) }, seg(s.ft === x[0]))), faT: m.fresh ? `Two readings and ${m.pr.length} people today.` : `These are from ${m.mo.date ? md(m.mo.date) : "earlier"}. Today's come with the morning briefing.`,
    dv: { t: m.dvT || "My Utmost", s: "My Utmost for His Highest" + (m.dv.reference ? ", " + m.dv.reference : "") }, dvP: (m.dv.fullText || []).map((x) => ({ t: x })), dc: { s: (m.rd.creative || {}).date || "", q: (m.rd.creative || {}).question || "" }, dcP: ((m.rd.creative || {}).paragraphs || []).map((x) => ({ t: x })), dcQ: !!(m.rd.creative || {}).question,
    pray: m.pr.map((x) => { const on = !!m.done[x.id]; return { n: x.n, q: x.q, on, op: on ? 0.5 : 1, lab: (on ? "Undo " : "Prayed for ") + x.n, tap: () => toggle({ id: x.id }) }; }),
    toast: !!s.last, lastT: s.last ? s.last.msg : "", canUndo: !!(s.last && s.last.undo), toastL: s.openP ? "30%" : "50%", undo: () => { const u = s.last && s.last.undo; set({ last: null }); if (u) u(); },
    nav: [["home", "Today", "today"], ["week", "Week", "week"], ["projects", "Projects", "projects"], ["faith", "Faith", "faith"], ["fitness", "Fitness", "fitness"], ["time", "Time", "time"]].map((x) => { const on = V === x[0]; return { l: x[1], d: IC[x[2]], on, b: on ? "var(--don)" : "transparent", f: on ? "var(--donf)" : "var(--dof)", sh: "none", tap: go(x[0], x[0] === "home" ? { day: 0 } : {}) }; }),
    stale: failed ? "Can't refresh right now. This is from " + when(data.now) + "." : m.failedCmds.length ? "Things didn't take a change: " + (m.failedCmds[0].p.name || m.failedCmds[0].p.title) : !m.snap || Date.now() - m.snap > 3 * 36e5 ? "Things last synced " + (when(m.th.at) || "never") + ". Changes you make here are saved and will reach Things when the Mac syncs." : ""
  }, F, ["home", "week", "projects", "faith", "fitness", "time", "muse", "hat"].reduce((o, v) => { o["v_" + v] = V === v; return o; }, {}));
}
const hatOf = (t) => (((M.R.events || []).find((x) => new RegExp(x[0], "i").test(t))) || [0, M.R.eventDefault || "personal"])[1];

// "Needs a time": the most pressing task in an area that isn't on the schedule yet, with two open blocks and a new date
function place(m, k, now) {
  const has = new Set(Object.values(m.adj).map((x) => x.tid).filter(Boolean)), x = m.open(k).find((y) => y.due && gap(m.today, y.due) <= 2 && !has.has(y.id) && m.dec[y.id] !== m.today); if (!x || k === "daily") return null;
  const slots = []; for (let i = 0; i < 6; i++) { const d = plus(m.today, i); m.segs(m.DAY(d)).forEach((b) => { if (b.ev || b.kind !== "work" || b.tt || b.hat === "seacoast" || b.b - b.a < 45 || (i === 0 && b.a <= now)) return; slots.push({ d, i, b, s: (b.hat === k ? 0 : 2) + i }); }); }
  const o = slots.sort((a, b) => a.s - b.s).slice(0, 2).sort((a, b) => a.i - b.i || a.b.a - b.b.a).map((z) => { const when = (z.i === 0 ? "Today" : z.i === 1 ? "Tomorrow" : dayName(z.d)) + ", " + hm(z.b.a); return { l: when, e: z.b.hat === k ? "Already your " + HATS[k].name + " time" : "Takes your " + HATS[z.b.hat].name + " time", tap: () => { const u = put("adj", z.b.key, Object.assign({}, m.adj[z.b.key], { hat: k, tt: x.t, tid: x.id })); toast(x.t + " is on your schedule", u); } }; });
  let nd = plus(m.today, 1); while (dt(nd).getDay() !== 5 || gap(m.today, nd) < 2) nd = plus(nd, 1);
  o.push({ l: "Move the due date to " + dayName(nd), e: "Changes the date in Things", tap: () => { const u = cmd("date", { id: x.id, name: x.raw, due: nd, was: x.due }); toast("Now due " + dayName(nd), u); } });
  return Object.assign(look(k), { q: x.t, w: x.sub + (x.late ? ", and it isn't on your schedule." : ". It isn't on your schedule yet."), lt: "Leave it for now", leave: () => { const u = put("dec", x.id, m.today); toast("Left for today", u); }, o });
}

function fitness(m) {
  const H = ((m.docs.health || {}).v || {}), ds = (H.days || []).filter((d) => d.date < m.today && gap(d.date, m.today) <= 10).slice(-7), f = m.fit, avg = (k) => { const a = ds.filter((d) => d[k]).map((d) => d[k]); return a.length ? [a.reduce((x, y) => x + y, 0) / a.length, a.length] : null; }, num = (n) => Math.round(n).toLocaleString("en-US");
  const sl = avg("sleepHr"), sk = avg("steps"), hr = ds.filter((d) => d.restingHr), hv = ds.filter((d) => d.hrvMs), wt = H.lastWeight || m.R.lastWeight, L = (a) => a[a.length - 1];
  let st = []; if (sl) st.push({ l: "Sleep", v: sl[0].toFixed(1), u: "h", s: "average, " + sl[1] + " nights" }); if (sk) st.push({ l: "Steps", v: num(sk[0]), u: "", s: "average, " + sk[1] + " days" });
  if (hr.length) st.push({ l: "Resting heart rate", v: Math.round(L(hr).restingHr), u: "bpm", s: hr.length > 1 ? "was " + Math.round(hr[0].restingHr) + " on " + md(hr[0].date) : md(L(hr).date) }); if (wt && wt.lb) st.push({ l: "Weight", v: wt.lb, u: "lb", s: "last weigh-in, " + md(wt.date) });
  if (!st.length) st = (f.stats || []).map((x) => ({ l: cap(x.label), v: x.value, u: "", s: "" }));
  const chart = (t, k, max, fmt, goal, gt) => { const top = Math.max(max, ...ds.map((d) => d[k] || 0)); return { t, b: ds.map((d) => ({ d: dayName(d.date).slice(0, 3), v: d[k] ? fmt(d[k]) : "None", h: Math.round((d[k] || 0) / top * 150) + "px", lab: DNM[dt(d.date).getDay()] + " " + dt(d.date).getDate() + ": " + (d[k] ? fmt(d[k]) : "no data") })), g: !!goal, gy: Math.round((goal || 0) / top * 150) + "px", gt }; };
  const wins = [], cons = [], good = ds.filter((d) => d.sleepHr >= 7).length; if (sl) (good >= sl[1] * .6 ? wins : cons).push({ t: `Sleep beat 7 hours on ${good} of ${sl[1]} nights`, s: "Average " + sl[0].toFixed(1) + " hours" });
  if (hr.length > 2) { const a = Math.round(hr[0].restingHr), b = Math.round(L(hr).restingHr); if (b <= a - 3) wins.push({ t: "Resting heart rate is down", s: `${a} to ${b} since ${md(hr[0].date)}` }); if (b >= a + 3) cons.push({ t: "Resting heart rate is up", s: `${a} to ${b} since ${md(hr[0].date)}` }); }
  if (hv.length > 2) { const p = hv.reduce((x, y) => y.hrvMs > x.hrvMs ? y : x), l = L(hv); if (l.hrvMs < p.hrvMs * .8) cons.push({ t: "Heart rate variability dropped", s: `${Math.round(p.hrvMs)} to ${Math.round(l.hrvMs)} ms since ${dayName(p.date)}` }); }
  const bed = ds.filter((d) => d.bedStart), lt = bed.filter((d) => { const h = Number(d.bedStart.slice(11, 13)); return h < 5; }).length; if (bed.length > 2 && lt >= bed.length * .6) cons.push({ t: lt === bed.length ? "Bed was after midnight every night" : `Bed was after midnight on ${lt} of ${bed.length} nights`, s: "Quiet time is planned for 5:00 AM" });
  (f.strengthNotes || []).forEach((x) => { if (/nothing logged/i.test(x)) return; const i = x.search(/[,:.](\s)/), o = { t: i > 0 ? x.slice(0, i) : x, s: i > 0 ? cap(x.slice(i + 1).trim()) : "" }; if (/struggl/i.test(x)) cons.push(o); else if (/moved up|up to|held|new best/i.test(x)) wins.push(o); });
  const w = m.wo(m.today), n = m.wo(plus(m.today, 1)), lines = w ? (w.lines || []) : [], g = (m.mo.date && gap(m.mo.date, m.today) < 7 ? f.goals : null) || [];
  return { fstats: st, charts: ds.length ? [chart("Hours of sleep", "sleepHr", 9, (x) => x.toFixed(1), 7, "Dashed line: your 7 hour goal"), chart("Steps", "steps", 4000, num)] : [], goals: g.map((x) => ({ n: x.name, v: x.done + " of " + x.total, lab: x.name + ": " + x.done + " of " + x.total, dots: Array.from({ length: x.total }, (z, i) => ({ c: i < x.done ? "var(--acc)" : "var(--dim)" })) })), hasGoals: g.length > 0,
    wins: wins.slice(0, 3), cons: cons.slice(0, 3), hasWins: wins.length > 0, hasCons: cons.length > 0, hasWk: !!w, wkoT: w ? "Today: " + w.title : "", wkoL: lines.map((t) => ({ t })), hasNx: !!n, wkoN: n ? "Tomorrow: " + n.title : "",
    fitT: w ? (/rest/i.test(w.title) ? "Today is a rest day" : w.title + " today") + (n ? ", then " + (/rest/i.test(n.title) ? "a rest day" : n.title) + " tomorrow." : ".") : "", fitAt: ds.length ? "Apple Health, " + md(ds[0].date) + " to " + md(L(ds).date) + "." : "" };
}

/* ---------- drawing ---------- */
const size = () => innerWidth >= 1200 ? "pro" : innerWidth >= 900 ? "mini" : "phone";
let shown = null, bar = null, root = null;
function shell() { if (root) return; $app.textContent = ""; bar = document.createElement("div"); bar.className = "stale"; bar.setAttribute("role", "status"); root = document.createElement("div"); root.style.cssText = "flex:1;min-height:0;display:flex;flex-direction:column"; $app.append(bar, root); }
async function draw() {
  if (!data) return; const k = size(); let t; try { t = TPL[k] || await loadTpl(k); } catch (e) { return note("The page didn't load. Reload to try again."); }
  if (k !== size()) return draw();
  shell(); const v = vals(); if (shown !== k) { root.textContent = ""; shown = k; }
  bar.className = "stale " + v.theme; bar.textContent = v.stale; bar.hidden = !v.stale; document.documentElement.className = v.theme;
  patch(root, flat(t, v, "", []));
}
function note(msg) { root = null; shown = null; $app.innerHTML = '<div class="gate light"><p></p></div>'; $app.querySelector("p").textContent = msg; }
function gate(why) {
  data = null; root = null; shown = null; const first = why === "setup", th = matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "light";
  $app.innerHTML = `<div class="gate ${th}"><form><h1 class="h1">${first ? "Set up your briefing" : "Your briefing"}</h1>` + (first ? '<label>Family code<input name="f" type="password" autocomplete="off" required></label><label>Pick a new code, just for this page<input name="c" type="password" autocomplete="new-password" minlength="6" required></label><div class="s m">At least 6 characters. You enter it once on each device.</div>' : '<label>Code<input name="c" type="password" autocomplete="current-password" required></label>') + '<div class="red" role="alert"></div><button class="pill prim">' + (first ? "Set the code" : "Open") + "</button></form></div>";
  const f = $app.querySelector("form"), er = f.querySelector(".red"); if (!first && code) er.textContent = "That code didn't work."; f.elements.c.focus();
  f.onsubmit = async (e) => { e.preventDefault(); const c = f.elements.c.value.trim(); try {
    if (first) { const r = await rpc("brief_setup", { p_family: f.elements.f.value, p_new: c }); if (r.error) { er.textContent = { family: "That family code didn't work.", short: "Use at least 6 characters.", same: "Pick something different from the family code.", already_set: "A code is already set. Reload and enter it." }[r.error]; return; } }
    code = c; localStorage.setItem("adambriefing_code", c); load(); } catch (x) { er.textContent = "Can't connect right now. Try again."; } };
}
async function weather() { try { const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${CFG.lat}&longitude=${CFG.lon}&current=temperature_2m&daily=temperature_2m_max&temperature_unit=fahrenheit&timezone=America%2FNew_York&forecast_days=10`); if (r.ok) { wx = await r.json(); draw(); } } catch (e) { /* the page works without it */ } }

let lastDay = iso(nowDate());
addEventListener("resize", draw); matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);
document.addEventListener("visibilitychange", () => { if (!document.hidden && data) { load(); weather(); } });
setInterval(() => { const d = iso(nowDate()); if (d !== lastDay) { lastDay = d; S.day = 0; S.openB = null; } if (!document.hidden) draw(); }, 30000);
setInterval(() => { if (!document.hidden && (data || failed)) load(); }, 60000); setInterval(weather, 1800000);
// Links into the page: #faith, #prayer, #week, #sps, #plan, #plan-sps. #connect shows the address of the Claude connector.
function link() {
  const h = decodeURIComponent(location.hash.slice(1)); if (!h) return; history.replaceState(null, "", location.pathname);
  const to = { openB: null, openP: null, nx: null, nf: null, last: null }, n = h.replace(/^(plan|next)-?/, "");
  if (h === "connect") return connect();
  if (h === "faith" || h === "prayer") Object.assign(to, { view: "faith", ft: h === "prayer" ? "pray" : "read" });
  else if (n !== h) Object.assign(to, { view: "home", day: 0, nx: plus(iso(nowDate()), 1), nf: HATS[n] && n !== "daily" ? n : null });
  else if (HATS[h]) Object.assign(to, { view: "hat", page: h }); else if (["home", "week", "projects", "fitness", "time"].includes(h)) to.view = h; else return;
  S = Object.assign({}, S, to); if (data) draw();
}
async function connect() {
  const r = code ? await rpc("brief_connect", { p_code: code }).catch(() => null) : null;
  if (!r || r.error) { alert("Open the briefing with your code first, then open this link again."); return; }
  const url = CFG.url + r.path, d = document.createElement("dialog"); d.className = "conn";
  d.innerHTML = "<h2>Connect Claude</h2><p>In Claude, go to Settings, Connectors, Add custom connector. Name it <b>Daily Briefing</b> and paste this address. Keep it private: whoever has it can read your briefing.</p><input readonly aria-label=\"Connector address\"><div><button class=\"pill prim\">Copy address</button><button class=\"pill\">Close</button></div>";
  const [c, x] = d.querySelectorAll("button"), i = d.querySelector("input"); i.value = url;
  c.onclick = async () => { try { await navigator.clipboard.writeText(url); } catch (e) { i.select(); document.execCommand("copy"); } c.textContent = "Copied"; }; x.onclick = () => d.close(); d.onclose = () => d.remove();
  document.body.append(d); d.showModal();
}
addEventListener("hashchange", link);
addEventListener("keydown", (e) => { if (e.target.id === "nx-in" && e.key === "Enter") { e.preventDefault(); vals().nxSave(); } else if (e.key === "Escape" && S.nx) set({ nx: null, nf: null }); });
link(); load(); weather();
})();
