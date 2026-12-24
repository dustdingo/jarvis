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
  var TABS = [["today", "Today"], ["hannah", "Hannah"], ["adam", "Adam"], ["plan", "Plan"], ["chores", "Chores"]];
  var SUBTABS = [["lunch", "Lunch and coming up"], ["lists", "Add by hand"]];

  var S = {
    code: localStorage.getItem(CODE_KEY) || "",
    tab: (location.hash || "#today").slice(1),
    data: null, cal: null, wx: null,
    dayOffset: { adam: 0, hannah: 0 },
    pending: {}, gateErr: "", calErr: "", wxErr: "",
    noteDraft: { forget: { wds: [] }, after: { wds: [] } },
    sub: "lunch", lunchEdit: null, lunchEditUntil: 0,
    photos: [], photoAt: 0
  };
  if (S.tab === "lunch" || S.tab === "lists") { S.sub = S.tab; S.tab = "plan"; }
  if (!TABS.some(function (t) { return t[0] === S.tab; })) S.tab = "today";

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
  function lockOut() { localStorage.removeItem(CODE_KEY); S.code = ""; S.data = null; render(); }
  function loadData() {
    if (!S.code) return Promise.resolve();
    var t = today();
    return rpc("jarvis_get", { p_code: S.code, p_from: addDays(t, -1), p_to: addDays(t, 45) })
      .then(function (d) { S.data = d; render(); })
      .catch(function (e) { if (/locked/.test(e.message)) lockOut(); });
  }
  function loadCal() {
    if (!S.code) return Promise.resolve();
    return fetch(CFG.url + "/functions/v1/jarvis-cal", {
      method: "POST",
      headers: { apikey: CFG.key, "Content-Type": "application/json" },
      body: JSON.stringify({ code: S.code })
    }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then(function (c) { S.cal = c; S.calErr = ""; render(); })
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
      .then(function (w) { S.wx = w; S.wxErr = ""; render(); })
      .catch(function () { S.wxErr = "Weather not reachable right now."; render(); });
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
  function removeItem(it) { S.data.items = S.data.items.filter(function (x) { return x !== it; }); render(); rpc("jarvis_item_remove", { p_code: S.code, p_id: it.id }).then(loadData, loadData); }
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
    S.noteDraft[kind] = { wds: [] };
    rpc("jarvis_note_add", args).then(loadData, loadData);
  }
  function removeNote(n) { S.data.notes = S.data.notes.filter(function (x) { return x !== n; }); render(); rpc("jarvis_note_remove", { p_code: S.code, p_id: n.id }).then(loadData, loadData); }
  function removeCountdown(c) { rpc("jarvis_countdown_remove", { p_code: S.code, p_id: c.id }).then(loadData, loadData); }

  // ---------- calendar helpers ----------
  function feed(name) { return (S.cal && S.cal[name]) || { status: "loading", events: [] }; }
  function eventsOn(name, day) { return feed(name).events.filter(function (e) { return e.date === day; }); }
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
  function hairUp(kid, day) { return (kid.hair_up_days || []).indexOf(isoDow(day)) >= 0; }
  // "Don't forget" items and after-school plans: one date, or repeating weekdays. kidId null = everyone.
  function notesFor(kind, day, kidId) {
    return ((S.data && S.data.notes) || []).filter(function (n) {
      if (n.kind !== kind || (n.kid_id || null) !== (kidId || null)) return false;
      return n.day ? (day >= n.day && day <= (n.end_day || n.day)) : (n.weekdays || []).indexOf(isoDow(day)) >= 0;
    });
  }
  // Calendar events about one kid (any calendar, title mentions the kid's name), and pickups ("Pickup ...").
  var FEEDS_ALL = ["kids", "family", "hannah", "adam"];
  function calFor(day, test) {
    var seen = {}, out = [];
    FEEDS_ALL.forEach(function (f) {
      eventsOn(f, day).forEach(function (e) {
        if (e.allDay || !test(e)) return;
        var key = e.title.toLowerCase() + e.start;
        if (seen[key]) return; seen[key] = 1; out.push(e);
      });
    });
    return out.sort(function (a, b) { return a.start.localeCompare(b.start); });
  }
  var PICKUP = /^pick\s*-?\s*up\b/i;
  function kidEvents(day, kid) {
    var re = new RegExp("\\b" + kid.name + "\\b", "i");
    return calFor(day, function (e) { return re.test(e.title) && !PICKUP.test(e.title); });
  }
  function pickups(day) { return calFor(day, function (e) { return PICKUP.test(e.title); }); }
  function evText(e, kid) {
    var t = e.title;
    if (kid) t = t.replace(new RegExp("^" + kid.name + "(\u2019s|'s)?\\s*[:\\-]?\\s*", "i"), "");
    return t + " " + hm12(e.start).replace(":00", "");
  }
  function afterLines(day, kid) {
    var id = kid ? kid.id : null;
    return notesFor("after", day, id).concat(kid ? notesFor("event", day, id) : []).map(noteText)
      .concat(kid ? kidEvents(day, kid).map(function (e) { return evText(e, kid); }) : pickups(day).filter(function (e) {
        // a pickup naming a kid shows as that kid's pickup time instead
        return !((S.data && S.data.kids) || []).some(function (k) { return new RegExp("\\b" + k.name + "\\b", "i").test(e.title); });
      }).map(function (e) { return evText(e); }));
  }
  // Pickup time for one kid: a "Pickup <kid>" calendar event, an after-school club, or the kid's usual time.
  function pickupFor(day, kid) {
    if (!schoolDay(day)) return null;
    var re = new RegExp("\\b" + kid.name + "\\b", "i");
    var ev = pickups(day).filter(function (e) { return re.test(e.title); })[0];
    if (ev) return { at: ev.start, why: /club/i.test(ev.title) ? "club" : "" };
    var n = notesFor("after", day, kid.id).filter(function (x) { return x.at && /club|pick\s*-?\s*up/i.test(x.title); })[0];
    if (n) return { at: n.at, why: /club/i.test(n.title) ? "club" : "" };
    var club = kidEvents(day, kid).filter(function (e) { return /club/i.test(e.title); })[0];
    if (club) return { at: club.end || club.start, why: "club" };
    return kid.pickup ? { at: kid.pickup, why: "" } : null;
  }
  function pickupText(p) { return p ? "Pickup " + hm12(p.at).replace(" PM", "").replace(" AM", "") + (p.why ? " (" + p.why + ")" : "") : ""; }
  // Whose event is it: a kid named in the title, else the calendar it came from.
  function whoOf(e, feedName) {
    var kids = (S.data && S.data.kids) || [];
    var k = kids.filter(function (x) { return new RegExp("\\b" + x.name + "\\b", "i").test(e.title); })[0];
    if (k) return { name: k.name, color: KID_COLOR[k.name] };
    if (WHO_COLOR[feedName]) return { name: feedName === "adam" ? "Adam" : "Hannah", color: WHO_COLOR[feedName] };
    return null;
  }
  function lunchWord(day, kid) { var b = isBuying(day, kid.id); return h("span", { cls: "lw" + (b ? " buy" : ""), text: b ? "Buying" : "Packing" }); }
  function noteText(n) { return n.title + (n.at ? " " + hm12(n.at).replace(":00", "") : ""); }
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

  function renderWx() {
    var el = document.getElementById("wx");
    el.innerHTML = "";
    if (!S.code) return;
    if (!S.wx) { el.appendChild(h("div", { cls: "wx-sum", text: S.wxErr || "" })); return; }
    var c = S.wx.current, d = S.wx.daily, hi = d.temperature_2m_max[0];
    el.className = hi < 65 ? "cold" : hi < 85 ? "warm" : "hot";
    el.appendChild(h("div", { cls: "wx-temp", text: Math.round(c.temperature_2m) + "\u00b0" }));
    el.appendChild(h("div", { cls: "wx-side" }, [
      h("div", { cls: "wx-sum", text: wxSummary(S.wx) }),
      h("div", { cls: "wx-hilo", text: (S.tab === "today" && inMorning() && dropoffText()) || ("High " + Math.round(d.temperature_2m_max[0]) + "\u00b0  Low " + Math.round(d.temperature_2m_min[0]) + "\u00b0") })
    ]));
  }

  // The next thing on Adam's and Hannah's calendars today.
  function nextUpCard() {
    var t = today(), now = nowHM(), body = [];
    [["hannah", "Hannah"], ["adam", "Adam"]].forEach(function (p) {
      var next = eventsOn(p[0], t).filter(function (e) { return !e.allDay && (e.end || e.start) > now; })[0];
      body.push(h("div", { cls: "ev" }, [
        h("div", { cls: "t", style: "color:" + WHO_COLOR[p[0]], text: p[1] }),
        h("div", { cls: "w" }, next ? [h("div", { text: next.title }), h("div", { cls: "loc", text: (next.start <= now ? "Now, until " + hm12(next.end) : hm12(next.start)) + (next.location ? ", " + next.location : "") })]
          : [h("div", { cls: "dim", text: feedNote(p[0]) || "Nothing else today" })])
      ]));
    });
    return card("Next up", body);
  }

  function countdownCard() {
    var list = (S.data && S.data.countdowns) || [], t = today();
    var body = list.length ? list.slice(0, 5).map(function (c) {
      var n = Math.round((Date.parse(c.day) - Date.parse(t)) / 864e5);
      return h("div", { cls: "cd" }, [h("div", { cls: "cd-n", text: String(n) }), h("div", null, [h("div", { cls: "cd-t", text: c.title }), h("div", { cls: "cd-d", text: n === 0 ? "Today" : n === 1 ? "day to go" : "days to go" })])]);
    }) : [h("div", { cls: "empty", text: "No countdowns yet. Add one under Lists." })];
    return card("Countdowns", body);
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
      var fg = notesFor("forget", tm, null).map(noteText);
      kids.forEach(function (k) { notesFor("forget", tm, k.id).forEach(function (n) { fg.push(k.name + ": " + noteText(n)); }); });
      if (fg.length) body.push(h("div", { cls: "fg", text: "Don't forget: " + fg.join(", ") + "." }));
    }
    eventsOn("family", tm).filter(function (e) { return !(e.allDay && SPECIAL.test(e.title)); }).forEach(function (e) { body.push(eventRow(e, tm)); });
    if (!body.length) body.push(h("div", { cls: "empty", text: "Nothing planned." }));
    return card("Tomorrow, " + DAYS[dow(tm)], body);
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
    var out = [], t = today(), now = mins(nowHM()), wd = isoDow(t), trash = CFG.trashDay || 0;
    if (trash) {
      var eve = (trash === 1 ? 7 : trash - 1);
      if (wd === eve && now >= 16 * 60) out.push(["warn", "Trash goes out tonight."]);
      if (wd === trash && now < 9 * 60) out.push(["warn", "Trash day. Is the can at the curb?"]);
    }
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
    return card("Verse of the day", [h("div", { cls: "vtext", text: v.text }), h("div", { cls: "vref", text: v.ref + (v.version ? " (" + v.version + ")" : "") })]);
  }

  // Weekends and days off: plans instead of lunch, and a look at the week ahead.
  function plansCard(title, days, skip) {
    var body = [];
    days.forEach(function (d) {
      var evs = [], seen = {};
      ["kids", "family", "adam", "hannah"].forEach(function (f) {
        eventsOn(f, d).forEach(function (e) {
          if (e.allDay && SPECIAL.test(e.title)) return;
          if (skip && skip(e)) return;
          var key = e.title.toLowerCase() + (e.start || "");
          if (seen[key]) return; seen[key] = 1;
          evs.push({ e: e, who: f });
        });
      });
      ((S.data && S.data.notes) || []).filter(function (n) { return n.kind === "event"; }).forEach(function (n) {
        if (!notesFor("event", d, n.kid_id).some(function (x) { return x === n; })) return;
        var k = ((S.data && S.data.kids) || []).filter(function (x) { return x.id === n.kid_id; })[0];
        var e = { date: d, start: n.at, end: null, allDay: !n.at, title: (k ? k.name + ": " : "") + n.title, location: "" };
        if (skip && skip(e)) return;
        evs.push({ e: e, who: "family", person: k ? { name: k.name, color: KID_COLOR[k.name] } : null });
      });
      evs.sort(function (a, b) { return (a.e.allDay ? "00:00" : a.e.start).localeCompare(b.e.allDay ? "00:00" : b.e.start); });
      if (days.length > 1) body.push(h("div", { cls: "dayhead", text: dayLabel(d) }));
      if (!evs.length) body.push(h("div", { cls: "empty", text: "Nothing planned." }));
      evs.forEach(function (x) {
        var row = eventRow(x.e, d), p = x.person !== undefined ? x.person : whoOf(x.e, x.who);
        row.classList.add("who");
        if (p) { row.style.setProperty("--who", p.color); row.querySelector(".w").appendChild(h("div", { cls: "pn", style: "color:" + p.color, text: p.name })); }
        body.push(row);
      });
    });
    return card(title, body);
  }

  function weekAheadCard() {
    var t = today(), body = [], kids = (S.data && S.data.kids) || [], shown = 0;
    for (var i = 1; i <= 7 && shown < 5; i++) {
      var d = addDays(t, i), info = schoolInfo(d), wk = dow(d) >= 1 && dow(d) <= 5;
      if (!wk) continue;
      shown++;
      var bits = [];
      if (info) bits.push(info.kind === "off" ? "No school, " + info.label.toLowerCase() : info.label);
      if (schoolDay(d)) {
        var buyers = kids.filter(function (k) { return isBuying(d, k.id); }).map(function (k) { return k.name; });
        bits.push(buyers.length ? "Buying: " + buyers.join(", ") : "All packing");
        var hair = kids.filter(function (k) { return hairUp(k, d); }).map(function (k) { return k.name; });
        if (hair.length) bits.push("Hair up: " + hair.join(", "));
      }
      var fam = eventsOn("family", d).length;
      if (fam) bits.push(fam + (fam === 1 ? " family event" : " family events"));
      body.push(h("div", { cls: "ev" }, [h("div", { cls: "t", text: DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w" }, [h("div", { cls: "wk-line", text: bits.join(". ") + "." })])]));
    }
    return card("The week ahead", body.length ? body : [h("div", { cls: "empty", text: "Nothing yet." })]);
  }

  // A family photo from the shared album, changing every minute (also keeps OLED pixels moving).
  function photoCard() {
    if (!S.photos.length) return null;
    var p = S.photos[Math.floor(Date.now() / 60000) % S.photos.length];
    // The whole photo, never cropped; a dim, blurred copy fills the leftover edges.
    var src = p.u + "=w1000-h800";
    return h("section", { cls: "card photo" }, [h("div", { cls: "pbg", style: "background-image:url('" + src + "')" }), h("img", { src: src, alt: "" })]);
  }
  function viewWeekend() {
    var t = today(), days = [t];
    if (dow(t) === 6) days.push(addDays(t, 1));
    return h("div", { cls: "stack" }, [alerts()].filter(Boolean).concat([h("div", { cls: "grid3" }, [
      h("div", { cls: "col c-wx" }, [nextUpCard(), countdownCard(), verseCard()]),
      h("div", { cls: "col c-lunch fillcol" }, [plansCard(dow(t) === 6 ? "This weekend" : "Today's plans", days), photoCard()]),
      h("div", { cls: "col c-plans" }, [weekAheadCard()])
    ])]));
  }

  // ---------- morning mode (school days, 5:30 to 8:00): one glance, no tapping ----------
  function kidMorningRow(k, t) {
    var badges = [];
    if (hairUp(k, t)) badges.push(h("span", { cls: "badge hair", text: "Hair up" }));
    var fg = notesFor("forget", t, k.id).map(noteText), pu = pickupFor(t, k);
    var lines = [];
    if (fg.length) lines.push(h("div", { cls: "fg", text: "Don't forget: " + fg.join(", ") }));
    if (pu) lines.push(h("div", { cls: "af", text: pickupText(pu) }));
    return h("div", { cls: "kid kidm" }, [
      h("img", { src: KID_IMG[k.name] || "", alt: "" }),
      h("div", { style: "flex:1;min-width:0" }, [h("div", { cls: "nm", style: "color:" + (KID_COLOR[k.name] || "var(--ink)") }, [k.name].concat(badges))].concat(lines)),
      lunchWord(t, k)
    ]);
  }
  function morningKidsCard() {
    var t = today(), kids = (S.data && S.data.kids) || [], dress = dressDay(t), body = [];
    var info = schoolInfo(t);
    if (info && info.kind === "half") body.push(h("div", { cls: "banner", text: info.label }));
    if (dress.length) body.push(h("div", { cls: "banner", text: "Special day: " + dress.join(", ") }));
    var fgAll = notesFor("forget", t, null).map(noteText), afAll = afterLines(t, null);
    if (fgAll.length) body.push(h("div", { cls: "fg big", text: "Don't forget: " + fgAll.join(", ") }));
    if (afAll.length) body.push(h("div", { cls: "af big", text: afAll.join(", ") }));
    kids.forEach(function (k) { body.push(kidMorningRow(k, t)); });
    return card("This morning", body, "mkids");
  }
  function dropoffText() {
    var w = S.wx; if (!w || !w.hourly) return null;
    var steps = CFG.morning || [], leave = (steps.filter(function (x) { return x.leave; })[0] || { at: "07:20" }).at;
    var H = +leave.slice(0, 2), want = today() + "T" + (H < 10 ? "0" : "") + H + ":00", i = w.hourly.time.indexOf(want);
    if (i < 0) return null;
    var temp = Math.round(w.hourly.temperature_2m[i]), rain = Math.max(w.hourly.precipitation_probability[i] || 0, w.hourly.precipitation_probability[i + 1] || 0);
    return "Drop-off " + temp + "\u00b0. " + (temp < 45 ? "Heavy coats." : temp < 60 ? "Grab a jacket." : "No jacket.") + (rain >= 40 ? " Umbrella." : "");
  }
  function viewMorning() {
    var t = today();
    var timer = morningTimer(true), al = alerts();
    if (timer && al) { al.classList.add("in-timer"); timer.appendChild(al); }
    var top = [timer || al].filter(Boolean);
    var sched = plansCard("Today's schedule", [t], function (e) { return !e.allDay && PICKUP.test(e.title); });
    // Phone: kids, then the schedule, then the verse. Tablet: verse under the kids.
    var grid = window.innerWidth <= 860
      ? h("div", { cls: "col" }, [morningKidsCard(), sched, verseCard(true)])
      : h("div", { cls: "grid-m" }, [h("div", { cls: "col" }, [morningKidsCard()]), h("div", { cls: "col" }, [sched])]);
    // Tablet: the verse runs the full width along the bottom, in bigger type.
    var verse = window.innerWidth > 860 ? verseCard(true) : null;
    if (verse) verse.classList.add("verse-wide");
    return h("div", { cls: "stack" }, top.concat([grid, verse]).filter(Boolean));
  }
  function afterSchoolCard(day) {
    var kids = (S.data && S.data.kids) || [], body = [];
    afterLines(day, null).forEach(function (x) { body.push(h("div", { cls: "af big", text: x })); });
    kids.forEach(function (k) {
      var pu = pickupFor(day, k);
      var act = notesFor("after", day, k.id).filter(function (n) { return !/club|pick\s*-?\s*up/i.test(n.title); }).map(noteText)
        .concat(notesFor("event", day, k.id).map(noteText))
        .concat(kidEvents(day, k).filter(function (e) { return !/club/i.test(e.title); }).map(function (e) { return evText(e, k); }));
      if (!pu && !act.length) return;
      body.push(h("div", { cls: "ev" }, [h("div", { cls: "t", style: "color:" + (KID_COLOR[k.name] || "var(--ink)"), text: k.name }),
        h("div", { cls: "w" }, [pu ? h("div", { text: pickupText(pu) }) : null, act.length ? h("div", { cls: "loc", text: act.join(", ") }) : null])]));
    });
    return body.length ? card("After school", body) : null;
  }

  function viewToday() {
    if (!schoolDay(today())) return viewWeekend();
    if (inMorning() || /[?&]morning\b/.test(location.search)) return viewMorning();
    var top = [morningTimer(), alerts()].filter(Boolean);
    // After drop-off: lunches are packed and kids are dressed, so the middle is the rest of today's schedule.
    var grid = h("div", { cls: "grid3" }, [
      h("div", { cls: "col c-wx" }, [nextUpCard(), countdownCard(), verseCard()]),
      h("div", { cls: "col c-lunch fillcol" }, [plansCard("Rest of today", [today()], function (e) { return (!e.allDay && PICKUP.test(e.title)) || (!e.allDay && e.end && e.end <= nowHM()); }), photoCard()]),
      h("div", { cls: "col c-plans" }, [afterSchoolCard(today()), tomorrowCard()])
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
          if (re.test(e.title) && !out.some(function (x) { return x.e.title === e.title && x.d === d; })) out.push({ e: e, d: d, r: r, n: i });
        });
      }
    });
    return out.sort(function (a, b) { return a.d.localeCompare(b.d); });
  }
  function prepCard(name) {
    var list = prepFor(name);
    if (!list.length) return null;
    return card("Get ready", list.map(function (x) {
      return h("div", { cls: "prep" }, [h("div", { cls: "pt", text: x.r.note }),
        h("div", { cls: "dim", text: x.e.title + ", " + (x.n === 0 ? "today" : x.n === 1 ? "tomorrow" : DAYS[dow(x.d)]) + (x.e.allDay ? "" : " " + hm12(x.e.start)) })]);
    }));
  }
  function weekCard(name) {
    var t = today(), body = [];
    for (var i = 1; i <= 7; i++) {
      var d = addDays(t, i), evs = eventsOn(name, d).filter(function (e) { return !e.allDay; }), all = eventsOn(name, d).filter(function (e) { return e.allDay; });
      var bits = all.map(function (e) { return e.title; }).concat(evs.slice(0, 3).map(function (e) { return e.title + " " + hm12(e.start).replace(":00", ""); }));
      if (evs.length > 3) bits.push("+" + (evs.length - 3) + " more");
      body.push(h("div", { cls: "ev wk" }, [h("div", { cls: "t", text: DAYS[dow(d)].slice(0, 3) }), h("div", { cls: "w" }, [h("div", { cls: bits.length ? "wk-line" : "wk-line dim", text: bits.length ? bits.join(". ") : "Open" })])]));
    }
    return card("Next 7 days", body);
  }
  function viewPerson(name, label) {
    var off = S.dayOffset[name], day = addDays(today(), off);
    var evs = eventsOn(name, day), note = feedNote(name);
    var nav = h("div", { cls: "daynav" }, [
      h("button", { text: "\u2039", disabled: off <= 0, "aria-label": "Previous day", onclick: function () { S.dayOffset[name] = Math.max(0, off - 1); render(); } }),
      h("div", { cls: "lbl", text: dayLabel(day) }),
      h("button", { text: "\u203a", disabled: off >= 7, "aria-label": "Next day", onclick: function () { S.dayOffset[name] = Math.min(7, off + 1); render(); } })
    ]);
    var body = [nav];
    if (evs.length) body = body.concat(evs.map(function (e) { var r = eventRow(e, day); r.classList.add("who"); r.style.setProperty("--who", WHO_COLOR[name]); return r; }));
    else body.push(h("div", { cls: "empty", text: note || "Nothing on the calendar." }));
    return h("div", { cls: "grid2" }, [
      card(label + "'s schedule", body),
      h("div", { cls: "col" }, [prepCard(name), weekCard(name)].filter(Boolean))
    ]);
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
        if (ed !== k.id) return h("td", { cls: "lc" }, [lunchWord(day, k)]);
        return h("td", { cls: "lc" }, [h("button", { cls: "pill" + (buy ? " buy" : ""), text: buy ? "Buying" : "Packing", onclick: function () { S.lunchEditUntil = Date.now() + 180000; setLunch(day, k.id, buy ? "pack" : "buy"); } })]);
      }))));
      prevWeek = wk;
    }
    return h("div", { cls: "lgrid" }, [
      card("Lunch, next five weeks", [pick, h("table", { cls: "month" + (ed ? " editing" : "") }, [head].concat(rows))]),
      h("div", { cls: "col" }, [comingUpCard(), foodCard()])
    ]);
  }
  // Everything added for the days ahead (mostly by Hannah's Claude), so it can be checked and removed.
  var KIND_LABEL = { special: "Special day", forget: "Don't forget", after: "After school", event: "Event" };
  function comingUpCard() {
    var kids = (S.data && S.data.kids) || [], t = today(), until = addDays(t, 30);
    var who = function (id) { var k = kids.filter(function (x) { return x.id === id; })[0]; return k ? k.name : "Everyone"; };
    var notes = ((S.data && S.data.notes) || []).filter(function (n) { return !n.day || ((n.end_day || n.day) >= t && n.day <= until); })
      .sort(function (a, b) { return (a.day || "0").localeCompare(b.day || "0"); });
    var body = notes.map(function (n) {
      var k = kids.filter(function (x) { return x.id === n.kid_id; })[0];
      var when = n.day ? shortDate(n.day) + (n.end_day ? " to " + shortDate(n.end_day) : "") : noteWhen(n);
      return h("div", { cls: "item" }, [
        h("div", { style: "flex:1" }, [h("div", { cls: "tt" }, [h("span", { cls: "kl", text: KIND_LABEL[n.kind] + ": " }), noteText(n)]),
          h("div", { cls: "dim" }, [h("span", { style: k ? "color:" + KID_COLOR[k.name] : "", text: who(n.kid_id) }), ". " + when + (n.source ? ". " + n.source : "")])]),
        h("button", { cls: "x", "aria-label": "Remove", text: "\u00d7", onclick: function () { removeNote(n); } })
      ]);
    });
    if (!body.length) body.push(h("div", { cls: "empty", text: "Nothing yet. Ask Claude to add things from a newsletter or bulletin, or use Add by hand." }));
    return card("Coming up", body);
  }
  function setFood(kid, food, likes) { rpc("jarvis_food_set", { p_code: S.code, p_kid: kid, p_food: food, p_likes: likes }).then(loadData, loadData); }
  function removeFood(f) { S.data.food = S.data.food.filter(function (x) { return x !== f; }); render(); rpc("jarvis_food_remove", { p_code: S.code, p_id: f.id }).then(loadData, loadData); }
  function foodCard() {
    var kids = (S.data && S.data.kids) || [], food = (S.data && S.data.food) || [], body = [];
    kids.forEach(function (k) {
      var mine = food.filter(function (f) { return f.kid_id === k.id; });
      var chip = function (f) { return h("button", { cls: "fchip" + (f.likes ? " yes" : " no"), text: f.food + "  \u00d7", "aria-label": "Remove " + f.food, onclick: function () { removeFood(f); } }); };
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
        h("button", { cls: "x", "aria-label": "Remove", text: "\u00d7", onclick: function () { removeItem(it); } })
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
        h("button", { cls: "x", "aria-label": "Remove", text: "\u00d7", onclick: function () { removeNote(n); } })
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
        h("button", { cls: "x", "aria-label": "Remove", text: "\u00d7", onclick: function () { removeNote(n); } })
      ]);
    }));
  }

  function viewLists() {
    var cds = (S.data && S.data.countdowns) || [];
    var tIn = h("input", { type: "text", placeholder: "Event name", maxlength: "80" });
    var dIn = h("input", { type: "date", min: today() });
    var cdBody = cds.map(function (c) {
      return h("div", { cls: "item" }, [h("div", { style: "flex:1", text: c.title }), h("div", { cls: "dim", text: shortDate(c.day) }), h("button", { cls: "x", "aria-label": "Remove", text: "\u00d7", onclick: function () { removeCountdown(c); } })]);
    });
    if (!cdBody.length) cdBody.push(h("div", { cls: "empty", text: "No countdowns yet." }));
    cdBody.push(h("div", { cls: "add" }, [tIn, dIn, h("button", { text: "Add", onclick: function () { addCountdown(tIn, dIn); } })]));
    return h("div", { cls: "grid2" }, [
      noteCard("forget", "Don't forget", "Things to remember on certain days, like gym clothes or a library book."),
      noteCard("after", "After school", "Pickups, clubs and practices by day."),
      listCard("todo", "Family to-dos", "Add a to-do"),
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
    if (!choreFrame) choreFrame = h("iframe", { cls: "chores-frame", src: CFG.choreUrl, title: "Chore Royale" });
    return choreFrame;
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
  function renderTabs() {
    var nav = document.getElementById("tabs");
    nav.innerHTML = "";
    if (!S.code) return;
    TABS.forEach(function (t) {
      nav.appendChild(h("button", { cls: S.tab === t[0] ? "on" : "", text: t[1], onclick: function () { S.tab = t[0]; location.hash = t[0]; render(); window.scrollTo(0, 0); } }));
    });
  }
  function renderClock() {
    var p = parts(new Date());
    document.getElementById("time").textContent = hm12(p.hour + ":" + p.minute);
    document.getElementById("date").textContent = longDate(today());
  }
  function render() {
    renderClock(); renderTabs(); renderWx();
    var view = document.getElementById("view");
    var focused = document.activeElement;
    if (focused && focused.tagName === "INPUT" && focused.value && view.contains(focused)) return; // don't wipe what someone is typing
    var next;
    if (!S.code) next = viewGate();
    else if (S.tab === "plan") next = viewPlan();
    else if (S.tab === "adam") next = viewPerson("adam", "Adam");
    else if (S.tab === "hannah") next = viewPerson("hannah", "Hannah");
    else if (S.tab === "chores") next = viewChores();
    else next = viewToday();
    if (view.firstChild === next) return;
    view.innerHTML = "";
    view.appendChild(next);
    // A long verse could push the morning view past the tablet's screen: shrink just the verse until it fits.
    var vw = view.querySelector(".verse-wide .vtext");
    for (var px = 25; vw && px > 19 && document.documentElement.scrollHeight > window.innerHeight; px--) vw.style.fontSize = (px - 1) + "px";
    // A busy day can still push it off: drop the latest schedule rows and say how many are left out.
    var rows = view.querySelectorAll(".grid-m .ev"), cut = 0, more = null;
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
  }

  // ---------- burn-in care ----------
  // 1) The whole page drifts a few pixels every 2 minutes.
  // 2) Every 20 minutes the screen fades to black for a moment, then redraws fresh data.
  // 3) 10 PM to 6 AM: a dim clock that wanders, nothing else. A tap wakes the full page for 2 minutes.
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
    var H = +parts(new Date()).hour;
    var night = (H >= 22 || H < 6) && Date.now() > wakeUntil && !/[?&]awake\b/.test(location.search);
    var n = document.getElementById("night");
    n.hidden = !night;
    if (night) {
      var c = document.getElementById("nightclock");
      c.textContent = hm12(nowHM());
      c.style.left = Math.round(10 + Math.random() * 60) + "%";
      c.style.top = Math.round(10 + Math.random() * 70) + "%";
    }
  }
  document.getElementById("night").addEventListener("click", function () { wakeUntil = Date.now() + 120000; nightCheck(); });

  function loadVerse() {
    if (!S.code) return;
    var v = S.data && S.data.verse;
    if (v && v.date === today()) return;
    fetch(CFG.url + "/functions/v1/jarvis-verse", { method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json" }, body: JSON.stringify({ code: S.code }) })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && j.text && S.data) { S.data.verse = j; render(); } })
      .catch(function () {});
  }
  function refreshAll() { loadData().then(loadVerse); loadCal(); loadWx(); loadPhotos(); }

  // ---------- start ----------
  window.addEventListener("hashchange", function () { var t = location.hash.slice(1); if (t && t !== S.tab && TABS.some(function (x) { return x[0] === t; })) { S.tab = t; render(); } });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refreshAll(); });
  render();
  refreshAll();
  setInterval(loadData, 30000);
  setInterval(loadCal, 10 * 60000);
  setInterval(loadPhotos, 30 * 60000);
  setInterval(loadWx, 30 * 60000);
  setInterval(function () { renderClock(); nightCheck(); if (S.tab === "today") render(); }, 30000);
  setInterval(function () { if (S.tab !== "lists") render(); }, 60000); // keeps past events greying out
  setInterval(shift, 2 * 60000);
  setInterval(sweep, 20 * 60000);
  setTimeout(function () { location.reload(); }, 6 * 3600000);
  nightCheck();
})();
