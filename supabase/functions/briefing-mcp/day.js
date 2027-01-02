// Turns the briefing's documents into the short answer that the widget and Claude read. No database and no clock in here,
// so it can be tested alone. The area rules and the task order match adambriefing/app.js.
export const AREAS = { sps: "Storytellers", seacoast: "Seacoast", teaching: "Teaching", freelance: "Freelance", writing: "Writing", speaking: "Speaking", personal: "Personal" };
const areaOf = (s) => { s = String(s || ""); return /storytell|\bsps\b/i.test(s) ? "sps" : /seacoast/i.test(s) ? "seacoast" : /teach|moody|csu/i.test(s) ? "teaching" : /freelance|acep/i.test(s) ? "freelance" : /writing/i.test(s) ? "writing" : /speaking/i.test(s) ? "speaking" : "personal"; };
const clean = (s) => String(s || "").replace(/[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]/gu, "").replace(/\s+/g, " ").trim();
const nice = (s) => clean(s).replace(/^([A-Z]{3,})( UP| CONVERSATION)?(?= )/, (w) => /^(EDIT|PDF|DVC)/.test(w) ? w : w[0] + w.slice(1).toLowerCase());
const title = (s) => /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s"'“(])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/ (Or|And|The|Of|In|To|A|For|With|By|On|At) /g, (m) => m.toLowerCase());
const cut = (s, n) => s.length <= n ? s : s.slice(0, n - 1).trimEnd() + "…";
const mins = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
export const plus = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const re = (s) => s ? new RegExp(s, "iu") : null;

// Every open task, most pressing first: { id, raw, t, k, due, today }
export function openTasks({ docs, cmds = [], today }) {
  const th = docs.things || {}, R = docs.rules || {}, snap = th.at ? Date.parse(th.at) : 0, skip = re(R.skip);
  const live = (c) => c.status === "queued" || (c.status === "done" && Date.parse(c.done_at) > snap), done = {}, dates = {};
  cmds.filter(live).forEach((c) => { const p = c.payload; if (c.kind === "complete") done[p.id] = true; if (c.kind === "reopen") done[p.id] = false; if (c.kind === "date") dates[p.id] = p.due; });
  const byId = {}, hidden = new Set(); (th.projects || []).forEach((p) => { if (skip && skip.test(p.n)) hidden.add(p.id); else byId[p.id] = p; });
  const cur = ((docs.projects || {}).list || []).map((c) => ({ k: c.k, th: re(c.th), tk: re(c.tk) }));
  const areaFor = (x) => { const p = byId[x.p], c = cur.find((c) => c.tk && c.tk.test(x.n) && (!c.th || !p || c.th.test(p.n))) || (p && cur.find((c) => c.th && !c.tk && c.th.test(p.n))); return c ? c.k : areaOf(x.a || (p && p.a)); };
  const rank = (x) => { const g = x.due ? gap(today, x.due) : null; return g === 0 ? 0 : g !== null && g < 0 ? 1 + 1 / (1 - g) : x.today ? 3 : g !== null ? 4 + g : 9999; };
  return (th.tasks || []).filter((x) => clean(x.n) && !hidden.has(x.p) && !done[x.id]).map((x) => { const o = { id: x.id, raw: x.n, t: nice(x.n), k: areaFor(x), due: x.id in dates ? dates[x.id] : x.d || null, today: !!x.t }; o.r = rank(o); return o; }).sort((a, b) => a.r - b.r);
}

// A day's priorities: next["day:<date>"] = { l: [{ id, t, k } | { n, t, k }], at }, at most MAX, in order. One that was typed in has n and the id "note:<n>".
// Today falls back to the last list of the past week that still has something open. The page does the same.
export const MAX = 3;
export function dayList(next, on, today, tasks) {
  const live = (k) => (((next || {})[k] || {}).l || []).map((p) => p.n ? { id: "note:" + p.n, raw: p.t, t: p.t, k: p.k || "personal", due: null, today: false, item: p } : Object.assign({}, tasks.find((x) => x.id === p.id), { item: p })).filter((x) => x.id);
  const own = "day:" + on; if (on !== today || (next || {})[own]) return live(own);
  const old = Object.keys(next || {}).filter((k) => /^day:/.test(k) && k.slice(4) < today && k.slice(4) >= plus(today, -7)).sort().reverse();
  for (const k of old) { const l = live(k); if (l.length) return l; }
  return [];
}

export function build({ docs, state = {}, cmds = [], cal, now, today }) {
  const tasks = openTasks({ docs, cmds, today }), next = state.next || {}, mo = docs.morning || {}, R = docs.rules || {}, tomorrow = plus(today, 1);
  const slim = (x, set) => !x ? null : Object.assign({ id: x.id, t: cut(x.t, 70), k: x.k, due: x.due }, set ? { set: true } : {});
  const days = [today, tomorrow].map((on) => ({ on, l: dayList(next, on, today, tasks) })), first = days[0].l, rankOf = (x) => first.findIndex((y) => y.id === x.id);
  // Today's priorities lead their area and the to-do list. Then late, due today, in Today, then what the areas have next.
  const areas = {};
  for (const k of Object.keys(AREAS)) areas[k] = first.filter((x) => x.k === k).map((x) => slim(x, true)).concat(tasks.filter((x) => x.k === k && rankOf(x) < 0).map((x) => slim(x))).slice(0, 6);
  const seen = new Set(), todo = [], take = (x) => { if (x && !seen.has(x.id)) { seen.add(x.id); todo.push(x); } };
  first.forEach((x) => take(slim(x, true))); const urgent = tasks.filter((x) => x.r <= 3); urgent.slice(0, 9).forEach((x) => take(slim(x)));
  Object.keys(AREAS).forEach((k) => { if (k !== "personal" && areas[k][0]) take(areas[k][0]); });
  const events = (on) => { const s = new Set(); return ((cal && cal.events) || []).filter((e) => e.date === on && !e.allDay && e.start).map((e) => ({ a: mins(e.start), t: cut(clean(e.title), 50) })).filter((e) => !s.has(e.a + e.t) && s.add(e.a + e.t)).sort((a, b) => a.a - b.a).slice(0, 5); };
  const rd = mo.reading || {}, dv = rd.devotional || {};
  return {
    at: now, today,
    reading: mo.date === today && dv.title ? { t: cut(title(clean(dv.title).replace(/^[“"]|[”"]$/g, "")), 60), ref: cut(String(dv.reference || ""), 40), pray: (rd.prayer || []).length } : null,
    evenings: Object.fromEntries(Object.entries(R.evenings || {}).map(([d, v]) => [d, v[0]])),
    areas, todo: todo.slice(0, 12), left: urgent.length,
    days: days.map(({ on, l }) => ({ on, top: l.length ? slim(l[0], true) : null, tops: l.map((x) => slim(x, true)), events: events(on), due: tasks.filter((x) => x.due === on).length })),
  };
}
