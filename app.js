/* Jarvis: Erickson family command center.
   One page, two shapes (tablet landscape and phone). Data comes from the Chore Royale Supabase
   project through code-checked functions; weather comes straight from Open-Meteo. */
(function () {
  "use strict";
  var CFG = window.JARVIS_CONFIG;
  var TZ = "America/New_York";
  var CODE_KEY = "cc_code"; // shared with Chore Royale (same site), so one family code unlocks both
  var KID_COLOR = { Zelda: "var(--zelda)", Lily: "var(--lily)", Titus: "var(--titus)" };
  var WHO_COLOR = { adam: "var(--adam)", hannah: "var(--hannah)" };
  var KID_IMG = { Zelda: "img/zelda.jpg", Lily: "img/lily.jpg", Titus: "img/titus.jpg" };
  var TABS = [["today", "Today"], ["hannah", "Hannah"], ["adam", "Adam"], ["chores", "Chores"], ["declutter", "Declutter"]];
  var MENU = [["added", "Just added"], ["plan", "Plan"]]; // behind the menu button, so they aren't top of mind
  function isTab(name) { return TABS.concat(MENU).some(function (t) { return t[0] === name; }); }
  var SUBTABS = [["lunch", "Meals and coming up"], ["lists", "Add by hand"]];

  var S = {
    code: localStorage.getItem(CODE_KEY) || "",
    tab: (location.hash || "#today").slice(1),
    data: null, cal: null, wx: null,
    dayOffset: { adam: 0, hannah: 0 },
    pending: {}, gateErr: "", calErr: "", wxErr: "",
    noteDraft: { forget: { wds: [] }, after: { wds: [] } },
    sub: "lunch", lunchEdit: null, lunchEditUntil: 0,
    photos: [], photoAt: 0,
    board: null, hidden: {}, undo: null, dataAt: 0, calAt: 0, wxAt: 0, dataErr: false
  };
  if (S.tab === "lunch" || S.tab === "lists") { S.sub = S.tab; S.tab = "plan"; }
  if (!isTab(S.tab)) S.tab = "today";

  // ---------- helpers ----------
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "text") el.textContent = v;
      else if (k === "cls") el.className = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  function parts(d) {
    var o = {};
    new Intl.DateTimeFormat("en-US", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" })
      .formatToParts(d).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  function ymd(d) { var p = parts(d); return p.year + "-" + p.month + "-" + p.day; }
  function today() { return ymd(new Date()); }
  function addDays(s, n) { var d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function dow(s) { return new Date(s + "T12:00:00Z").getUTCDay(); } // 0 Sun .. 6 Sat
  function isoDow(s) { var d = dow(s); return d === 0 ? 7 : d; }
  function nowHM() { var p = parts(new Date()); return p.hour + ":" + p.minute; }
  var DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function longDate(s) { var d = new Date(s + "T12:00:00Z"); return DAYS[d.getUTCDay()] + ", " + MONTHS[d.getUTCMonth()] + " " + d.getUTCDate(); }
  function shortDate(s) { var d = new Date(s + "T12:00:00Z"); return DAYS[d.getUTCDay()].slice(0, 3) + " " + (d.getUTCMonth() + 1) + "/" + d.getUTCDate(); }
  function hm12(t) { if (!t) return ""; var a = t.split(":"), H = +a[0], m = a[1]; return ((H + 11) % 12 + 1) + ":" + m + (H < 12 ? " AM" : " PM"); }
  function dayLabel(s) { var t = today(); return s === t ? "Today" : s === addDays(t, 1) ? "Tomorrow" : longDate(s); }

  // ---------- data ----------
  function rpc(name, args) {
    return fetch(CFG.url + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: { apikey: CFG.key, "Content-Type": "application/json" },
      body: JSON.stringify(args || {})
    }).then(function (r) {
      return r.text().then(function (t) {
        var j = t ? JSON.parse(t) : null;
        if (!r.ok) { var e = new Error((j && j.message) || ("HTTP " + r.status)); throw e; }
        return j;
      });
    });
  }
  // Anything just removed stays hidden while its Undo is still on screen.
  function dropHidden(d) {
    ["items", "notes", "food", "countdowns"].forEach(function (k) { d[k] = (d[k] || []).filter(function (x) { return !S.hidden[x.id]; }); });
    return d;
  }
  function lockOut() { localStorage.removeItem(CODE_KEY); S.code = ""; S.data = null; render(); }
  function loadData() {
    if (!S.code) return Promise.resolve();
    var t = today();
    return rpc("jarvis_get", { p_code: S.code, p_from: addDays(t, -1), p_to: addDays(t, 45) })
      .then(function (d) { S.data = dropHidden(d); S.dataAt = Date.now(); S.dataErr = false; render(); })
      .catch(function (e) { if (/locked/.test(e.message)) lockOut(); else { S.dataErr = true; render(); } });
  }
  // Chore Royale's board (same database, same family code), for the red "chores left" badges.
  function loadBoard() {
    if (!S.code) return Promise.resolve();
    return rpc("get_board", { p_code: S.code, p_since: today() }).then(function (b) { S.board = b; render(); }).catch(function () {});
  }
  // Rooms on the declutter list for the coming days (the /declutter/ page), for one line in Coming up and The week ahead.
  function loadDeclutter() {
    if (!S.code) return Promise.resolve();
    var t = today();
    return rpc("declutter_ahead", { p_code: S.code, p_from: addDays(t, 1), p_to: addDays(t, 7) }).then(function (d) { S.declutter = d || {}; render(); }).catch(function () {});
  }
  function declutterText(day) { var r = (S.declutter || {})[day]; return r && r.length ? "Declutter: " + r.join(", ") : ""; }
  function loadCal() {
    if (!S.code) return Promise.resolve();
    return fetch(CFG.url + "/functions/v1/jarvis-cal", {
      method: "POST",
      headers: { apikey: CFG.key, "Content-Type": "application/json" },
      body: JSON.stringify({ code: S.code })
    }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (c) { S.cal = c; S.calErr = ""; S.calAt = Date.now(); render(); })
      .catch(function () { S.calErr = "Calendars not reachable right now."; render(); });
  }
  function loadPhotos() {
    if (!S.code) return Promise.resolve();
    return rpc("jarvis_photos", { p_code: S.code, p_n: 20 }).then(function (p) { S.photos = p || []; S.photoAt = 0; render(); }).catch(function () {});
  }
  var WX = { 0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog", 51: "Light drizzle", 53: "Drizzle", 55: "Heavy drizzle",
    56: "Freezing drizzle", 57: "Freezing drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain", 66: "Freezing rain", 67: "Freezing rain",
    71: "Light snow", 73: "Snow", 75: "Heavy snow", 77: "Snow grains", 80: "Showers", 81: "Showers", 82: "Heavy showers", 85: "Snow showers", 86: "Snow showers",
    95: "Thunderstorms", 96: "Thunderstorms with hail", 99: "Thunderstorms with hail" };
  function loadWx() {
    var u = "https://api.open-meteo.com/v1/forecast?latitude=" + CFG.lat + "&longitude=" + CFG.lon +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code" +
      "&hourly=precipitation_probability,temperature_2m" +
      "&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code" +
      "&temperature_unit=fahrenheit&timezone=America%2FNew_York&forecast_days=2";
    return fetch(u).then(function (r) { return r.json(); })
      .then(function (w) { S.wx = w; S.wxErr = ""; S.wxAt = Date.now(); render(); })
      .catch(function () { S.wxErr = "Weather not reachable right now."; if (Date.now() - S.wxAt > 2 * 3600000) S.wx = null; render(); });
  }
  // Short and plain, for reading across the room: "Cloudy. Rain after 3." / "Sunny. No rain."
  var WXS = { 0: "Sunny", 1: "Sunny", 2: "Partly cloudy", 3: "Cloudy", 45: "Foggy", 48: "Foggy" };
  function wxSummary(w) {
    var d = w.daily, hr = w.hourly, t = today(), nowH = +nowHM().slice(0, 2);
    var code = d.weather_code[0], sky = WXS[code] || (code >= 95 ? "Storms" : code >= 71 && code <= 86 && code !== 80 && code !== 81 && code !== 82 ? "Snow" : "Rainy");
    var rainAt = null;
    for (var i = 0; i < hr.time.length; i++) {
      if (hr.time[i].slice(0, 10) !== t) continue;
      var H = +hr.time[i].slice(11, 13);
      if (H < nowH || H > 21) continue;
      if (hr.precipitation_probability[i] >= 50) { rainAt = H; break; }
    }
    if (rainAt == null) return sky + ". No rain.";
    if (rainAt <= nowH) return sky + ". Rain now.";
    return sky + ". Rain after " + (((rainAt + 11) % 12) + 1) + (rainAt < 12 ? " AM." : ".");
  }

  // ---------- actions ----------
  function setLunch(day, kid, choice) {
    var d = S.data; if (!d) return;
    d.lunch = d.lunch.filter(function (l) { return !(l.day === day && l.kid_id === kid); });
    if (choice === "buy") d.lunch.push({ day: day, kid_id: kid, choice: "buy" });
    render();
    rpc("jarvis_set_lunch", { p_code: S.code, p_day: day, p_kid: kid, p_choice: choice }).catch(loadData);
  }
  function isBuying(day, kid) { return !!(S.data && S.data.lunch.some(function (l) { return l.day === day && l.kid_id === kid && l.choice === "buy"; })); }
  function addItem(list, input) {
    var v = input.value.trim(); if (!v) return;
    input.value = "";
    rpc("jarvis_item_add", { p_code: S.code, p_list: list, p_title: v }).then(loadData, loadData);
  }
  function toggleItem(it) { it.done = !it.done; render(); rpc("jarvis_item_set", { p_code: S.code, p_id: it.id, p_done: it.done }).then(loadData, loadData); }
  // ---------- undo ----------
  // A removal only reaches the database once its Undo has been on screen for 10 seconds.
  function showUndo(text, back, commit) {
    commitUndo();
    var u = S.undo = { back: back, commit: commit };
    u.timer = setTimeout(function () { if (S.undo === u) commitUndo(); }, 10000);
    var bar = document.getElementById("undo");
    bar.innerHTML = "";
    bar.appendChild(h("span", { text: text }));
    bar.appendChild(h("button", { text: "Undo", onclick: function () { clearTimeout(u.timer); S.undo = null; bar.hidden = true; back(); } }));
    bar.hidden = false;
  }
  function commitUndo() {
    var u = S.undo; if (!u) return;
    clearTimeout(u.timer); S.undo = null; document.getElementById("undo").hidden = true;
    if (u.commit) u.commit();
  }
  function removeWithUndo(x, name, fn) {
    S.hidden[x.id] = true; dropHidden(S.data); render();
    var done = function () { delete S.hidden[x.id]; return loadData(); };
    showUndo("Removed \u201c" + name + "\u201d", done, function () { rpc(fn, { p_code: S.code, p_id: x.id }).then(done, done); });
  }
  // Every remove button takes two taps: the first turns it into a red "Remove?", which goes back to normal after 5 seconds.
  function xButton(x, remove, cls, label) {
    var btn = h("button", { onclick: function () {
      var asked = S.confirm && S.confirm.id === x.id ? Date.now() - S.confirm.at : 0;
      if (asked && asked < 400) return; // a double tap doesn't count as a yes
      if (!asked) {
        S.confirm = { id: x.id, at: Date.now() }; paint();
        [].forEach.call(document.querySelectorAll("button.sure"), function (b) { if (b !== btn) b.paint(); });
        setTimeout(function () {
          if (S.confirm && S.confirm.id === x.id && Date.now() - S.confirm.at >= 4900) S.confirm = null;
          [].forEach.call(document.querySelectorAll("button.sure"), function (b) { b.paint(); });
        }, 5000);
        return;
      }
      S.confirm = null; paint();
      // Hide the row directly too: the page doesn't redraw while a form on it is half filled in.
      var row = btn.closest(".item") || btn; row.hidden = true;
      remove(x);
      var u = S.undo, back = u.back; u.back = function () { row.hidden = false; back(); };
    } });
    function paint() {
      var sure = !!S.confirm && S.confirm.id === x.id;
      btn.className = (cls || "x") + (sure ? " sure" : "");
      btn.textContent = sure ? "Remove?" : label || "\u00d7";
      btn.setAttribute("aria-label", (sure ? "Tap again to remove " : "Remove ") + (x.title || x.food));
    }
    btn.paint = paint; paint();
    return btn;
  }
  function removeItem(it) { removeWithUndo(it, it.title, "jarvis_item_remove"); }
  function finishItem(it) { toggleItem(it); showUndo("Done: " + it.title, function () { toggleItem(it); }); }
  function addCountdown(tIn, dIn) {
    var t = tIn.value.trim(), d = dIn.value; if (!t || !d) return;
    tIn.value = ""; dIn.value = "";
    rpc("jarvis_countdown_add", { p_code: S.code, p_title: t, p_day: d }).then(loadData, loadData);
  }
  function addNote(kind, d) {
    var title = d.title.value.trim(); if (!title) return;
    var day = d.date.value || null, wds = d.wds.slice().sort();
    if (!day && !wds.length) { d.msg.textContent = "Pick days of the week or a date."; return; }
    var args = { p_code: S.code, p_kind: kind, p_kid: d.kid.value, p_title: title, p_day: day, p_weekdays: day ? null : wds, p_at: d.at ? d.at.value : "" };
    S.noteDraft[kind] = { wds: [] }; d.title.value = ""; d.date.value = ""; if (d.at) d.at.value = "";
    rpc("jarvis_note_add", args).then(loadData, loadData);
  }
  function removeNote(n) { removeWithUndo(n, n.title, "jarvis_note_remove"); }
  function removeCountdown(c) { removeWithUndo(c, c.title, "jarvis_countdown_remove"); }

  // ---------- calendar helpers ----------
  function feed(name) { return (S.cal && S.cal[name]) || { status: "loading", events: [] }; }
  // Events added through Claude, Alexa or by hand count as family events, so they show everywhere a calendar event does.
  function addedEvents(day) {
    var kids = (S.data && S.data.kids) || [];
    return ((S.data && S.data.notes) || []).filter(function (n) { return n.kind === "event" && n.day && day >= n.day && day <= (n.end_day || n.day); }).map(function (n) {
      var k = kids.filter(function (x) { return x.id === n.kid_id; })[0];
      return { date: day, start: n.at, end: null, allDay: !n.at, title: (k && n.title.indexOf(k.name) < 0 ? k.name + ": " : "") + n.title, location: "", note: n };
    });
  }
  function byTime(a, b) { return (a.allDay ? "00:00" : a.start).localeCompare(b.allDay ? "00:00" : b.start); }
  function eventsOn(name, day) {
    var off = skippedTopics(day);
    var list = feed(name).events.filter(function (e) { return e.date === day && !off.some(function (re) { return re.test(e.title); }); });
    return name === "family" ? list.concat(addedEvents(day)).sort(byTime) : list;
  }
  // One event on two calendars (both parents put "Ice skating" on theirs) becomes one entry.
  // Same event: same title, ignoring capitals and punctuation, at times that overlap. list and result: [{ e, who }].
  function sameTitle(t) { return t.toLowerCase().replace(/['\u2018\u2019]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim() || t; }
  function overlaps(a, b) {
    if (a.allDay || b.allDay || a.start === b.start) return true;
    return a.start < b.start ? (a.end || a.start) > b.start : (b.end || b.start) > a.start;
  }
  function mergeShared(list) {
    var out = [];
    list.forEach(function (x) {
      var m = out.filter(function (y) {
        if (sameTitle(y.e.title) !== sameTitle(x.e.title)) return false;
        // On one calendar, the same title at another time is a second event.
        return y.from.indexOf(x.who) >= 0 ? y.e.allDay === x.e.allDay && y.e.start === x.e.start : overlaps(y.e, x.e);
      })[0];
      if (!m) { out.push({ e: x.e, who: x.who, from: [x.who] }); return; }
      if (m.from.indexOf(x.who) < 0) m.from.push(x.who);
      if (m.who === "adam" && x.who === "hannah") m.who = "both";
      var keep = betterTime(x.e, m.e) ? x.e : m.e, other = keep === x.e ? m.e : x.e;
      m.e = keep.location || !other.location ? keep : Object.assign({}, keep, { location: other.location });
    });
    return out;
  }
  // Which copy's time to show: a set time beats all day, then the earlier start, but a start before 5 AM
  // is taken as a slip (1 AM for 1 PM) when the other copy has a daytime one.
  function betterTime(a, b) {
    if (a.allDay || b.allDay) return !a.allDay;
    var an = a.start < "05:00", bn = b.start < "05:00";
    return an !== bn ? bn : a.start < b.start;
  }
  // Weekly plans (violin on Tuesdays) meet the calendars by topic, the first real word of the title.
  function topicRe(n) {
    if (!n.weekdays || PICKUP.test(n.title)) return null;
    var w = n.title.toLowerCase().match(/[a-z]{4,}/);
    return w ? new RegExp("\\b" + w[0] + "\\b", "i") : null;
  }
  // "No violin this Tuesday" hides the calendar's violin too, not only the weekly plan.
  function skippedTopics(day) {
    return ((S.data && S.data.notes) || []).filter(function (n) { return n.kind === "after" && (n.skip_days || []).indexOf(day) >= 0; }).map(topicRe).filter(Boolean);
  }
  // A weekly plan on one day: gone when the calendar already shows it for that kid or school is out,
  // and marked "usually" when both parents' calendars are in and neither has it.
  function weeklyOn(n, day) {
    var re = topicRe(n), kid = ((S.data && S.data.kids) || []).filter(function (k) { return k.id === n.kid_id; })[0];
    if (!re) return schoolDay(day) ? n : null;
    var hits = [];
    ["kids", "family", "hannah", "adam"].forEach(function (f) { hits = hits.concat(feed(f).events.filter(function (e) { return e.date === day && !e.allDay && re.test(e.title); })); });
    if (kid && hits.some(function (e) { return new RegExp("\\b" + kid.name + "\\b", "i").test(e.title) && !isPickup(e.title); })) return null;
    if (hits.length && (schoolDay(day) || hits.some(function (e) { return !isPickup(e.title); }))) return n;
    if (!schoolDay(day)) return null; // a weekly club pickup left on the calendar during a break doesn't count
    var known = feed("adam").status === "ok" && feed("hannah").status === "ok" && day <= addDays(today(), 7);
    return known ? Object.assign({}, n, { usual: true }) : n;
  }
  // One parent's day: their own calendar plus everything shared.
  function personEvents(name, day) {
    var seen = {};
    return eventsOn(name, day).concat(eventsOn("family", day)).filter(function (e) {
      if (SPECIAL.test(e.title) && e.allDay || isPickup(e.title)) return false;
      var key = e.title.toLowerCase() + (e.start || ""); if (seen[key]) return false; return (seen[key] = 1);
    }).sort(byTime);
  }
  // Special days (PJ day, spirit day, church dress-up): an all-day event on the family or kids calendar
  // titled "Special: ...", "Dress: ..." or "Spirit: ...". Nothing shows when there isn't one.
  var SPECIAL = /^(special|dress|spirit)( day)?\s*:\s*/i;
  function dressDay(day) {
    var hit = eventsOn("family", day).concat(eventsOn("kids", day)).filter(function (e) { return e.allDay && SPECIAL.test(e.title); });
    var out = hit.map(function (e) { return e.title.replace(SPECIAL, ""); });
    var kids = (S.data && S.data.kids) || [];
    notesFor("special", day, null).forEach(function (n) { out.push(n.title); });
    kids.forEach(function (k) { notesFor("special", day, k.id).forEach(function (n) { out.push(k.name + ": " + n.title); }); });
    return out;
  }
  function hairUp(kid, day) { return schoolDay(day) && (kid.hair_up_days || []).indexOf(isoDow(day)) >= 0; }
  // "Don't forget" items and after-school plans: one date, or repeating weekdays. kidId null = everyone.
  function notesFor(kind, day, kidId) {
    return ((S.data && S.data.notes) || []).filter(function (n) {
      if (n.kind !== kind || (n.kid_id || null) !== (kidId || null)) return false;
      return n.day ? (day >= n.day && day <= (n.end_day || n.day)) : (n.weekdays || []).indexOf(isoDow(day)) >= 0 && (n.skip_days || []).indexOf(day) < 0;
    }).map(function (n) { return kind === "after" && !n.day ? weeklyOn(n, day) : n; }).filter(Boolean);
  }
  // Calendar events about one kid (any calendar, title mentions the kid's name), and pickups ("Pickup ...").
  var FEEDS_ALL = ["kids", "family", "hannah", "adam"];
  function calFor(day, test) {
    var out = [];
    FEEDS_ALL.forEach(function (f) {
      eventsOn(f, day).forEach(function (e) { if (!e.allDay && test(e)) out.push({ e: e, who: f }); });
    });
    return mergeShared(out).map(function (x) { return x.e; }).sort(function (a, b) { return a.start.localeCompare(b.start); });
  }
  var PICKUP = /^pick\s*-?\s*up\b/i;
  // A parent's own errand ("Pick up dry cleaning") is not a school pickup: the title has to name a kid,
  // say kids or school, or be written as "Pickup", "Pickup: Sarah" or "Pickup with Sarah".
  function isPickup(title) {
    if (!PICKUP.test(title)) return false;
    var rest = title.replace(PICKUP, "").trim();
    return !rest || /^([:(\-]|(by|with)\b)/i.test(rest) || /\b(kids?|girls|school)\b/i.test(rest) ||
      ((S.data && S.data.kids) || []).some(function (k) { return new RegExp("\\b" + k.name + "\\b", "i").test(rest); });
  }
  function kidEvents(day, kid) {
    var re = new RegExp("\\b" + kid.name + "\\b", "i");
    return calFor(day, function (e) { return !e.note && re.test(e.title) && !isPickup(e.title); });
  }
  function pickups(day) { return calFor(day, function (e) { return isPickup(e.title); }); }
  function evText(e, kid) {
    var t = e.title;
    if (kid) t = t.replace(new RegExp("^" + kid.name + "(\u2019s|'s)?\\s*[:\\-]?\\s*", "i"), "");
    return t + " " + hm12(e.start).replace(":00", "");
  }
  function afterLines(day, kid) {
    var id = kid ? kid.id : null;
    return notesFor("after", day, id).filter(function (n) { return !pickupWho(n.title); }).concat(kid ? notesFor("event", day, id) : []).map(noteText)
      .concat(kid ? kidEvents(day, kid).map(function (e) { return evText(e, kid); }) : pickups(day).filter(function (e) {
        // a pickup naming a kid shows as that kid's pickup time instead
        return !((S.data && S.data.kids) || []).some(function (k) { return new RegExp("\\b" + k.name + "\\b", "i").test(e.title); });
      }).map(function (e) { return evText(e); }));
  }
  // Who is picking up: "Pickup: Sarah", "Pickup Lily with Sarah", "Pickup Zelda (Sarah)".
  function pickupWho(title) {
    if (!PICKUP.test(title)) return "";
    var t = title.replace(PICKUP, "");
    ((S.data && S.data.kids) || []).forEach(function (k) { t = t.replace(new RegExp("\\b" + k.name + "\\b(\u2019s|'s)?", "ig"), ""); });
    t = t.replace(/[():,&-]/g, " ").replace(/^\s*((and|by|with|from|at)\s+)*/i, "").replace(/\s+/g, " ").trim();
    return /^\d|\b(club|early|late|school|time|today)\b/i.test(t) ? "" : t;
  }
  // Pickup for one kid. Time: a "Pickup <kid>" event, a half day, an after-school club, or the kid's usual time.
  function pickupFor(day, kid) {
    if (!schoolDay(day)) return null;
    var re = new RegExp("\\b" + kid.name + "\\b", "i"), half = (schoolInfo(day) || {}).kind === "half";
    var kidsRe = new RegExp("\\b(" + ((S.data && S.data.kids) || []).map(function (k) { return k.name; }).join("|") + ")\\b", "i");
    var evs = pickups(day).filter(function (e) { return re.test(e.title); });
    var notes = notesFor("after", day, kid.id).concat(notesFor("after", day, null));
    var who = evs.concat(notes, pickups(day).filter(function (e) { return !kidsRe.test(e.title); })).map(function (x) { return pickupWho(x.title); }).filter(Boolean)[0] || "";
    if (evs[0]) return { at: evs[0].start, why: /club/i.test(evs[0].title) ? "club" : "", who: who };
    // On a half day the weekly club is off, so only something set for that exact date counts.
    var n = notes.filter(function (x) { return x.at && (!half || x.day) && (PICKUP.test(x.title) || (x.kid_id && /club/i.test(x.title))); })[0];
    if (n) return { at: n.at, why: /club/i.test(n.title) ? "club" : "", who: who, usual: n.usual };
    if (half) return kid.half_pickup ? { at: kid.half_pickup, why: "half day", who: who } : null;
    var club = kidEvents(day, kid).filter(function (e) { return /club/i.test(e.title); })[0];
    if (club) return { at: club.end || club.start, why: "club", who: who };
    return kid.pickup ? { at: kid.pickup, why: "", who: who } : null;
  }
  function pickupText(p) { return p ? "Pickup " + hm12(p.at).replace(" PM", "").replace(" AM", "") + (p.who ? " with " + p.who : "") + (p.why ? " (" + p.why + (p.usual ? ", usually" : "") + ")" : "") : ""; }
  // Whose event is it: a kid named in the title, else the calendar it came from.
  function whoOf(e, feedName) {
    var kids = (S.data && S.data.kids) || [];
    var k = kids.filter(function (x) { return new RegExp("\\b" + x.name + "\\b", "i").test(e.title); })[0];
    if (k) return { name: k.name, color: KID_COLOR[k.name] };
    if (feedName === "both") return { name: "Adam and Hannah", color: "var(--everyone)" };
    if (WHO_COLOR[feedName]) return { name: feedName === "adam" ? "Adam" : "Hannah", color: WHO_COLOR[feedName] };
    return { name: "Everyone", color: "var(--everyone)" };
  }
  var LUNCHBOX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 8V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><rect x="2.5" y="8" width="19" height="12.5" rx="2.5"/><path d="M2.5 13.5h19M12 12v3"/></svg>';
  function lunchWord(day, kid) {
    var b = isBuying(day, kid.id), el = h("span", { cls: "lw" + (b ? " buy" : "") });
    if (!b) el.innerHTML = LUNCHBOX;
    el.appendChild(document.createTextNode(b ? "Buying" : "Packing"));
    return el;
  }
  // Chores a kid still has to do today. Shown from school pickup on (all day when there's no school).
  function choresLeft(kidId) {
    var b = S.board; if (!b || (schoolDay(today()) && nowHM() < ((schoolInfo(today()) || {}).kind === "half" ? "11:00" : "14:00"))) return 0;
    return b.chores.filter(function (c) {
      return (c.kid === "all" || c.kid === kidId) && !b.comps.some(function (x) { return x.day === today() && x.kid_id === kidId && x.chore_id === c.id && x.status !== "redo"; });
    }).length;
  }
  function countBadge(n, what) { return n ? h("span", { cls: "count", "aria-label": n + " " + what, text: String(n) }) : null; }
  function openKid(k) { S.tab = "kid:" + k.id; render(); window.scrollTo(0, 0); }
  // A kid's picture: tap it for their page. The red badge counts chores left today.
  function kidPic(k) {
    return h("button", { cls: "kpic", "aria-label": "Open " + k.name + "'s page", onclick: function () { openKid(k); } }, [h("img", { src: KID_IMG[k.name] || "", alt: "" }), countBadge(choresLeft(k.id), "chores left")]);
  }
  function isNew(n) { return !!n.source && Date.now() - Date.parse(n.created_at) < 864e5; }
  function noteText(n) { return n.title + (n.at ? " " + hm12(n.at).replace(":00", "") : "") + (n.usual ? " (usually)" : ""); }
  function inEvening() { var w = CFG.eveningWindow || ["19:00", "22:00"], now = nowHM(); return now >= w[0] && now < w[1]; }
  function inMorning() {
    var w = CFG.morningWindow || ["05:30", "08:00"], now = nowHM();
    return schoolDay(today()) && now >= w[0] && now < w[1];
  }
  function menuFor(kid, day) {
    if (!S.data || !kid.school) return null;
    var m = S.data.menu.filter(function (x) { return x.day === day && x.school === kid.school; })[0];
    return m ? m.items : null;
  }
  function schoolInfo(day) { return ((S.data && S.data.school) || []).filter(function (x) { return x.day === day; })[0] || null; }
  function schoolDay(day) { var d = dow(day), info = schoolInfo(day); return d >= 1 && d <= 5 && !(info && info.kind === "off"); }
  function mins(hm) { var a = hm.split(":"); return +a[0] * 60 + +a[1]; }

  // ---------- views ----------
  function card(title, body, extra) { return h("section", { cls: "card" + (extra ? " " + extra : "") }, [title ? h("h2", { text: title }) : null].concat(body)); }

  function hiLo(day) {
    var d = S.wx && S.wx.daily, i = d && d.time ? d.time.indexOf(day) : -1;
    return i < 0 ? "" : "High " + Math.round(d.temperature_2m_max[i]) + "\u00b0  Low " + Math.round(d.temperature_2m_min[i]) + "\u00b0";
  }
  function renderWx() {
    var el = document.getElementById("wx");
    el.innerHTML = "";
    if (!S.code) return;
    if (!S.wx) { el.appendChild(h("div", { cls: "wx-sum", text: S.wxErr || "" })); return; }
    var c = S.wx.current, hi = S.wx.daily.temperature_2m_max[0], drop = S.tab === "today" && inMorning() && dropoffText();
    el.className = hi < 65 ? "cold" : hi < 85 ? "warm" : "hot";
    el.appendChild(h("div", { cls: "wx-temp", text: Math.round(c.temperature_2m) + "\u00b0" }));
    el.appendChild(h("div", { cls: "wx-side" }, [
      h("div", { cls: "wx-sum", text: wxSummary(S.wx) }),
      h("div", { cls: "wx-hilo", text: hiLo(today()) }),
      drop ? h("div", { cls: "wx-drop", text: drop }) : null
    ]));
  }

  // The top of the family to-do list (the shared Reminders list). Tap the box when it's done.
  function todoCard() {
    if (!CFG.showTodos) return null;
    var items = ((S.data && S.data.items) || []).filter(function (x) { return x.list === "todo" && !x.done; });
    if (!items.length) return null;
    var body = items.slice(0, 3).map(function (it) {
      return h("div", { cls: "item" }, [h("button", { cls: "chk", "aria-label": "Mark done: " + it.title, onclick: function () { finishItem(it); } }), h("div", { cls: "tt", style: "flex:1", text: it.title })]);
    });
    if (items.length > 3) body.push(h("div", { cls: "more", "data-n": String(items.length - 3), text: "+" + (items.length - 3) + " more under Plan" }));
    return card("To-dos", body, "todo");
  }
  // Get Ready reminders for either parent, when the event is two days away or less.
  function readyCard() {
    var list = [];
    ["hannah", "adam"].forEach(function (p) { prepFor(p).forEach(function (x) { if (x.n <= 2 && list.length < 3) list.push({ p: p, x: x }); }); });
    if (!list.length) return null;
    return card("Get ready", list.map(function (o) { return prepRow(o.x, o.p); }), "ready");
  }
  function newTag() { return h("span", { cls: "newtag", text: "New" }); }

  function countdownCard() {
    var list = (S.data && S.data.countdowns) || [], t = today();
    var body = list.length ? list.slice(0, 5).map(function (c) {
      var n = Math.round((Date.parse(c.day) - Date.parse(t)) / 864e5);
      return h("div", { cls: "cd" }, [h("div", { cls: "cd-n", text: String(n) }), h("div", null, [h("div", { cls: "cd-t", text: c.title }), h("div", { cls: "cd-d", text: n === 0 ? "Today" : n === 1 ? "day to go" : "days to go" })])]);
    }) : [h("div", { cls: "empty", text: "No countdowns yet. Add one from the menu: Plan, then Add by hand." })];
    return card("Countdowns", body, "counts");
  }

  function eventRow(e, day) {
    var t = today(), now = nowHM(), cls = "ev";
    if (day === t && !e.allDay) { if (e.end && e.end <= now) cls += " past"; else if (e.start <= now) cls += " now"; }
    return h("div", { cls: cls }, [
      h("div", { cls: "t", text: e.allDay ? "All day" : hm12(e.start) }),
      h("div", { cls: "w" }, [h("div", { text: e.title }), e.location ? h("div", { cls: "loc", text: e.location }) : null])
    ]);
  }

  function feedNote(name) {
    var f = feed(name);
    if (S.calErr && !S.cal) return S.calErr;
    if (f.status === "loading") return "Loading...";
    if (f.status === "not_set") return "Calendar not connected yet.";
    if (f.status === "error") return "Couldn't refresh this calendar; showing the last copy.";
    return null;
  }

  // Everything not to forget on a day, for everyone and then by kid.
  function forgetList(day, datedOnly) {
    var keep = function (n) { return n.day || !datedOnly; }, out = notesFor("forget", day, null).filter(keep).map(noteText);
    ((S.data && S.data.kids) || []).forEach(function (k) { notesFor("forget", day, k.id).filter(keep).forEach(function (n) { out.push(k.name + ": " + noteText(n)); }); });
    return out;
  }
  // Plans noted for a day (not from a calendar), for the days-off screens.
  function noteActs(day) {
    var out = notesFor("after", day, null).map(noteText);
    ((S.data && S.data.kids) || []).forEach(function (k) { notesFor("after", day, k.id).forEach(function (n) { out.push(k.name + ": " + noteText(n)); }); });
    return out;
  }
  function tomorrowCard() {
    var tm = addDays(today(), 1), body = [];
    var dress = dressDay(tm);
    if (dress.length) body.push(h("div", { cls: "banner", text: "Special day: " + dress.join(", ") }));
    var kids = (S.data && S.data.kids) || [], tmInfo = schoolInfo(tm);
    if (tmInfo) body.push(h("div", { cls: "banner", text: (tmInfo.kind === "off" ? "No school: " : "") + tmInfo.label }));
    if (schoolDay(tm)) {
      var buyers = kids.filter(function (k) { return isBuying(tm, k.id); }).map(function (k) { return k.name; });
      body.push(h("div", { cls: "muted", text: buyers.length ? "Buying lunch: " + buyers.join(", ") + "." : "Everyone is packing lunch." }));
      var hair = kids.filter(function (k) { return hairUp(k, tm); }).map(function (k) { return k.name; });
      if (hair.length) body.push(h("div", { cls: "muted", text: "Hair up: " + hair.join(", ") + "." }));
    }
    var fg = forgetList(tm);
    if (fg.length) body.push(h("div", { cls: "fg", text: "Don't forget: " + fg.join(", ") + "." }));
    eventsOn("family", tm).filter(function (e) { return !(e.allDay && SPECIAL.test(e.title)) && !isPickup(e.title); }).forEach(function (e) { body.push(whoRow(e, tm, "family")); });
    if (declutterText(tm)) body.push(h("div", { cls: "muted", text: declutterText(tm) + "." }));
    if (!body.length) body.push(h("div", { cls: "empty", text: "Nothing planned." }));
    return card("Tomorrow, " + DAYS[dow(tm)], body, "tmrw");
  }

  function morningTimer(full) {
    var t = today(), steps = CFG.morning || [];
    if (!schoolDay(t) || !steps.length) return null;
    var now = mins(nowHM()), leave = steps.filter(function (x) { return x.leave; })[0] || steps[steps.length - 1];
    var first = mins(steps[0].at) - 15, end = mins(leave.at) + 15;
    if (!full && (now < first || now > end)) return null;
    var lm = mins(leave.at) - now, state = lm <= 0 ? (now > end ? "ok" : "late") : lm <= 5 ? "soon" : "ok";
    var next = steps.filter(function (x) { return mins(x.at) > now; })[0];
    var big = now > end ? "Have a great day!" : lm <= 0 ? "Time to go!" : next && !next.leave ? next.label + " in " + (mins(next.at) - now) + " min" : "Leave in " + lm + " min";
    var stepEls = steps.map(function (x) {
      var cls = "step" + (mins(x.at) <= now ? " done" : "") + (next === x ? " next" : "");
      return h("div", { cls: cls }, [h("div", { cls: "st", text: hm12(x.at) }), h("div", { cls: "sl", text: x.label })]);
    });
    var kids = (S.data && S.data.kids) || [], extras = [];
    var hair = kids.filter(function (k) { return hairUp(k, t); }).map(function (k) { return k.name; });
    if (hair.length) extras.push("Hair up: " + hair.join(", "));
    var dress = dressDay(t); if (dress.length) extras.push("Special day: " + dress.join(", "));
    var buyers = kids.filter(function (k) { return isBuying(t, k.id); }).map(function (k) { return k.name; });
    var packers = kids.filter(function (k) { return !isBuying(t, k.id); }).map(function (k) { return k.name; });
    if (packers.length) extras.push("Packed lunch: " + packers.join(", "));
    return h("section", { cls: "timer " + state }, [
      h("div", { cls: "tbig", text: big }),
      h("div", { cls: "tsteps" }, stepEls),
      !full && extras.length ? h("div", { cls: "textra", text: extras.join("   \u00b7   ") }) : null
    ]);
  }

  function alerts() {
    var out = [], t = today(), now = mins(nowHM());
    if (trashOn(addDays(t, 1)) && now >= 16 * 60) out.push(["warn", "Trash goes out tonight."]);
    if (trashOn(t) && now < 9 * 60) out.push(["warn", "Trash day. Is the can at the curb?"]);
    var info = schoolInfo(t);
    if (info && info.kind === "half") out.push(["warn", "Half day today. " + info.label + "."]);
    for (var i = 1; i <= 4; i++) {
      var d = addDays(t, i), x = schoolInfo(d);
      if (!x || dow(d) === 0 || dow(d) === 6) continue;
      var prev = schoolInfo(addDays(d, -1));
      if (prev && prev.kind === x.kind && prev.label === x.label && i > 1) continue; // only the first day of a break
      out.push(["info", (i === 1 ? "Tomorrow" : DAYS[dow(d)]) + ": " + (x.kind === "off" ? "no school, " + x.label.toLowerCase() : x.label.toLowerCase()) + "."]);
      break;
    }
    if (!out.length) return null;
    return h("div", { cls: "alerts" }, out.map(function (a) { return h("div", { cls: "alert " + a[0], text: a[1] }); }));
  }

  function verseCard(compact) {
    var v = S.data && S.data.verse;
    if (!v || !v.text) return null;
    if (compact) return h("section", { cls: "card verse-c" }, [h("span", { cls: "vtext", text: v.text + " " }), h("span", { cls: "vref", text: v.ref })]);
    return card("Verse of the day", [h("div", { cls: "vtext", text: v.text }), h("div", { cls: "vref", text: v.ref + (v.version ? " (" + v.version + ")" : "") })], "verse");
  }

  // Weekends and days off: plans instead of lunch, and a look at the week ahead.
  function whoRow(e, day, feedName) {
    var row = eventRow(e, day), p = whoOf(e, feedName);
    row.classList.add("who"); row.style.setProperty("--who", p.color);
    row.querySelector(".w").appendChild(h("div", { cls: "pn", style: "color:" + p.color, text: p.name }));
    return row;
  }
  // opts.next: mark whatever is on now, or the next thing up.
  function plansCard(title, days, skip, opts) {
    var body = [];
    days.forEach(function (d) {
      var evs = [];
      ["kids", "family", "adam", "hannah"].forEach(function (f) {
        eventsOn(f, d).forEach(function (e) {
          if (e.allDay && SPECIAL.test(e.title)) return;
          if (isPickup(e.title) && /\b(club|school)\b/i.test(e.title) && !schoolDay(d)) return; // a weekly club pickup during a break
          evs.push({ e: e, who: f });
        });
      });
      evs = mergeShared(evs).filter(function (x) { return !(skip && skip(x.e)); });
      evs.sort(function (a, b) { return byTime(a.e, b.e); });
      if (days.length > 1) body.push(h("div", { cls: "dayhead", text: dayLabel(d) }));
      var fg = opts && opts.notes ? forgetList(d) : [], acts = opts && opts.notes ? noteActs(d) : [];
      if (fg.length) body.push(h("div", { cls: "fg big", text: "Don't forget: " + fg.join(", ") }));
      if (acts.length) body.push(h("div", { cls: "af big", text: acts.join(", ") }));
      if (!evs.length && (fg.length || acts.length)) return;
      if (!evs.length) body.push(h("div", { cls: "empty", text: S.cal ? "Nothing planned." : S.calErr || "Loading..." }));
      var marked = false;
      evs.forEach(function (x) {
        var row = whoRow(x.e, d, x.who), onNow = row.classList.contains("now");
        if (opts && opts.next && d === today() && !x.e.allDay && !row.classList.contains("past") && (onNow || !marked)) {
          if (!onNow) marked = true;
          row.classList.add("next"); row.querySelector(".t").appendChild(h("div", { cls: "nx", text: onNow ? "Now" : "Next" }));
        }
        body.push(row);
      });
    });
    return card(title, body);
  }

  function weekAheadCard(shownDays) {
    var t = today(), body = [], kids = (S.data && S.data.kids) || [], shown = 0, lastOff = "";
    for (var i = 1; i <= 7 && shown < 5; i++) {
      var d = addDays(t, i), info = schoolInfo(d), wk = dow(d) >= 1 && dow(d) <= 5;
      var fg = forgetList(d), acts = noteActs(d), dc = declutterText(d);
      // A weekend day gets a line only when something was noted for it and the plans card doesn't show it already.
      if (!wk && !dc && ((shownDays || []).indexOf(d) >= 0 || !(fg.length || acts.length))) continue;
      shown++;
      var bits = [];
      if (info && wk) { bits.push(info.kind !== "off" ? info.label : info.label === lastOff ? "No school" : "No school, " + info.label.toLowerCase()); lastOff = info.kind === "off" ? info.label : lastOff; }
      if (schoolDay(d)) {
        var buyers = kids.filter(function (k) { return isBuying(d, k.id); }).map(function (k) { return k.name; });
        bits.push(buyers.length ? "Buying: " + buyers.join(", ") : "All packing");
        var hair = kids.filter(function (k) { return hairUp(k, d); }).map(function (k) { return k.name; });
        if (hair.length) bits.push("Hair up: " + hair.join(", "));
      }
      if (fg.length) bits.push("Don't forget: " + fg.join(", "));
      bits = bits.concat(acts);
      kids.forEach(function (k) { kidEvents(d, k).forEach(function (e) { bits.push(k.name + ": " + evText(e, k)); }); });
      dressDay(d).forEach(function (x) { bits.push(x); });
      eventsOn("family", d).filter(function (e) { return !(e.allDay && SPECIAL.test(e.title)) && !isPickup(e.title); }).forEach(function (e) { bits.push(e.title + (e.allDay ? "" : " " + hm12(e.start).replace(":00", ""))); });
      if (dc) bits.push(dc);
      body.push(h("div", { cls: "ev" }, [h("div", { cls: "t", text: DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w" }, [h("div", { cls: "wk-line", text: bits.join(". ") + "." })])]));
    }
    return card("The week ahead", body.length ? body : [h("div", { cls: "empty", text: "Nothing yet." })], "week");
  }

  // The days after tomorrow that have something different about them: no school, special days, buying lunch, clubs, shared events.
  function comingDaysCard() {
    var t = today(), body = [], kids = (S.data && S.data.kids) || [];
    for (var i = 2; i <= 7; i++) {
      var d = addDays(t, i), info = schoolInfo(d), bits = [];
      if (info && dow(d) >= 1 && dow(d) <= 5) bits.push(info.kind === "off" ? "No school, " + info.label.toLowerCase() : info.label);
      dressDay(d).forEach(function (x) { bits.push(x); });
      var fg = forgetList(d, true);
      if (fg.length) bits.push("Don't forget: " + fg.join(", "));
      eventsOn("family", d).filter(function (e) { return !(e.allDay && SPECIAL.test(e.title)) && !isPickup(e.title); }).forEach(function (e) { bits.push(e.title + (e.allDay ? "" : " " + hm12(e.start).replace(":00", ""))); });
      kids.forEach(function (k) {
        var pu = pickupFor(d, k);
        if (pu && (pu.who || pu.why === "club")) bits.push(k.name + ": " + pickupText(pu).replace("Pickup", "pickup"));
      });
      var buyers = kids.filter(function (k) { return schoolDay(d) && isBuying(d, k.id); }).map(function (k) { return k.name; });
      if (buyers.length) bits.push("Buying lunch: " + buyers.join(", "));
      if (declutterText(d)) bits.push(declutterText(d));
      if (bits.length) body.push(h("div", { cls: "ev" }, [h("div", { cls: "t", text: DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w" }, [h("div", { cls: "wk-line", text: bits.join(". ") + "." })])]));
    }
    return body.length ? card("Coming up", body, "days") : null;
  }

  // Trash goes out on trashDay, unless a 'trash' note moves that week's pickup to another day.
  function trashOn(day) {
    var mon = addDays(day, 1 - isoDow(day)), sun = addDays(mon, 6);
    var moved = ((S.data && S.data.notes) || []).filter(function (n) { return n.kind === "trash" && n.day >= mon && n.day <= sun; });
    return moved.length ? moved.some(function (n) { return n.day === day; }) : isoDow(day) === CFG.trashDay;
  }
  // Dinner: one for the date, else the weekly one (pizza every Friday).
  function dinnerFor(day) {
    var ds = ((S.data && S.data.notes) || []).filter(function (n) { return n.kind === "dinner"; });
    return ds.filter(function (n) { return n.day === day; })[0] ||
      ds.filter(function (n) { return !n.day && (n.weekdays || []).indexOf(isoDow(day)) >= 0 && (n.skip_days || []).indexOf(day) < 0; })[0] || null;
  }
  // Nothing planned means no card, so it never nags.
  function dinnerCard(days) {
    var t = today(), got = days.filter(dinnerFor);
    if (!got.length) return null;
    if (days.length === 1) return card(days[0] === t ? "Dinner tonight" : "Dinner tomorrow", [h("div", { cls: "meal", text: dinnerFor(days[0]).title })], "dinner");
    return card("Dinner", got.map(function (d) { return h("div", { cls: "ev" }, [h("div", { cls: "t", text: d === t ? "Tonight" : DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w meal", text: dinnerFor(d).title })]); }), "dinner");
  }
  function dinnerLine(day) {
    var n = dinnerFor(day);
    return n ? h("div", { cls: "kline dline" }, [h("span", { cls: "dl", text: "Dinner" }), h("span", { text: n.title })]) : null;
  }

  // A family photo from the shared album, changing every minute (also keeps OLED pixels moving).
  function photoCard() {
    if (!S.photos.length || window.innerWidth <= 860) return null; // phones skip the photo
    var p = S.photos[Math.floor(Date.now() / 60000) % S.photos.length];
    // The whole photo, never cropped; a dim, blurred copy fills the leftover edges.
    var src = p.u + "=w1000-h800";
    return h("section", { cls: "card photo", style: "--r:" + (p.h && p.w ? p.w / p.h : 4 / 3), "data-ratio": String(p.h && p.w ? p.h / p.w : 0.75) }, [h("div", { cls: "pbg", style: "background-image:url('" + src + "')" }), h("img", { src: src, alt: "" })]);
  }
  function viewWeekend() {
    var t = today(), days = [t];
    if (dow(t) === 6) days.push(addDays(t, 1));
    return h("div", { cls: "stack" }, [alerts()].filter(Boolean).concat([h("div", { cls: "grid3" }, [
      h("div", { cls: "col c-wx" }, [todoCard(), readyCard(), countdownCard(), verseCard(), photoCard()]),
      h("div", { cls: "col c-lunch" }, [plansCard(dow(t) === 6 ? "This weekend" : "Today's plans", days, null, { next: true, notes: true }), dinnerCard(days)]),
      h("div", { cls: "col c-plans" }, [weekAheadCard(days)])
    ])]));
  }

  // ---------- morning mode (school days, 5:30 to 8:00): one glance, no tapping ----------
  function kidMorningRow(k, t, opts) {
    var badges = [];
    if (hairUp(k, t)) badges.push(h("span", { cls: "badge hair", text: "Hair up" }));
    var fg = notesFor("forget", t, k.id).map(noteText), pu = pickupFor(t, k);
    var lines = [];
    if (fg.length) lines.push(h("div", { cls: "fg", text: "Don't forget: " + fg.join(", ") }));
    if (pu) lines.push(h("div", { cls: "af", text: pickupText(pu) }));
    if (opts && opts.acts) kidActs(t, k).forEach(function (x) { lines.push(h("div", { cls: "ka", text: x })); });
    return h("div", { cls: "kid kidm" }, [
      kidPic(k),
      h("div", { style: "flex:1;min-width:0" }, [h("div", { cls: "nm", style: "color:" + (KID_COLOR[k.name] || "var(--ink)") }, [k.name].concat(badges))].concat(lines)),
      lunchWord(t, k)
    ]);
  }
  function morningKidsCard(day, title, opts) {
    var t = day || today(), kids = (S.data && S.data.kids) || [], dress = dressDay(t), body = [];
    var info = schoolInfo(t);
    if (info && info.kind === "half") body.push(h("div", { cls: "banner", text: info.label }));
    if (dress.length) body.push(h("div", { cls: "banner", text: "Special day: " + dress.join(", ") }));
    var fgAll = notesFor("forget", t, null).map(noteText), afAll = afterLines(t, null);
    if (fgAll.length) body.push(h("div", { cls: "fg big", text: "Don't forget: " + fgAll.join(", ") }));
    if (afAll.length) body.push(h("div", { cls: "af big", text: afAll.join(", ") }));
    kids.forEach(function (k) { body.push(kidMorningRow(k, t, opts)); });
    return card(title || "This morning", body, "mkids");
  }
  function dropoffText(day) {
    var w = S.wx; if (!w || !w.hourly) return null;
    var steps = CFG.morning || [], leave = (steps.filter(function (x) { return x.leave; })[0] || { at: "07:20" }).at;
    var H = +leave.slice(0, 2), want = (day || today()) + "T" + (H < 10 ? "0" : "") + H + ":00", i = w.hourly.time.indexOf(want);
    if (i < 0) return null;
    var temp = Math.round(w.hourly.temperature_2m[i]), rain = Math.max(w.hourly.precipitation_probability[i] || 0, w.hourly.precipitation_probability[i + 1] || 0);
    return "Drop-off " + temp + "\u00b0. " + (temp < 45 ? "Heavy coats." : temp < 60 ? "Grab a jacket." : "No jacket.") + (rain >= 40 ? " Umbrella." : "");
  }
  function viewMorning() {
    var t = today();
    var timer = morningTimer(true), al = alerts();
    if (timer && al) { al.classList.add("in-timer"); timer.appendChild(al); }
    var top = [timer || al].filter(Boolean);
    var sched = plansCard("Today's schedule", [t], function (e) { return !e.allDay && isPickup(e.title); });
    // Phone: kids, then the schedule, then the verse. Tablet: verse under the kids.
    var grid = window.innerWidth <= 860
      ? h("div", { cls: "col" }, [morningKidsCard(), sched, verseCard(true)])
      : h("div", { cls: "grid-m" }, [h("div", { cls: "col" }, [morningKidsCard()]), h("div", { cls: "col" }, [sched])]);
    // Tablet: the verse runs the full width along the bottom, in bigger type.
    var verse = window.innerWidth > 860 ? verseCard(true) : null;
    if (verse) verse.classList.add("verse-wide");
    return h("div", { cls: "stack" }, top.concat([grid, verse]).filter(Boolean));
  }
  // Evening mode (7 to 10 PM): everything needed to get ready for tomorrow.
  function viewEvening() {
    var t = today(), tm = addDays(t, 1), school = schoolDay(tm), info = schoolInfo(tm), out = [];
    if (trashOn(tm)) out.push(["warn", "Trash goes out tonight."]);
    if (info) out.push([info.kind === "half" ? "warn" : "info", (info.kind === "off" ? "No school: " : "") + info.label + "."]);
    var band = h("section", { cls: "timer eve" }, [
      h("div", null, [h("div", { cls: "tbig", text: "Tomorrow, " + DAYS[dow(tm)] }), hiLo(tm) ? h("div", { cls: "evwx hl", text: hiLo(tm) }) : null, school && dropoffText(tm) ? h("div", { cls: "evwx", text: dropoffText(tm) }) : null]),
      out.length ? h("div", { cls: "alerts in-timer" }, out.map(function (a) { return h("div", { cls: "alert " + a[0], text: a[1] }); })) : null
    ]);
    var tonight = plansCard("Still tonight", [t], function (e) { return e.allDay || isPickup(e.title) || (e.end || e.start) <= nowHM(); }, { next: true });
    if (!tonight.querySelector(".ev")) tonight = null;
    var sched = plansCard("Tomorrow's schedule", [tm], function (e) { return isPickup(e.title); }, { notes: !school });
    sched.classList.add("sched"); if (tonight) tonight.classList.add("tonight");
    var left = school ? morningKidsCard(tm, "Get the kids ready", { acts: true }) : null, dress = dressDay(tm);
    var special = !school && dress.length ? h("div", { cls: "banner", text: "Special day: " + dress.join(", ") }) : null;
    var grid = school ? h("div", { cls: "grid-m" }, [h("div", { cls: "col" }, [left, readyCard()]), h("div", { cls: "col" }, [tonight, sched, dinnerCard([tm]), todoCard(), photoCard()])])
      : h("div", { cls: "grid2" }, [h("div", { cls: "col" }, [special, tonight, sched, dinnerCard([tm]), readyCard()]), h("div", { cls: "col" }, [todoCard(), comingDaysCard(), photoCard()])]);
    return h("div", { cls: "stack" }, [band, grid]);
  }
  // What a kid has on besides pickup and club.
  function kidActs(day, k) {
    return notesFor("after", day, k.id).filter(function (n) { return !/club/i.test(n.title) && !PICKUP.test(n.title); }).map(noteText)
      .concat(notesFor("event", day, k.id).map(noteText))
      .concat(kidEvents(day, k).filter(function (e) { return !/club/i.test(e.title); }).map(function (e) { return evText(e, k); }));
  }
  function afterSchoolCard(day) {
    var kids = (S.data && S.data.kids) || [], body = [];
    afterLines(day, null).forEach(function (x) { body.push(h("div", { cls: "af big", text: x })); });
    kids.forEach(function (k) {
      var pu = pickupFor(day, k);
      var act = kidActs(day, k);
      if (!pu && !act.length) return;
      body.push(h("div", { cls: "ev kidrow" }, [kidPic(k),
        h("div", { cls: "w" }, [h("div", { cls: "kn", style: "color:" + (KID_COLOR[k.name] || "var(--ink)"), text: k.name }), pu ? h("div", { text: pickupText(pu) }) : null, act.length ? h("div", { cls: "loc", text: act.join(", ") }) : null])]));
    });
    return body.length ? card("After school", body, "aschool") : null;
  }

  function viewToday() {
    if (!S.data) return h("div", { cls: "offline" }, [h("div", { cls: "tbig", text: S.dataErr ? "Can't reach Jarvis" : "Loading..." }), S.dataErr ? h("p", { text: "Check the Wi-Fi. This page keeps trying on its own." }) : null]);
    if (inEvening()) return viewEvening();
    if (!schoolDay(today())) return viewWeekend();
    if (inMorning() || /[?&]morning\b/.test(location.search)) return viewMorning();
    var top = [morningTimer(), alerts()].filter(Boolean), t = today();
    // After drop-off: lunches are packed and kids are dressed, so the middle is the rest of today's schedule.
    var grid = h("div", { cls: "grid3 daygrid" }, [
      // Left: getting ready for what's next. Middle: the rest of today. Right: looking forward.
      h("div", { cls: "col c-prep" }, [todoCard(), readyCard(), afterSchoolCard(today())]),
      h("div", { cls: "col c-lunch" }, [plansCard("Rest of today", [today()], function (e) { return isPickup(e.title) || (!e.allDay && e.end && e.end <= nowHM()); }, { next: true }), dinnerCard([t]), photoCard()]),
      h("div", { cls: "col c-plans" }, [tomorrowCard(), comingDaysCard(), countdownCard(), verseCard()])
    ]);
    return top.length ? h("div", { cls: "stack" }, top.concat([grid])) : grid;
  }

  // "Get ready" flags: an upcoming event that matches one of the person's prep rules, shown a few days ahead.
  function prepFor(name) {
    var t = today(), out = [];
    ((S.data && S.data.prep) || []).filter(function (r) { return r.person === name; }).forEach(function (r) {
      var re = new RegExp("\\b" + r.match.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "i");
      for (var i = 0; i <= r.days_before; i++) {
        var d = addDays(t, i);
        eventsOn(name, d).concat(eventsOn("family", d)).forEach(function (e) {
          if (d === t && !e.allDay && (e.end || e.start) <= nowHM()) return; // already over
          if (re.test(e.title) && !out.some(function (x) { return x.e.title === e.title && x.d === d; })) out.push({ e: e, d: d, r: r, n: i });
        });
      }
    });
    return out.sort(function (a, b) { return a.d.localeCompare(b.d); });
  }
  function prepCard(name) {
    var list = prepFor(name);
    if (!list.length) return null;
    return card("Get ready", list.map(function (x) { return prepRow(x); }));
  }
  function prepRow(x, person) {
    return h("div", { cls: "prep" }, [h("div", { cls: "pt", text: x.r.note }), h("div", { cls: "dim" }, [
      person ? h("span", { style: "color:" + WHO_COLOR[person], text: person === "adam" ? "Adam. " : "Hannah. " }) : null,
      x.e.title + ", " + (x.n === 0 ? "today" : x.n === 1 ? "tomorrow" : DAYS[dow(x.d)]) + (x.e.allDay ? "" : " " + hm12(x.e.start))])]);
  }
  function weekCard(name) {
    var t = today(), body = [];
    for (var i = 1; i <= 7; i++) {
      var d = addDays(t, i), evs = personEvents(name, d).filter(function (e) { return !e.allDay; }), all = personEvents(name, d).filter(function (e) { return e.allDay; });
      var bits = all.map(function (e) { return e.title; }).concat(evs.slice(0, 3).map(function (e) { return e.title + " " + hm12(e.start).replace(":00", ""); }));
      if (evs.length > 3) bits.push("+" + (evs.length - 3) + " more");
      body.push(h("div", { cls: "ev wk" }, [h("div", { cls: "t", text: DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w" }, [h("div", { cls: bits.length ? "wk-line" : "wk-line dim", text: bits.length ? bits.join(". ") : "Open" })])]));
    }
    return card("Next 7 days", body);
  }
  function viewPerson(name, label) {
    var off = S.dayOffset[name], day = addDays(today(), off);
    var evs = personEvents(name, day), note = feedNote(name);
    var nav = h("div", { cls: "daynav" }, [
      h("button", { text: "\u2039", disabled: off <= 0, "aria-label": "Previous day", onclick: function () { S.dayOffset[name] = Math.max(0, off - 1); render(); } }),
      h("div", { cls: "lbl", text: dayLabel(day) }),
      h("button", { text: "\u203a", disabled: off >= 7, "aria-label": "Next day", onclick: function () { S.dayOffset[name] = Math.min(7, off + 1); render(); } })
    ]);
    var body = [nav];
    if (evs.length) body = body.concat(evs.map(function (e) {
      if (e.note || eventsOn(name, day).indexOf(e) < 0) return whoRow(e, day, "family");
      var r = eventRow(e, day); r.classList.add("who"); r.style.setProperty("--who", WHO_COLOR[name]); return r;
    }));
    else body.push(h("div", { cls: "empty", text: note || "Nothing on the calendar." }));
    body.push(dinnerLine(day));
    return h("div", { cls: "grid2" }, [
      card(label + "'s schedule", body),
      h("div", { cls: "col" }, [prepCard(name), weekCard(name)].filter(Boolean))
    ]);
  }


  // One kid's page: today, tomorrow and the days after, in big type. Opened by tapping their picture.
  function viewKid(id) {
    var k = ((S.data && S.data.kids) || []).filter(function (x) { return x.id === id; })[0];
    if (!k) { S.tab = "today"; return viewToday(); }
    var t = today(), left = choresLeft(k.id);
    var dayCard = function (d, title) {
      var body = [], pu = pickupFor(d, k), info = schoolInfo(d);
      if (info) body.push(h("div", { cls: "banner", text: (info.kind === "off" ? "No school: " : "") + info.label }));
      notesFor("special", d, k.id).concat(notesFor("special", d, null)).forEach(function (n) { body.push(h("div", { cls: "banner", text: n.title })); });
      var fg = notesFor("forget", d, k.id).concat(notesFor("forget", d, null)).map(noteText);
      if (hairUp(k, d)) fg.push("Hair up");
      if (fg.length) body.push(h("div", { cls: "fg big", text: "Don't forget: " + fg.join(", ") }));
      if (schoolDay(d)) {
        var menu = menuFor(k, d);
        body.push(h("div", { cls: "kline" }, [h("div", { style: "flex:1" }, [h("div", { text: "Lunch" }), menu ? h("div", { cls: "dim", text: menu }) : null]), lunchWord(d, k)]));
      }
      if (pu) body.push(h("div", { cls: "kline af", text: pickupText(pu) }));
      kidActs(d, k).forEach(function (x) { body.push(h("div", { cls: "kline", text: x })); });
      eventsOn("family", d).filter(function (e) { return whoOf(e, "family").name === "Everyone" && !(e.allDay && SPECIAL.test(e.title)) && !isPickup(e.title); })
        .forEach(function (e) { body.push(h("div", { cls: "kline", text: e.title + (e.allDay ? "" : " " + hm12(e.start).replace(":00", "")) })); });
      if (dinnerFor(d)) body.push(dinnerLine(d));
      if (!body.length) body.push(h("div", { cls: "empty", text: "Nothing planned." }));
      return card(title, body, "kday");
    };
    var wk = [];
    for (var i = 2; i <= 7; i++) {
      var d = addDays(t, i), bits = notesFor("special", d, k.id).concat(notesFor("special", d, null), notesFor("forget", d, k.id)).map(noteText).concat(kidActs(d, k)), pu = pickupFor(d, k);
      if (schoolInfo(d)) bits.unshift(schoolInfo(d).label);
      if (pu && pu.why === "club") bits.push(pickupText(pu));
      if (bits.length) wk.push(h("div", { cls: "ev wk" }, [h("div", { cls: "t", text: DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w" }, [h("div", { cls: "wk-line", text: bits.join(". ") })])]));
    }
    return h("div", { cls: "stack" }, [
      h("div", { cls: "khead" }, [h("img", { src: KID_IMG[k.name] || "", alt: "" }), h("div", { cls: "kname", style: "color:" + KID_COLOR[k.name], text: k.name }),
        left ? h("button", { cls: "kbtn", onclick: function () { S.tab = "chores"; render(); } }, [left + (left === 1 ? " chore left" : " chores left")]) : null,
        h("button", { cls: "kbtn", text: "Back", onclick: function () { S.tab = "today"; render(); } })]),
      h("div", { cls: "grid2" }, [dayCard(t, "Today"), dayCard(addDays(t, 1), "Tomorrow, " + DAYS[dow(addDays(t, 1))])]),
      wk.length ? card("Coming up", wk) : null
    ].filter(Boolean));
  }

  // Lunch planning. Read-only until someone picks whose lunches to change, so a stray tap can't flip anything.
  // Editing turns itself off after 3 minutes.
  function lunchEditing() { if (S.lunchEdit && Date.now() > S.lunchEditUntil) S.lunchEdit = null; return S.lunchEdit; }
  function likedOnMenu(kid, menu) {
    if (!menu) return [];
    return ((S.data && S.data.food) || []).filter(function (f) { return f.kid_id === kid.id && f.likes && menu.toLowerCase().indexOf(f.food) >= 0; }).map(function (f) { return f.food; });
  }
  function viewLunch() {
    var kids = (S.data && S.data.kids) || [], t = today(), ed = lunchEditing();
    var pick = h("div", { cls: "lpick" }, [h("span", { cls: "dim", text: ed ? "Tap a day to switch." : "Change lunches for:" })]
      .concat(kids.map(function (k) {
        return h("button", { cls: ed === k.id ? "on" : "", style: "color:" + KID_COLOR[k.name], text: k.name, onclick: function () { S.lunchEdit = ed === k.id ? null : k.id; S.lunchEditUntil = Date.now() + 180000; render(); } });
      })).concat([ed ? h("button", { cls: "done", text: "Done", onclick: function () { S.lunchEdit = null; render(); } }) : null]));
    var head = h("tr", null, [h("th", { text: "Day" }), h("th", { text: "Menu" })].concat(kids.map(function (k) { return h("th", { text: k.name, style: "color:" + (KID_COLOR[k.name] || "") }); })));
    var rows = [], d = t, prevWeek = null;
    for (var i = 0; i < 35; i++, d = addDays(d, 1)) {
      if (dow(d) === 0 || dow(d) === 6) continue;
      var info = schoolInfo(d);
      var wk = Math.floor((Date.parse(d) / 864e5 + 3) / 7);
      var menus = [], likes = [];
      kids.forEach(function (k) {
        var m = menuFor(k, d); if (m && menus.indexOf(m) < 0) menus.push(m);
        var l = likedOnMenu(k, m); if (l.length) likes.push(h("span", { style: "color:" + KID_COLOR[k.name], text: k.name + " likes " + l.join(", ") }));
      });
      var day = d, off = info && info.kind === "off";
      var menuCell = h("td", { cls: "dim", colspan: off ? String(kids.length + 1) : null }, [info ? info.label + (menus.length ? ". " : "") : "", menus.join(" / "),
        likes.length ? h("div", { cls: "likes" }, likes) : null]);
      rows.push(h("tr", { cls: (day === t ? "today" : "") + (prevWeek != null && wk !== prevWeek ? " wk" : "") }, [
        h("td", { cls: "d", text: shortDate(day) }), menuCell
      ].concat(off ? [] : kids.map(function (k) {
        var buy = isBuying(day, k.id);
        if (ed !== k.id) return h("td", { cls: "lc", "data-kid": k.name, style: "--kc:" + KID_COLOR[k.name] }, [lunchWord(day, k)]);
        return h("td", { cls: "lc", "data-kid": k.name, style: "--kc:" + KID_COLOR[k.name] }, [h("button", { cls: "pill" + (buy ? " buy" : ""), text: buy ? "Buying" : "Packing", onclick: function () { S.lunchEditUntil = Date.now() + 180000; setLunch(day, k.id, buy ? "pack" : "buy"); } })]);
      }))));
      prevWeek = wk;
    }
    return h("div", { cls: "lgrid" }, [
      card("Lunch, next five weeks", [pick, h("table", { cls: "month" + (ed ? " editing" : "") }, [head].concat(rows))]),
      h("div", { cls: "col" }, [dinnersCard(), comingUpCard(), foodCard()])
    ]);
  }
  // The next seven dinners, with a line to add or replace one.
  function dinnersCard() {
    var t = today(), days = [0, 1, 2, 3, 4, 5, 6].map(function (i) { return addDays(t, i); });
    var body = days.map(function (d) {
      var n = dinnerFor(d);
      return h("div", { cls: "item" }, [h("div", { cls: "dday", text: d === t ? "Tonight" : DAYS[dow(d)].slice(0, 3) }),
        h("div", { cls: n ? "tt" : "dim", style: "flex:1", text: n ? n.title + (n.day ? "" : " (weekly)") : "Not planned" }), n ? xButton(n, removeNote) : null]);
    });
    var sel = h("select", { "aria-label": "Day" }, days.map(function (d) { return h("option", { value: d, text: d === t ? "Tonight" : DAYS[dow(d)] }); }));
    var inp = h("input", { type: "text", placeholder: "Tacos", maxlength: "80", "aria-label": "Dinner" });
    body.push(h("div", { cls: "add" }, [sel, inp, h("button", { text: "Set", onclick: function () {
      var v = inp.value.trim(); if (!v) return; inp.value = "";
      rpc("jarvis_note_add", { p_code: S.code, p_kind: "dinner", p_kid: "", p_title: v, p_day: sel.value, p_weekdays: null, p_at: "" }).then(loadData, loadData);
    } })]));
    return card("Dinners", body, "dinners");
  }
  // What Claude or Alexa added in the last week, newest first, so it's easy to check and undo.
  function viewAdded() {
    var list = ((S.data && S.data.notes) || []).filter(function (n) { return n.source && n.kind !== "dinner" && Date.now() - Date.parse(n.created_at) < 7 * 864e5; })
      .sort(function (a, b) { return Date.parse(b.created_at) - Date.parse(a.created_at); });
    var body = list.length ? list.map(noteRow) : [h("div", { cls: "empty", text: "Nothing in the last week. What Claude or Alexa adds shows up here." })];
    return card("Just added", body);
  }
  // Everything added for the days ahead (mostly by Hannah's Claude), so it can be checked and removed.
  var KIND_LABEL = { special: "Special day", forget: "Don't forget", after: "After school", event: "Event", dinner: "Dinner", trash: "Trash" };
  function noteRow(n) {
    var kids = (S.data && S.data.kids) || [];
    var k = kids.filter(function (x) { return x.id === n.kid_id; })[0];
    var when = n.day ? shortDate(n.day) + (n.end_day ? " to " + shortDate(n.end_day) : "") : noteWhen(n);
    return h("div", { cls: "item" }, [
      h("div", { style: "flex:1" }, [h("div", { cls: "tt" }, [isNew(n) ? newTag() : null, h("span", { cls: "kl", text: KIND_LABEL[n.kind] + ": " }), noteText(n)]),
        h("div", { cls: "dim" }, [h("span", { style: k ? "color:" + KID_COLOR[k.name] : "", text: k ? k.name : "Everyone" }), ". " + when + (n.source ? ". " + n.source : "")])]),
      xButton(n, removeNote)
    ]);
  }
  function comingUpCard() {
    var t = today(), until = addDays(t, 30);
    var body = ((S.data && S.data.notes) || []).filter(function (n) { return n.kind !== "dinner" && (!n.day || ((n.end_day || n.day) >= t && n.day <= until)); })
      .sort(function (a, b) { return (a.day || "0").localeCompare(b.day || "0"); }).map(noteRow);
    if (!body.length) body.push(h("div", { cls: "empty", text: "Nothing yet. Ask Claude to add things from a newsletter or bulletin, or use Add by hand." }));
    return card("Coming up", body, "coming");
  }
  function setFood(kid, food, likes) { rpc("jarvis_food_set", { p_code: S.code, p_kid: kid, p_food: food, p_likes: likes }).then(loadData, loadData); }
  function removeFood(f) { removeWithUndo(f, f.food, "jarvis_food_remove"); }
  function foodCard() {
    var kids = (S.data && S.data.kids) || [], food = (S.data && S.data.food) || [], body = [];
    kids.forEach(function (k) {
      var mine = food.filter(function (f) { return f.kid_id === k.id; });
      var chip = function (f) { return xButton(f, removeFood, "fchip" + (f.likes ? " yes" : " no"), f.food + "  \u00d7"); };
      body.push(h("div", { cls: "fkid" }, [h("div", { cls: "nm", style: "color:" + KID_COLOR[k.name], text: k.name }),
        h("div", { cls: "frow" }, [h("span", { cls: "fl", text: "Likes" })].concat(mine.filter(function (f) { return f.likes; }).map(chip))),
        h("div", { cls: "frow" }, [h("span", { cls: "fl", text: "Won't eat" })].concat(mine.filter(function (f) { return !f.likes; }).map(chip)))]));
    });
    var sel = h("select", null, kids.map(function (k) { return h("option", { value: k.id, text: k.name }); }));
    var inp = h("input", { type: "text", placeholder: "Pizza", maxlength: "40" });
    var go = function (likes) { var v = inp.value.trim(); if (!v) return; inp.value = ""; setFood(sel.value, v, likes); };
    body.push(h("div", { cls: "add" }, [sel, inp]));
    body.push(h("div", { cls: "add" }, [h("button", { text: "Likes", onclick: function () { go(true); } }), h("button", { text: "Won't eat", onclick: function () { go(false); } })]));
    return card("School lunch likes", body);
  }

  // Voice entry: tap, speak, and the words are added. Uses the browser's own speech recognition
  // (Chrome on Android, Safari on iPhone). Hidden where the browser has none.
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function micButton(onText) {
    if (!SR) return null;
    var btn = h("button", { cls: "mic", "aria-label": "Speak", text: "Speak" });
    var rec = null;
    btn.addEventListener("click", function () {
      if (rec) { rec.stop(); return; }
      rec = new SR();
      rec.lang = "en-US"; rec.interimResults = false; rec.maxAlternatives = 1;
      btn.classList.add("on"); btn.textContent = "Listening\u2026";
      rec.onresult = function (e) { var t = (e.results[0][0].transcript || "").trim(); if (t) onText(t.charAt(0).toUpperCase() + t.slice(1)); };
      rec.onend = rec.onerror = function () { rec = null; btn.classList.remove("on"); btn.textContent = "Speak"; };
      try { rec.start(); } catch (err) { rec = null; btn.classList.remove("on"); btn.textContent = "Speak"; }
    });
    return btn;
  }

  function listCard(list, title, placeholder) {
    var items = ((S.data && S.data.items) || []).filter(function (x) { return x.list === list; });
    var input = h("input", { type: "text", placeholder: placeholder, enterkeyhint: "done", maxlength: "200", onkeydown: function (e) { if (e.key === "Enter") addItem(list, input); } });
    var body = items.length ? items.map(function (it) {
      return h("div", { cls: "item" + (it.done ? " done" : "") }, [
        h("button", { cls: "chk", "aria-label": "Done", text: it.done ? "\u2713" : "", onclick: function () { toggleItem(it); } }),
        h("div", { cls: "tt", style: "flex:1", text: it.title }),
        xButton(it, removeItem)
      ]);
    }) : [h("div", { cls: "empty", text: "Nothing here." })];
    body.push(h("div", { cls: "add" }, [input, h("button", { text: "Add", onclick: function () { addItem(list, input); } }),
      micButton(function (t) { input.value = t; addItem(list, input); })]));
    return card(title, body);
  }

  var WD = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"]];
  function noteWhen(n) {
    if (n.day) return shortDate(n.day);
    var w = (n.weekdays || []).slice().sort();
    if (w.join() === "1,2,3,4,5") return "Every school day";
    return "Every " + w.map(function (x) { return (WD.filter(function (p) { return p[0] === x; })[0] || [0, "?"])[1]; }).join(", ");
  }
  function noteCard(kind, title, hint) {
    var kids = (S.data && S.data.kids) || [];
    var notes = ((S.data && S.data.notes) || []).filter(function (n) { return n.kind === kind; });
    var who = function (id) { var k = kids.filter(function (x) { return x.id === id; })[0]; return k ? k.name : "Everyone"; };
    var body = notes.length ? notes.map(function (n) {
      return h("div", { cls: "item" }, [
        h("div", { style: "flex:1" }, [h("div", { cls: "tt", text: noteText(n) }), h("div", { cls: "dim", text: who(n.kid_id) + ". " + noteWhen(n) })]),
        xButton(n, removeNote)
      ]);
    }) : [h("div", { cls: "empty", text: hint })];
    var draft = S.noteDraft[kind];
    var d = { wds: draft.wds };
    d.kid = h("select", null, [h("option", { value: "", text: "Everyone" })].concat(kids.map(function (k) { return h("option", { value: k.id, text: k.name }); })));
    d.title = h("input", { type: "text", placeholder: kind === "forget" ? "Gym clothes" : "Violin 4:00", maxlength: "80" });
    d.date = h("input", { type: "date", min: today(), "aria-label": "One date" });
    if (kind === "after") d.at = h("input", { type: "time", "aria-label": "Time" });
    d.msg = h("div", { cls: "dim" });
    var chips = h("div", { cls: "chips" }, WD.map(function (p) {
      var b = h("button", { cls: d.wds.indexOf(p[0]) >= 0 ? "on" : "", text: p[1] });
      b.addEventListener("click", function () {
        var i = d.wds.indexOf(p[0]);
        if (i >= 0) d.wds.splice(i, 1); else d.wds.push(p[0]);
        b.classList.toggle("on", i < 0);
      });
      return b;
    }));
    body.push(h("div", { cls: "add" }, [d.kid, d.title]));
    body.push(h("div", { cls: "add" }, [chips, h("div", { cls: "or", text: "or" }), d.date, d.at, h("button", { text: "Add", onclick: function () { addNote(kind, d); } })]));
    body.push(d.msg);
    return card(title, body);
  }

  // Special days and events, mostly added by the Jarvis connector from newsletters and bulletins.
  function specialsCard() {
    var kids = (S.data && S.data.kids) || [], t = today();
    var notes = ((S.data && S.data.notes) || []).filter(function (n) { return (n.kind === "special" || n.kind === "event") && (n.end_day || n.day) >= t; })
      .sort(function (a, b) { return a.day.localeCompare(b.day); });
    if (!notes.length) return null;
    var who = function (id) { var k = kids.filter(function (x) { return x.id === id; })[0]; return k ? k.name : "Everyone"; };
    return card("Special days and events", notes.slice(0, 8).map(function (n) {
      var when = shortDate(n.day) + (n.end_day ? " to " + shortDate(n.end_day) : "") + (n.at ? ", " + hm12(n.at) : "");
      return h("div", { cls: "item" }, [
        h("div", { style: "flex:1" }, [h("div", { cls: "tt", text: n.title }), h("div", { cls: "dim", text: who(n.kid_id) + ". " + when + (n.source ? ". " + n.source : "") })]),
        xButton(n, removeNote)
      ]);
    }));
  }

  function viewLists() {
    var cds = (S.data && S.data.countdowns) || [];
    var tIn = h("input", { type: "text", placeholder: "Event name", maxlength: "80" });
    var dIn = h("input", { type: "date", min: today() });
    var cdBody = cds.map(function (c) {
      return h("div", { cls: "item" }, [h("div", { style: "flex:1", text: c.title }), h("div", { cls: "dim", text: shortDate(c.day) }), xButton(c, removeCountdown)]);
    });
    if (!cdBody.length) cdBody.push(h("div", { cls: "empty", text: "No countdowns yet." }));
    cdBody.push(h("div", { cls: "add" }, [tIn, dIn, h("button", { text: "Add", onclick: function () { addCountdown(tIn, dIn); } })]));
    return h("div", { cls: "grid2" }, [
      noteCard("forget", "Don't forget", "Things to remember on certain days, like gym clothes or a library book."),
      noteCard("after", "After school", "Pickups, clubs and practices by day."),
      CFG.showTodos ? listCard("todo", "Family to-dos", "Add a to-do") : null,
      card("Countdowns", cdBody),
      specialsCard()
    ]);
  }

  function viewPlan() {
    var bar = h("div", { cls: "subtabs" }, SUBTABS.map(function (t) {
      return h("button", { cls: S.sub === t[0] ? "on" : "", text: t[1], onclick: function () { S.sub = t[0]; S.lunchEdit = null; render(); } });
    }));
    return h("div", { cls: "stack" }, [bar, S.sub === "lists" ? viewLists() : viewLunch()]);
  }

  var choreFrame = null;
  function viewChores() {
    if (!choreFrame) {
      choreFrame = h("iframe", { cls: "chores-frame", src: CFG.choreUrl, title: "Chore Royale" });
      // Taps inside Chore Royale count as using the tablet, and the badges catch up right away.
      choreFrame.addEventListener("load", function () {
        try { choreFrame.contentDocument.addEventListener("pointerdown", function () { touch(); setTimeout(loadBoard, 1500); }, { passive: true, capture: true }); } catch (e) { /* another site: nothing to listen to */ }
      });
    }
    return choreFrame;
  }

  var declutterFrame = null;
  function viewDeclutter() {
    if (!declutterFrame) {
      declutterFrame = h("iframe", { cls: "chores-frame", src: "declutter/", title: "Declutter 2027" });
      declutterFrame.addEventListener("load", function () { // using the page in here counts as using the tablet
        try { ["pointerdown", "keydown", "input", "scroll"].forEach(function (e) { declutterFrame.contentDocument.addEventListener(e, touch, { passive: true, capture: true }); }); } catch (e) { /* not loaded */ }
      });
    }
    return declutterFrame;
  }

  function viewGate() {
    var input = h("input", { type: "text", placeholder: "Family code", maxlength: "12", autocomplete: "off", onkeydown: function (e) { if (e.key === "Enter") go(); } });
    function go() {
      var v = input.value.trim(); if (!v) return;
      rpc("check_code", { p_code: v }).then(function (ok) {
        if (!ok) { S.gateErr = "That code didn't work."; render(); return; }
        S.code = v.toUpperCase(); localStorage.setItem(CODE_KEY, S.code); S.gateErr = "";
        render(); refreshAll();
      }, function () { S.gateErr = "Couldn't check the code. Try again."; render(); });
    }
    setTimeout(function () { input.focus(); }, 50);
    return h("div", { cls: "gate" }, [h("h1", { text: "Jarvis" }), h("p", { text: "Enter the family code (the same one Chore Royale uses)." }),
      h("div", { cls: "add" }, [input, h("button", { text: "Go", onclick: go })]), h("div", { cls: "err", text: S.gateErr })]);
  }

  // ---------- render ----------
  function goTab(name) { if (S.tab === "declutter" && name !== "declutter") setTimeout(loadDeclutter, 1500); S.menu = false; S.tab = name; location.hash = name; render(); window.scrollTo(0, 0); }
  document.addEventListener("click", function (e) { if (S.menu && !e.target.closest(".burgerbox")) { S.menu = false; renderTabs(); } });
  function renderTabs() {
    var nav = document.getElementById("tabs");
    nav.innerHTML = "";
    if (!S.code) return;
    TABS.forEach(function (t) {
      var on = S.tab === t[0] || (t[0] === "today" && S.tab.slice(0, 4) === "kid:"), left = 0;
      if (t[0] === "chores") ((S.data && S.data.kids) || []).forEach(function (k) { left += choresLeft(k.id); });
      nav.appendChild(h("button", { cls: on ? "on" : "", onclick: function () { goTab(t[0]); } }, [t[1], countBadge(left, "chores left")]));
    });
    var inMenu = MENU.some(function (t) { return t[0] === S.tab; });
    var btn = h("button", { cls: "burger" + (inMenu || S.menu ? " on" : ""), "aria-label": "Menu", "aria-expanded": S.menu ? "true" : "false", onclick: function (e) { e.stopPropagation(); S.menu = !S.menu; renderTabs(); } });
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    nav.appendChild(h("div", { cls: "burgerbox" }, [btn, S.menu ? h("div", { cls: "menu" }, MENU.map(function (t) {
      return h("button", { cls: S.tab === t[0] ? "on" : "", text: t[1], onclick: function () { goTab(t[0]); } });
    })) : null]));
  }
  function renderClock() {
    var p = parts(new Date());
    document.getElementById("time").textContent = hm12(p.hour + ":" + p.minute);
    document.getElementById("date").textContent = longDate(today());
  }
  // Say so when what's on screen is more than 30 minutes old.
  function renderStale() {
    var el = document.getElementById("stale"), cal = S.calAt && S.cal && S.cal.fetchedAt ? Math.min(S.calAt, Date.parse(S.cal.fetchedAt)) : S.calAt;
    var at = Math.min(S.dataAt || Infinity, cal || Infinity), old = S.code && S.dataAt && Date.now() - at > 30 * 60000;
    el.hidden = !old;
    if (old) { var p = parts(new Date(at)); el.textContent = "Can't refresh right now. Last updated " + hm12(p.hour + ":" + p.minute) + (ymd(new Date(at)) === today() ? "" : ", " + shortDate(ymd(new Date(at)))) + "."; }
  }
  var shownKey = "";
  function render() {
    renderClock(); renderTabs(); renderWx(); renderStale();
    var view = document.getElementById("view");
    var focused = document.activeElement;
    if (focused && focused.tagName === "INPUT" && focused.value && view.contains(focused)) return; // don't wipe what someone is typing
    // Same page with something half filled in: leave it alone.
    var key = S.code ? S.tab + "/" + S.sub : "gate";
    if (key === shownKey && [].some.call(view.querySelectorAll(".add input"), function (i) { return i.value; })) return;
    shownKey = key;
    var next;
    if (!S.code) next = viewGate();
    else if (S.tab === "plan") next = viewPlan();
    else if (S.tab === "adam") next = viewPerson("adam", "Adam");
    else if (S.tab === "hannah") next = viewPerson("hannah", "Hannah");
    else if (S.tab === "chores") next = viewChores();
    else if (S.tab === "declutter") next = viewDeclutter();
    else if (S.tab === "added") next = viewAdded();
    else if (S.tab.slice(0, 4) === "kid:") next = viewKid(S.tab.slice(4));
    else next = viewToday();
    if (view.firstChild === next) return;
    view.innerHTML = "";
    view.appendChild(next);
    // A long verse could push the morning view past the tablet's screen: shrink just the verse until it fits.
    var vw = view.querySelector(".verse-wide .vtext");
    for (var px = 25; vw && px > 19 && document.documentElement.scrollHeight > window.innerHeight; px--) vw.style.fontSize = (px - 1) + "px";
    // A busy day can still push it off: drop the latest schedule rows and say how many are left out.
    var rows = vw ? view.querySelectorAll(".grid-m .ev") : [], cut = 0, more = null;
    while (window.innerWidth > 860 && rows.length - cut > 2 && document.documentElement.scrollHeight > window.innerHeight) {
      rows[rows.length - 1 - cut].style.display = "none"; cut++;
      if (!more) { more = h("div", { cls: "more" }); rows[0].parentNode.appendChild(more); }
      more.textContent = "+" + cut + " more later today";
    }
    // Rows were cut, so there may be room again: give the verse back its size.
    for (px = parseInt((vw && vw.style.fontSize) || 25, 10); cut && vw && px < 25; px++) {
      vw.style.fontSize = (px + 1) + "px";
      if (document.documentElement.scrollHeight > window.innerHeight) { vw.style.fontSize = px + "px"; break; }
    }
    if (S.code && S.data && S.tab === "today") fitTablet(view);
  }
  // Tablet in landscape: no scrolling on Today. Long columns lose rows ("+2 more"). The photo goes in the middle
  // column if there's a good-sized space, otherwise in the emptiest one, at the photo's own shape. The verse and the
  // countdowns take what's left, their usual column first.
  function trimRows(col, sel, keep, over) {
    var rows = [].slice.call(col.querySelectorAll(sel));
    while (over(col) && rows.length > keep) {
      var row = rows.pop(), box = row.parentNode, more = box.querySelector(".more");
      if (!more) { more = h("div", { cls: "more", "data-n": "0" }); box.appendChild(more); }
      var n = +more.getAttribute("data-n") + 1;
      more.setAttribute("data-n", n); more.textContent = "+" + n + " more";
      row.remove();
    }
  }
  function fitTablet(view) {
    if (!window.matchMedia("(min-width: 1100px) and (max-height: 820px)").matches) return;
    var photo = view.querySelector(".card.photo"), grid = view.querySelector(".grid3, .grid2, .grid-m");
    if (!grid || view.querySelector(".verse-wide")) return;
    var room = window.innerHeight - 10 - (grid.getBoundingClientRect().top - document.getElementById("stage").getBoundingClientRect().top);
    var gap = 12, cols = [].slice.call(grid.children), over = function (c) { return c.offsetHeight > room; };
    if (photo) photo.remove();
    var evening = grid.classList.contains("grid-m"), GOOD = 220;
    var floats = [".todo", ".verse", ".counts"].map(function (q) {
      var el = grid.querySelector(".card" + q), home = el && el.parentNode;
      if (el) el.remove();
      return { el: el, home: home };
    }).filter(function (f) { return f.el; });
    cols.forEach(function (c) { trimRows(c, ".days .ev", 2, over); trimRows(c, ".week .ev", 3, over); trimRows(c, ".ready .prep", 1, over); trimRows(c, ".ev.who", 1, over); });
    var left = function (c) { return room - c.offsetHeight - (c.children.length ? gap : 0); };
    var emptiest = function () { return cols.slice().sort(function (a, b) { return left(b) - left(a); })[0]; };
    var day = grid.classList.contains("daygrid"); // the day view saves the photo a place first
    if (!day) placeFloats();
    if (photo) {
      // Day view: the middle column. Weekends and days off: the left one, the same as in a browser.
      var home = day ? cols[1] : grid.classList.contains("grid3") ? cols[0] : null;
      var spot = home && left(home) >= (day ? GOOD : 170) ? home : emptiest();
      if (!evening) trimRows(spot, ".days .ev", 2, function (c) { return left(c) < GOOD; });
      if (left(spot) >= 170) {
        photo.style.height = Math.floor(Math.min(left(spot), spot.clientWidth * +photo.getAttribute("data-ratio"))) + "px";
        spot.appendChild(photo);
      }
    }
    if (day) placeFloats();
    function placeFloats() {
      floats.forEach(function (f) {
        [f.home].concat(cols.filter(function (c) { return c !== f.home; }).sort(function (a, b) { return a.offsetHeight - b.offsetHeight; }))
          .some(function (c) { c.appendChild(f.el); if (!over(c)) return true; f.el.remove(); return false; });
      });
    }
  }

  // ---------- burn-in care ----------
  // 1) The whole page drifts a few pixels every 2 minutes.
  // 2) Every 20 minutes the screen fades to black for a moment, then redraws fresh data.
  // 3) 10 PM to 6 AM (5:30 on school days, when morning mode starts): a dim clock that wanders, nothing else. A tap wakes the full page for 2 minutes.
  // 4) The page reloads itself every 6 hours to pick up updates.
  var stage = document.getElementById("stage");
  function shift() {
    var x = Math.round(Math.random() * 12 - 6), y = Math.round(Math.random() * 10 - 5);
    stage.style.transform = "translate(" + x + "px," + y + "px)";
  }
  function sweep() {
    var s = document.getElementById("sweep");
    s.classList.add("on");
    setTimeout(function () { refreshAll(); shift(); s.classList.remove("on"); }, 1500);
  }
  var wakeUntil = 0;
  function nightCheck() {
    var now = nowHM(), wake = schoolDay(today()) ? (CFG.morningWindow || ["05:30"])[0] : "06:00";
    var night = ((now >= "22:00" || now < wake) && !/[?&]awake\b/.test(location.search) || roomEmpty()) && Date.now() > wakeUntil;
    var n = document.getElementById("night");
    n.hidden = !night;
    if (night) {
      var c = document.getElementById("nightclock");
      c.textContent = hm12(nowHM());
      c.style.left = Math.round(10 + Math.random() * 60) + "%";
      c.style.top = Math.round(10 + Math.random() * 70) + "%";
    }
  }
  // Kitchen sensor (through Home Assistant): the same dim clock when the room has been empty a few minutes.
  // Anything unsure keeps the screen on: no sensor, a quiet Home Assistant, no connection, or a recent touch.
  var presence = null, presenceAt = 0, presenceTimer = null, presenceBusy = false;
  function roomEmpty() {
    if (!presence || presence.state !== "off" || Date.now() - presenceAt > 60000 || Date.now() - touched < 120000) return false;
    return presence.for >= (CFG.emptyMinutes || 5) * 60 && presence.age < 15 * 60;
  }
  // Only the kitchen tablet listens: a large Android touch screen. Its Chrome may call itself desktop Linux, so that counts too.
  function kitchenTablet() {
    var ua = navigator.userAgent + " " + navigator.platform;
    return navigator.maxTouchPoints > 0 && /Android|Linux/.test(ua) && !/Mac|iP(ad|hone)|Windows|CrOS/.test(ua) && Math.min(window.innerWidth, window.innerHeight) > 500;
  }
  function checkPresence() {
    if (presenceBusy) return;
    clearTimeout(presenceTimer);
    var wait = 5 * 60000;
    if (!S.code || !kitchenTablet() || document.hidden) { presenceTimer = setTimeout(checkPresence, 30000); return; }
    presenceBusy = true;
    rpc("jarvis_presence", { p_code: S.code }).then(function (p) {
      var was = roomEmpty();
      presence = p; presenceAt = Date.now();
      // Quick while the room is empty, so the screen is back as someone walks in. Rare when there's no sensor.
      if (p) wait = p.age > 15 * 60 ? 60000 : p.state === "off" ? 3000 : 15000;
      if (was !== roomEmpty()) nightCheck();
    }).catch(function () { wait = 15000; }).then(function () { presenceBusy = false; presenceTimer = setTimeout(checkPresence, wait); });
  }
  document.getElementById("night").addEventListener("click", function () { wakeUntil = Date.now() + 120000; nightCheck(); });

  // Tablets go back to Today after 3 minutes without a touch, held either way. Phones stay put.
  var touched = Date.now();
  function touch() { touched = Date.now(); }
  ["pointerdown", "keydown", "input", "scroll"].forEach(function (e) { document.addEventListener(e, touch, { passive: true, capture: true }); });
  function idleCheck() {
    if (S.code && S.menu && Date.now() - touched > 60000) { S.menu = false; renderTabs(); }
    if (!S.code || S.tab === "today" || Math.min(window.innerWidth, window.innerHeight) <= 500 || Date.now() - touched < 180000) return;
    S.tab = "today"; S.sub = "lunch"; S.lunchEdit = null; S.dayOffset = { adam: 0, hannah: 0 }; location.hash = "today";
    if (document.activeElement) document.activeElement.blur();
    render(); window.scrollTo(0, 0);
  }

  function loadVerse() {
    if (!S.code) return;
    var v = S.data && S.data.verse;
    if (v && v.date === today()) return;
    fetch(CFG.url + "/functions/v1/jarvis-verse", { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json" }, body: JSON.stringify({ code: S.code }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.text && S.data) { S.data.verse = j; render(); } })
      .catch(function () {});
  }
  function refreshAll() { loadData().then(loadVerse); loadCal(); loadWx(); loadPhotos(); loadBoard(); loadDeclutter(); }

  // ---------- start ----------
  window.addEventListener("hashchange", function () { var t = location.hash.slice(1); if (t && t !== S.tab && isTab(t)) { S.tab = t; render(); } });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { refreshAll(); checkPresence(); } });
  render();
  refreshAll();
  setInterval(loadData, 30000);
  setInterval(loadBoard, 60000);
  setInterval(loadDeclutter, 10 * 60000);
  setInterval(loadCal, 10 * 60000);
  setInterval(loadPhotos, 30 * 60000);
  setInterval(loadWx, 30 * 60000);
  setInterval(function () { idleCheck(); renderClock(); renderStale(); nightCheck(); if (S.tab === "today") render(); }, 30000);
  setInterval(render, 60000); // keeps past events greying out
  setInterval(shift, 2 * 60000);
  setInterval(sweep, 20 * 60000);
  // Reload for updates every 6 hours, but only while the connection works (a reload offline would lose the page).
  var started = Date.now();
  setInterval(function () { if (Date.now() - started > 6 * 3600000 && Date.now() - S.dataAt < 120000 && Date.now() - touched > 180000) location.reload(); }, 60000);
  window.addEventListener("pagehide", commitUndo);
  nightCheck();
  checkPresence();
})();
