// Jarvis <-> Apple Reminders sync. Runs on the Mac Mini every 2 minutes (LaunchAgent).
// Usage: osascript -l JavaScript reminders-sync.js
// Reads its token from ~/Library/Application Support/Jarvis/token
ObjC.import("Foundation");
var LIST = "Chores";
var URL = "https://opgpxgvyacsyjdrdcoev.supabase.co/rest/v1/rpc/";
var KEY = "sb_publishable_K9Bwe2z2rRG5FBGeP9Q8YQ_-0aaoKhG";
var DIR = $.NSHomeDirectory().js + "/Library/Application Support/Jarvis";

var sys = Application.currentApplication();
sys.includeStandardAdditions = true;

function readFile(p) { var s = $.NSString.stringWithContentsOfFileEncodingError(p, $.NSUTF8StringEncoding, null); return s.isNil() ? "" : s.js; }
function writeFile(p, text) { $(text).writeToFileAtomicallyEncodingError(p, true, $.NSUTF8StringEncoding, null); }
function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }

function rpc(name, args) {
  var body = DIR + "/body.json";
  writeFile(body, JSON.stringify(args));
  var out = sys.doShellScript("/usr/bin/curl -sS --max-time 30 -X POST " + q(URL + name) +
    " -H " + q("apikey: " + KEY) + " -H " + q("Authorization: Bearer " + KEY) +
    " -H 'Content-Type: application/json' --data-binary @" + q(body) + " -w '\\n%{http_code}'");
  var lines = out.split(/\r?\n|\r/), code = lines.pop(), text = lines.join("\n");
  if (code !== "200" && code !== "204") throw new Error(name + " failed: HTTP " + code + " " + text);
  return text ? JSON.parse(text) : null;
}

function run() {
  var token = readFile(DIR + "/token").trim();
  if (!token) throw new Error("No token in " + DIR + "/token");

  var R = Application("Reminders");
  var matches = R.lists.whose({ name: LIST });
  if (!matches.length) throw new Error('No Reminders list named "' + LIST + '"');
  var lst = matches[0];

  // Bulk reads are much faster than one call per reminder.
  var rs = lst.reminders;
  var ids = rs.id(), names = rs.name(), done = rs.completed(), doneAt = rs.completionDate();
  var cutoff = Date.now() - 2 * 864e5, items = [];
  for (var i = 0; i < ids.length; i++) {
    if (done[i] && !(doneAt[i] && doneAt[i].getTime() > cutoff)) continue;
    items.push({ id: ids[i], title: names[i], done: !!done[i], done_at: done[i] && doneAt[i] ? doneAt[i].toISOString() : null });
  }

  var res = rpc("jarvis_reminders_sync", { p_token: token, p_items: items });

  (res.update || []).forEach(function (u) {
    try { lst.reminders.byId(u.ext_id).completed = !!u.done; } catch (e) { /* already gone */ }
  });

  var links = [];
  (res.create || []).forEach(function (c) {
    var r = R.Reminder({ name: c.title });
    lst.reminders.push(r);
    if (c.done) r.completed = true;
    links.push({ jid: c.jid, ext_id: r.id() });
  });
  if (links.length) rpc("jarvis_reminders_link", { p_token: token, p_links: links });

  return "ok: " + items.length + " reminders, " + (res.update || []).length + " updated, " + links.length + " created";
}
