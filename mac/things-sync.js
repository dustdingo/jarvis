// Daily briefing <-> Things sync. Runs on the Mac that has Things, every 2 minutes (LaunchAgent).
// Usage: osascript -l JavaScript things-sync.js
// Sends the open tasks, and makes the changes tapped on the page: check off, reopen, add, set a deadline. It never deletes.
// Settings are in ~/Library/Application Support/Jarvis Briefing/config.json: { token, vault }
ObjC.import("Foundation");
var URL = "https://opgpxgvyacsyjdrdcoev.supabase.co/rest/v1/rpc/brief_mac";
var KEY = "sb_publishable_K9Bwe2z2rRG5FBGeP9Q8YQ_-0aaoKhG";
var DIR = $.NSHomeDirectory().js + "/Library/Application Support/Jarvis Briefing";
var AREAS = { sps: /storytell/i, seacoast: /seacoast/i, teaching: /teach/i, freelance: /freelance/i, writing: /writing/i, speaking: /speaking/i, personal: /personal/i };

var sys = Application.currentApplication();
sys.includeStandardAdditions = true;
function readFile(p) { var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null); return s.isNil() ? "" : s.js; }
function writeFile(p, text) { $(text).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null); }
function readJSON(p, or) { try { return JSON.parse(readFile(p)); } catch (e) { return or; } }
function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
function pad(n) { return (n < 10 ? "0" : "") + n; }
function day(d) { return d ? d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) : null; }

function send(token, docs, results) {
  var body = DIR + "/body.json";
  writeFile(body, JSON.stringify({ p_token: token, p_docs: docs, p_results: results }));
  var out = sys.doShellScript("/usr/bin/curl -sS --max-time 60 -X POST " + q(URL) + " -H " + q("apikey: " + KEY) + " -H 'Content-Type: application/json' --data-binary @" + q(body) + " -w '\\n%{http_code}'");
  var lines = out.split(/\r?\n|\r/), code = lines.pop(), text = lines.join("\n");
  if (code !== "200") throw new Error("sync failed: HTTP " + code + " " + text);
  return JSON.parse(text) || [];
}

/* ---------- reading Things ---------- */
var T;
function ids(list) { try { return T.lists.byName(list).toDos.id(); } catch (e) { return []; } }
function flag(a) { var o = {}; a.forEach(function (x) { o[x] = true; }); return o; }
function snapshot(st) {
  var inToday = flag(ids("Today")), someday = flag(ids("Someday")), trash = flag(ids("Trash")), projects = [], isProject = {}, tasks = [], had = {};
  function take(from, project, area) {
    var i, id = from.toDos.id(), n = from.toDos.name(), d = from.toDos.dueDate(), s = from.toDos.status();
    if (n.length !== id.length || d.length !== id.length || s.length !== id.length) throw new Error("Things changed while it was being read");
    for (i = 0; i < id.length; i++) {
      if (s[i] !== "open" || had[id[i]] || isProject[id[i]] || trash[id[i]] || !n[i]) continue;
      had[id[i]] = true; var o = { id: id[i], n: n[i] };
      if (project) o.p = project; if (area) o.a = area; if (d[i]) o.d = day(d[i]); if (inToday[id[i]]) o.t = true; if (someday[id[i]]) o.s = true;
      tasks.push(o);
    }
  }
  var P = T.projects, pid = P.id(), pn = P.name(), ps = P.status(), i;
  for (i = 0; i < pid.length; i++) { isProject[pid[i]] = true; if (ps[i] !== "open" || trash[pid[i]]) continue; var a = ""; try { a = T.projects.byId(pid[i]).area().name(); } catch (e) { /* no area */ } projects.push({ id: pid[i], n: pn[i], a: a, s: !!someday[pid[i]] }); }
  projects.forEach(function (p) { take(T.projects.byId(p.id), p.id, p.a); });
  T.areas.name().forEach(function (n, i) { take(T.areas[i], null, n); });
  take(T.lists.byName("Inbox"), null, "");

  // what was finished in the last 30 days, looked up once each
  var since = new Date(Date.now() - 30 * 864e5), old = st.done || {}, keep = {};
  if (!st.doneRead || Date.now() - st.doneRead > 10 * 6e4) {
    try {
      var L = T.lists.byName("Logbook").toDos.whose({ completionDate: { _greaterThan: since } }), li = L.id(), ln = L.name(), lc = L.completionDate();
      for (i = 0; i < li.length; i++) {
        var o = old[li[i]]; if (!o) { o = { n: ln[i], at: day(lc[i]) }; var x = T.toDos.byId(li[i]);
          try { var pr = x.project(); o.p = pr.name(); try { o.a = pr.area().name(); } catch (e) { /* none */ } } catch (e) { try { o.a = x.area().name(); } catch (e2) { /* loose */ } } }
        keep[li[i]] = o;
      }
      st.done = keep; st.doneRead = Date.now(); st.doneFrom = day(since);
    } catch (e) { console.log("Logbook not read: " + e.message); }
  }
  return { projects: projects, tasks: tasks, done: Object.keys(st.done || {}).map(function (k) { return st.done[k]; }), doneFrom: st.doneFrom || null };
}

/* ---------- making changes. AppleScript, as documented by Things, with the text passed as arguments ---------- */
var FIND = 'on pick(i, n)\n tell application "Things3"\n  if i does not start with "seed:" then return to do id i\n  set m to (to dos whose name is n and status is open)\n  if (count of m) is not 1 then error "found " & (count of m) & " open to-dos with that name"\n  return item 1 of m\n end tell\nend pick\n';
var SCRIPTS = {
  complete: FIND + 'on run argv\n set t to my pick(item 1 of argv, item 2 of argv)\n tell application "Things3" to set status of t to completed\nend run',
  reopen: 'on run argv\n tell application "Things3"\n  if item 1 of argv does not start with "seed:" then\n   set t to to do id (item 1 of argv)\n  else\n   set m to (to dos of list "Logbook" whose name is (item 2 of argv) and completion date > ((current date) - 3 * days))\n   if (count of m) is not 1 then error "found " & (count of m) & " finished to-dos with that name"\n   set t to item 1 of m\n  end if\n  set status of t to open\n end tell\nend run',
  add: 'on run argv\n tell application "Things3"\n  set t to make new to do with properties {name:item 1 of argv, notes:item 2 of argv}\n  if item 3 of argv is not "" then set area of t to area (item 3 of argv)\n end tell\nend run',
  date: FIND + 'on run argv\n set t to my pick(item 1 of argv, item 2 of argv)\n set d to current date\n set time of d to 0\n set day of d to 1\n set year of d to (item 3 of argv) as integer\n set month of d to (item 4 of argv) as integer\n set day of d to (item 5 of argv) as integer\n tell application "Things3" to set due date of t to d\nend run'
};
function change(c) {
  var p = c.p || {}, a;
  if (c.kind === "add") { var ar = T.areas.name().filter(function (n) { return AREAS[p.k] && AREAS[p.k].test(n); }); a = [String(p.title || "").replace(/^[\s-]+/, ""), p.notes || "", ar[0] || ""]; }
  else if (c.kind === "date") { if (!/^\d{4}-\d\d-\d\d$/.test(p.due || "")) throw new Error("no date given"); a = [p.id, p.name].concat(p.due.split("-")); }
  else a = [p.id, p.name];
  if (!SCRIPTS[c.kind] || !a[0]) throw new Error("not a change this script makes");
  sys.doShellScript("/usr/bin/osascript -e " + q(SCRIPTS[c.kind]) + " " + a.map(function (x) { return q(x == null ? "" : x); }).join(" "));
}

/* ---------- the morning briefing, health and hours, from the vault when macOS allows it ---------- */
function files(cfg, st) {
  var docs = {}, v = cfg.vault;
  function add(key, text, parse) { if (!text) return; try { var o = parse(text), s = JSON.stringify(o); if (o && st["h_" + key] !== s.length + ":" + hash(s)) { docs[key] = o; st["n_" + key] = s.length + ":" + hash(s); } } catch (e) { console.log(key + " not read: " + e.message); } }
  var m = v ? readFile(v + "/Briefings/Site/briefing-data.json") : "";
  add("morning", m, JSON.parse);
  if (v) {
    add("health", readFile(v + "/Briefings/Data/health-daily.json"), JSON.parse);
    add("time", readFile(v + "/Resources/toggl-summary.md"), function (t) {
      var part = t.split(/## Weekly totals/)[1]; if (!part) return null; part = part.split(/\n## /)[0]; var w = {}, r, re = /\| (\d{4})-(\d\d)-(\d\d) \| ([^|]+) \| ([\d.]+)h/g, M = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
      while ((r = re.exec(part))) { var n = r[4], k = /storytell/i.test(n) ? "sps" : /seacoast/i.test(n) ? "seacoast" : /csu|moody|teach/i.test(n) ? "teaching" : /acep|freelance/i.test(n) ? "freelance" : /writing/i.test(n) ? "writing" : /speaking/i.test(n) ? "speaking" : "personal", d = r[1] + r[2] + r[3];
        w[d] = w[d] || [M[+r[2] - 1] + " " + +r[3], {}]; w[d][1][k] = Math.round(((w[d][1][k] || 0) + +r[5]) * 10) / 10; }
      var ks = Object.keys(w).sort().slice(-6); return ks.length ? { weeks: ks.map(function (k) { return w[k]; }) } : null; });
  }
  return docs;
}
function hash(s) { var h = 0, i; for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

function run() {
  var cfg = readJSON(DIR + "/config.json", {}); if (!cfg.token) throw new Error("No token in " + DIR + "/config.json");
  var stFile = DIR + "/state.json", st = readJSON(stFile, {}); T = Application("Things3");
  function save() { writeFile(stFile, JSON.stringify(st)); }
  function docs() {
    var d = files(cfg, st), s = snapshot(st), h = hash(JSON.stringify(s));
    if (h !== st.h_things || Date.now() - (st.sent || 0) > 20 * 6e4) { s.at = new Date().toISOString(); d.things = s; st.n_things = h; }
    return d;
  }
  function push() {
    var d = docs(), r = st.results || [], todo = send(cfg.token, d, r);
    Object.keys(d).forEach(function (k) { st["h_" + k] = st["n_" + k]; }); if (d.things) st.sent = Date.now();
    st.results = []; save(); return todo;
  }
  // Results are written down before anything else happens, so a dropped connection never makes a change twice.
  var todo = push(), ok = 0, bad = 0;
  st.results = [];
  todo.forEach(function (c) {
    var r = { id: c.id, ok: true }; try { change(c); ok++; } catch (e) { r.ok = false; r.error = String(e.message).slice(0, 250); bad++; console.log(c.kind + " failed: " + r.error); }
    r.at = new Date().toISOString(); st.results.push(r); save();
  });
  if (todo.length) { st.doneRead = 0; push(); }
  return new Date().toLocaleString() + " ok: " + ok + " changes made" + (bad ? ", " + bad + " failed" : "");
}
