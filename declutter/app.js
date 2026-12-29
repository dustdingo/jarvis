(function () {
  "use strict";
  var CFG = window.JARVIS_CONFIG;
  var CODE_KEY = "cc_code"; // shared with Jarvis and Chore Royale: one family code unlocks all three
  var app = document.getElementById("app"), sheet = document.getElementById("sheet"), toast = document.getElementById("toast");
  var S = {
    code: localStorage.getItem(CODE_KEY) || "",
    me: localStorage.getItem("declutter_me") || "",
    all: localStorage.getItem("declutter_all") === "1",
    data: null, plan: null, good: "null", err: "", offline: false, pick: null
  };
  if (self !== top) document.documentElement.classList.add("jarvis"); // inside Jarvis's Declutter tab: dark, no title bar
  var writes = 0, version = 0, toastTimer;

  // ---------- small helpers ----------
  function h(tag, attrs) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else if (k === "text") el.textContent = v;
      else if (k === "value") el.value = v;
      else el.setAttribute(k, v === true ? "" : v);
    });
    for (var i = 2; i < arguments.length; i++) [].concat(arguments[i]).forEach(function (c) { if (c != null && c !== false) el.append(c); });
    return el;
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function iso(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function date(s) { var p = s.split("-"); return new Date(+p[0], p[1] - 1, +p[2], 12); }
  function plus(s, n) { var d = date(s); d.setDate(d.getDate() + n); return iso(d); }
  function today() { return iso(new Date()); }
  function saturday() { return plus(today(), 6 - new Date().getDay()); } // this Saturday, today included
  function fmt(s, o) { return date(s).toLocaleDateString("en-US", o); }
  function short(s) { return fmt(s, { month: "short", day: "numeric" }); }
  function long(s) { return fmt(s, { weekday: "long", month: "long", day: "numeric" }); }
  function room(id) { return S.data.rooms.filter(function (r) { return r.id === id; })[0]; }
  function done(list) { return list.filter(function (t) { return t.done_at; }).length; }
  function who() { return S.me === "Both" ? null : S.me; } // a shared screen doesn't know who tapped
  function mine(t) { return S.all || !who() || t.owner === "Shared" || t.owner === S.me; }
  function where(t) { // "Garage large shelving", "Kitchen", "Adam's dresser"
    var r = room(t.room).name;
    return !t.grp || /^(Cabinets|Late fall|Added later)/.test(t.grp) ? r : t.grp;
  }

  // ---------- data ----------
  function rpc(name, args) {
    args.p_code = S.code;
    return fetch(CFG.url + "/rest/v1/rpc/" + name, {
      method: "POST", headers: { apikey: CFG.key, "Content-Type": "application/json" }, body: JSON.stringify(args), keepalive: true // finishes even if the page closes
    }).then(function (r) {
      return r.text().then(function (t) {
        var b = t ? JSON.parse(t) : null;
        if (!r.ok) throw new Error((b && b.message) || "HTTP " + r.status);
        return b;
      });
    });
  }
  function busy() { // don't redraw under someone who is typing
    var a = document.activeElement;
    return sheet.open || !!app.querySelector(".arrange") || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function load() {
    if (!S.code) return Promise.resolve();
    var v = version;
    return rpc("declutter_get", {}).then(function (d) {
      if (v !== version || writes) return; // something changed here while this was on its way
      var fresh = JSON.stringify(d), same = !S.offline && fresh === JSON.stringify(S.data);
      S.offline = false; S.good = fresh;
      if (same) return;
      S.data = d;
      if (!busy()) render();
    }).catch(function (e) {
      if (/locked/.test(e.message)) { localStorage.removeItem(CODE_KEY); S.code = ""; S.data = null; sheet.close(); render(); }
      else if (!S.offline) { S.offline = true; if (!busy()) render(); }
    });
  }
  function loadPlan() {
    if (S.code && !(S.plan && busy())) rpc("declutter_floor", {}).then(function (p) { if (S.plan && busy()) return; S.plan = p; if (p && S.data && !busy()) render(); }).catch(function () {});
  }
  // Show the change right away, save it, then read back what the other person may have changed.
  function save(name, args) {
    version++; writes++; render();
    return rpc(name, args).then(function () { writes--; return load(); }, function (e) {
      writes--;
      if (!writes) { S.data = JSON.parse(S.good); render(); } // put back what the list really says
      say(/locked/.test(e.message) ? "Please enter the family code again." : "That didn't save. Check your connection and try again.");
      return load();
    });
  }
  function setDone(t, on) {
    t.done_at = on ? new Date().toISOString() : null; t.done_by = on ? who() : null;
    if (on) {
      var rest = S.data.tasks.filter(function (x) { return x.room === t.room && onMap(x) && !x.done_at; }), acts = [["Undo", function () { setDone(find(t.id) || t, false); }]];
      S.glow = t.id;
      if (S.plan && location.hash !== "#house") acts.push(["See the house", function () { location.hash = "house"; }]);
      say(rest.length || !onMap(t) ? "Done: " + t.title : room(t.room).name + " is all done!", acts);
    }
    save("declutter_done", { p_id: t.id, p_done: on, p_who: who() });
  }
  function find(id) { return S.data.tasks.filter(function (t) { return t.id === id; })[0]; }
  function patch(t, p) { Object.assign(t, p); return save("declutter_task_set", { p_id: t.id, p_patch: p }); }
  function removeTask(t) {
    S.data.tasks = S.data.tasks.filter(function (x) { return x.id !== t.id; });
    save("declutter_task_set", { p_id: t.id, p_patch: { removed: true } });
    say("Removed: " + t.title, [["Undo", function () { save("declutter_task_set", { p_id: t.id, p_patch: { removed: false } }); }]]);
  }
  function say(msg, acts) {
    clearTimeout(toastTimer);
    toast.replaceChildren(h("span", { text: msg }));
    (acts || []).forEach(function (a) { toast.append(h("button", { type: "button", text: a[0], onclick: function () { toast.hidden = true; a[1](); } })); });
    toast.hidden = false;
    toastTimer = setTimeout(function () { toast.hidden = true; }, 9000);
  }
  function twice(label, sure, cls, fn) { // needs a second tap
    var b = h("button", { type: "button", class: cls, text: label }), t;
    b.addEventListener("click", function () {
      if (b.dataset.sure) { clearTimeout(t); fn(); return; }
      b.dataset.sure = 1; b.textContent = sure; b.classList.add("sure", "warn");
      t = setTimeout(function () { delete b.dataset.sure; b.textContent = label; b.classList.remove("sure", "warn"); }, 5000);
    });
    return b;
  }

  // ---------- pieces ----------
  var CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function row(t, opt) {
    opt = opt || {};
    var box = h("span", { class: "box" }); box.innerHTML = CHECK;
    var meta = h("span", { class: "m" });
    if (t.done_at) meta.append("Done" + (t.done_by ? " by " + t.done_by : "") + ", " + short(iso(new Date(t.done_at))));
    else {
      if (opt.where) meta.append(where(t) + ", ");
      meta.append(h("span", { class: t.owner, text: t.owner }));
      if (!opt.noDate) meta.append(", " + short(t.day));
      if (t.note) meta.append(", has a note");
    }
    return h("div", { class: "task" + (t.done_at ? " done" : "") },
      h("button", { type: "button", class: "chk", role: "checkbox", "aria-checked": String(!!t.done_at), "aria-label": where(t) + ": " + t.title, "data-k": "c" + t.id, onclick: function () { setDone(t, !t.done_at); } }, box),
      h("button", { type: "button", class: "open", "data-k": "o" + t.id, onclick: function () { edit(t); } }, h("span", { class: "t", text: t.title }), meta));
  }
  function bar(n, of) { var i = h("i"); i.style.width = (of ? n / of * 100 : 0) + "%"; return h("span", { class: "bar" }, i); }
  function filter() {
    if (!who()) return null; // a shared screen always shows everyone's
    function chip(label, all) {
      return h("button", { type: "button", class: "chip", "aria-pressed": String(S.all === all), "data-k": "f" + all, text: label, onclick: function () {
        S.all = all; S.pick = null; localStorage.setItem("declutter_all", all ? "1" : "0"); render();
      } });
    }
    return h("div", { class: "filter", role: "group", "aria-label": "Whose tasks" }, chip("Mine and shared", false), chip("Everyone's", true));
  }
  function choices(name, opts, val) { // big radio buttons
    var f = h("div", { class: "row" });
    opts.forEach(function (o) {
      f.append(h("button", { type: "button", class: "chip", "aria-pressed": String(o[0] === val), text: o[1], onclick: function (e) {
        f.dataset.v = o[0];
        [].forEach.call(f.children, function (c) { c.setAttribute("aria-pressed", String(c === e.currentTarget)); });
      } }));
    });
    f.dataset.v = val; f.setAttribute("role", "group"); f.setAttribute("aria-label", name);
    return f;
  }
  function edit(t) {
    var title = h("input", { value: t.title, maxlength: 120, required: true });
    var day = h("input", { type: "date", value: t.day, required: true });
    var note = h("textarea", { rows: 2, maxlength: 1000, value: t.note });
    var owner = choices("Who has it", [["Adam", "Adam"], ["Hannah", "Hannah"], ["Shared", "Shared"]], t.owner);
    var sat = saturday();
    function quick(label, d) { return h("button", { type: "button", class: "chip", text: label, onclick: function () { day.value = d; } }); }
    sheet.replaceChildren(h("form", { method: "dialog", onsubmit: function (e) {
      e.preventDefault();
      var p = {}, n = { title: title.value.trim(), day: day.value, note: note.value.trim(), owner: owner.dataset.v };
      if (!n.title) { title.focus(); return; }
      Object.keys(n).forEach(function (k) { if (n[k] !== t[k]) p[k] = n[k]; });
      sheet.close();
      if (Object.keys(p).length) patch(find(t.id) || t, p);
    } },
      h("h2", { id: "sheet-title", text: where(t) }),
      h("label", {}, "Task", title),
      h("fieldset", {}, h("legend", { text: "When" }), h("div", { class: "row" }, quick("This Saturday", sat), quick("Next Saturday", plus(sat, 7)), quick("A month later", plus(t.day, 28))), h("label", { style: "margin-top:10px" }, "Date", day)),
      h("fieldset", {}, h("legend", { text: "Who has it" }), owner),
      h("label", {}, "Note", note),
      h("div", { class: "foot" }, twice("Remove", "Tap again to remove", "btn alt", function () { sheet.close(); removeTask(t); }),
        h("div", { class: "row" }, h("button", { type: "button", class: "btn alt", text: "Cancel", onclick: function () { sheet.close(); } }), h("button", { class: "btn", text: "Save" })))));
    sheet.showModal(); sheet.querySelector("h2").tabIndex = -1; sheet.querySelector("h2").focus();
  }

  // ---------- floor plan ----------
  // Every room is cut into even pieces, one per task. A piece turns green when its task is done.
  function onMap(t) { return !/^Late fall/.test(t.grp); } // a decision for later, not a spot in the room
  function area(p) { for (var a = 0, i = 0, j = p.length - 1; i < p.length; j = i++) a += p[j][0] * p[i][1] - p[i][0] * p[j][1]; return Math.abs(a / 2); }
  function slice(p, ax, at, keep) { // the part of p on one side of a straight cut
    var out = [];
    p.forEach(function (b, i) {
      var a = p[(i + p.length - 1) % p.length], A = (a[ax] - at) * keep, B = (b[ax] - at) * keep;
      if ((A < 0) !== (B < 0)) { var k = A / (A - B); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
      if (B >= 0) out.push(b);
    });
    return out;
  }
  function pieces(p, list) {
    if (list.length < 2) return list.length ? [{ t: list[0], p: p }] : [];
    var lo = [0, 1].map(function (k) { return Math.min.apply(null, p.map(function (q) { return q[k]; })); });
    var hi = [0, 1].map(function (k) { return Math.max.apply(null, p.map(function (q) { return q[k]; })); });
    var ax = hi[0] - lo[0] >= hi[1] - lo[1] ? 0 : 1, half = Math.ceil(list.length / 2), want = area(p) * half / list.length;
    for (var a = lo[ax], b = hi[ax], n = 0; n < 24; n++) { var m = (a + b) / 2; if (area(slice(p, ax, m, -1)) < want) a = m; else b = m; }
    return pieces(slice(p, ax, a, -1), list.slice(0, half)).concat(pieces(slice(p, ax, a, 1), list.slice(half)));
  }
  function svg(tag, attrs, text) {
    var el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) el.setAttribute(k, attrs[k]); });
    if (text) el.textContent = text;
    return el;
  }
  function pts(p) { return p.map(function (q) { return q[0].toFixed(2) + "," + q[1].toFixed(2); }).join(" "); }
  function spaceTasks(sp) {
    function picked(x, t) { return (x.pick || []).some(function (k) { return k === t.grp || k === t.title; }); }
    var all = [].concat.apply([], S.plan.floors.map(function (f) { return f.spaces; })).filter(function (x) { return x.room === sp.room && x.pick; });
    return S.data.tasks.filter(function (t) {
      return t.room === sp.room && onMap(t) && (sp.pick ? picked(sp, t) : !all.some(function (x) { return picked(x, t); }));
    });
  }
  function drawSpace(g, sp, one) {
    if (placed(sp.room)) g.append(svg("polygon", { points: pts(sp.poly), class: "floor" }));
    else drawPieces(g, sp.poly, spaceTasks(sp), one);
  }
  function drawPieces(g, poly, list, one) {
    pieces(poly, list).forEach(function (x) {
      var el = svg("polygon", { points: pts(x.p), class: "pc" + (x.t.done_at ? " on" : "") + (x.t.done_at && x.t.id === S.glow ? " glow" : "") });
      el.append(svg("title", {}, where(x.t) + ": " + x.t.title + (x.t.done_at ? " (done)" : "")));
      if (one) el.addEventListener("click", function () { edit(x.t); });
      g.append(el);
    });
  }
  // Once someone has shown where a room's sections are, they are drawn there instead of as even pieces.
  function bounds(p) {
    var xs = p.map(function (q) { return q[0]; }), ys = p.map(function (q) { return q[1]; }), x = Math.min.apply(null, xs), y = Math.min.apply(null, ys);
    return [x, y, Math.max.apply(null, xs) - x, Math.max.apply(null, ys) - y];
  }
  function spacesOf(id) { return [].concat.apply([], S.plan.floors.map(function (f) { return f.spaces; })).filter(function (s) { return s.room === id; }); }
  function placed(id) { return S.plan.spots && S.plan.spots[id]; }
  function sections(id) { // a shelf or dresser is one section; loose tasks ("Desk", "Pantry") are one each
    var out = [], by = {}, saved = placed(id) || {}, sps = spacesOf(id), name = room(id).name.toLowerCase();
    S.data.tasks.forEach(function (t) {
      if (t.room !== id || !onMap(t)) return;
      var loose = !t.grp || t.grp.toLowerCase() === name || /^(Cabinets|Added later)/.test(t.grp), k = loose ? t.id : t.grp;
      if (!by[k]) out.push(by[k] = { key: k, name: loose ? t.title : t.grp, tasks: [] });
      by[k].tasks.push(t);
    });
    var open = sps.filter(function (s) { return !s.pick; }).sort(function (a, b) { return area(b.poly) - area(a.poly); })[0] || sps[0], groups = [];
    out.forEach(function (o) {
      var sp = sps.filter(function (s) { return (s.pick || []).some(function (k) { return k === o.name; }); })[0] || open;
      var g = groups.filter(function (x) { return x.sp === sp; })[0];
      if (!g) groups.push(g = { sp: sp, list: [] });
      g.list.push(o);
    });
    groups.forEach(function (g) { // anything not placed yet waits in a tidy grid
      var b = bounds(g.sp.poly), cols = Math.min(g.list.length, Math.max(1, Math.round(Math.sqrt(g.list.length * b[2] / b[3])))), rows = Math.ceil(g.list.length / cols), cw = b[2] / cols, ch = b[3] / rows;
      g.list.forEach(function (o, i) {
        o.r = saved[o.key] || [b[0] + cw * (i % cols + .15), b[1] + ch * (Math.floor(i / cols) + .15), cw * .7, ch * .7];
      });
    });
    return out;
  }
  function box4(r) { return [[r[0], r[1]], [r[0] + r[2], r[1]], [r[0] + r[2], r[1] + r[3]], [r[0], r[1] + r[3]]]; }
  function drawSections(to, id, one) { var g = svg("g", { class: "at" }); to.append(g); sections(id).forEach(function (o) { drawPieces(g, box4(o.r), o.tasks, one); }); }
  function house() {
    if (!S.plan) return null;
    var box = h("div", { class: "house" });
    var W = Math.max.apply(null, S.plan.floors.map(function (f) { return f.w; }));
    S.plan.floors.forEach(function (f) {
      var names = {}, el = svg("svg", { viewBox: "0 0 " + f.w + " " + f.h, role: "img", style: "width:" + (f.w / W * 100) + "%" });
      f.spaces.forEach(function (sp) {
        if (!sp.room || !room(sp.room)) { el.append(svg("polygon", { points: pts(sp.poly), class: "other" })); return; }
        var all = S.data.tasks.filter(function (t) { return t.room === sp.room && onMap(t); }), n = done(all), full = all.length && n === all.length;
        names[sp.room] = room(sp.room).name + ", " + n + " of " + all.length + " done";
        var g = svg("g", { class: "spot" + (full ? " full" : "") });
        g.addEventListener("click", function () { location.hash = "room/" + sp.room; });
        drawSpace(g, sp);
        el.append(g);
      });
      Object.keys(names).filter(placed).forEach(function (id) {
        var all = S.data.tasks.filter(function (t) { return t.room === id && onMap(t); }), g = svg("g", { class: "spot" + (all.length && done(all) === all.length ? " full" : "") });
        g.addEventListener("click", function () { location.hash = "room/" + id; });
        drawSections(g, id); el.append(g);
      });
      el.append(svg("path", { d: f.walls, class: "wall", "fill-rule": "evenodd" }));
      f.spaces.forEach(function (sp) {
        if (!sp.label || !room(sp.room)) return;
        var xs = sp.poly.map(function (q) { return q[0]; }), ys = sp.poly.map(function (q) { return q[1]; });
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        var x = (x0 + x1) / 2, y = (y0 + y1) / 2, tight = x1 - x0 < 6, all = S.data.tasks.filter(function (t) { return t.room === sp.room && onMap(t); }), n = done(all), full = all.length && n === all.length;
        var side = tight && y1 - y0 > 9;
        el.append(svg("text", { x: x, y: tight ? y + .8 : y - .1, class: "lbl" + (full ? " full" : ""), transform: side ? "rotate(-90 " + x + " " + y + ")" : null }, sp.label));
        if (!tight) el.append(svg("text", { x: x, y: y + 2.3, class: "lbl" + (full ? " full" : "") }, full ? "Done" : n + "/" + all.length));
      });
      el.setAttribute("aria-label", f.name + ". " + Object.keys(names).map(function (k) { return names[k]; }).join(". "));
      box.append(h("figure", {}, el, h("figcaption", { text: f.name })));
    });
    return box;
  }
  function roomMap(id) { // one room, larger; tap a piece to open its task
    if (!S.plan) return null;
    var sps = [].concat.apply([], S.plan.floors.map(function (f) { return f.spaces; })).filter(function (s) { return s.room === id; });
    if (!sps.length) return null;
    var P = [].concat.apply([], sps.map(function (s) { return s.poly; })), xs = P.map(function (q) { return q[0]; }), ys = P.map(function (q) { return q[1]; });
    var x = Math.min.apply(null, xs), y = Math.min.apply(null, ys), w = Math.max.apply(null, xs) - x, ht = Math.max.apply(null, ys) - y;
    var el = svg("svg", { viewBox: [x - .3, y - .3, w + .6, ht + .6].join(" "), role: "img", class: "one", "aria-label": room(id).name + " floor plan. Green pieces are done." });
    sps.forEach(function (s) { drawSpace(el, s, true); el.append(svg("polygon", { points: pts(s.poly), class: "edge" })); });
    if (placed(id)) drawSections(el, id, true);
    return h("figure", { class: "onebox" }, el, h("figcaption", {}, "Each piece is one task. ", h("a", { href: "#arrange/" + id, text: placed(id) ? "Move things" : "Show where things are" })));
  }
  function arrangePage(r) { // drag each section to its real spot; every change saves itself
    var list = sections(r.id), sps = spacesOf(r.id), floor = S.plan.floors.filter(function (f) { return f.spaces.indexOf(sps[0]) >= 0; })[0];
    var b = bounds([].concat.apply([], sps.map(function (s) { return s.poly; }))), M = 1, big = Math.max(b[2], b[3] * .8) * .055, sel = list[0], timer;
    var el = svg("svg", { viewBox: [b[0] - M, b[1] - M, b[2] + 2 * M, b[3] + 2 * M].join(" "), class: "arrange", role: "group", "aria-label": r.name + " floor plan" });
    var layer = svg("g", {}), names = h("div", { class: "names" });
    sps.forEach(function (s) { el.append(svg("polygon", { points: pts(s.poly), class: "floor" })); });
    el.append(svg("path", { d: floor.walls, class: "wall", "fill-rule": "evenodd" }), layer);
    function snap(n) { return Math.round(n * 4) / 4; }
    function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
    function put(o, x, y, w, d) {
      w = clamp(snap(w), .75, b[2]); d = clamp(snap(d), .75, b[3]);
      o.r = [clamp(snap(x), b[0], b[0] + b[2] - w), clamp(snap(y), b[1], b[1] + b[3] - d), w, d].map(function (n) { return +n.toFixed(2); });
    }
    function send() {
      clearTimeout(timer); timer = null;
      rpc("declutter_spots_set", { p_room: r.id, p_spots: S.plan.spots[r.id] }).catch(function () { say("That didn't save. Check your connection, then try again.", [["Try again", send]]); });
    }
    function keep() {
      var m = {}; list.forEach(function (o) { m[o.key] = o.r; });
      S.plan.spots = S.plan.spots || {}; S.plan.spots[r.id] = m;
      clearTimeout(timer); timer = setTimeout(send, 500);
    }
    document.addEventListener("visibilitychange", function () { if (document.hidden && timer) send(); });
    addEventListener("pagehide", function () { if (timer) send(); });
    function pick(o) { sel = o; draw(); }
    function drag(e, o, size) {
      e.preventDefault(); if (sel !== o) pick(o);
      var m = el.getScreenCTM().inverse(), s = o.r.slice(), x0 = e.clientX, y0 = e.clientY, moved = false;
      function move(v) {
        if (v.pointerId !== e.pointerId) return;
        var dx = (v.clientX - x0) * m.a, dy = (v.clientY - y0) * m.d; moved = true;
        if (size) put(o, s[0], s[1], Math.min(s[2] + dx, b[0] + b[2] - s[0]), Math.min(s[3] + dy, b[1] + b[3] - s[1])); else put(o, s[0] + dx, s[1] + dy, s[2], s[3]);
        draw();
      }
      function up(v) {
        if (v.pointerId !== e.pointerId) return;
        removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
        if (moved) keep();
      }
      addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    }
    function nudge(e) {
      var d = { ArrowLeft: [-.25, 0], ArrowRight: [.25, 0], ArrowUp: [0, -.25], ArrowDown: [0, .25] }[e.key], q = sel.r;
      if (!d) return;
      e.preventDefault();
      if (e.shiftKey) put(sel, q[0], q[1], q[2] + d[0], q[3] + d[1]); else put(sel, q[0] + d[0], q[1] + d[1], q[2], q[3]);
      draw(); keep();
    }
    function draw() {
      layer.replaceChildren();
      list.filter(function (o) { return o !== sel; }).concat(sel).forEach(function (o) { // the picked one goes on top
        var q = o.r, on = o === sel, g = svg("g", { class: "sec" + (on ? " sel" : "") });
        g.append(svg("rect", { x: q[0], y: q[1], width: q[2], height: q[3] }), svg("text", { x: q[0] + q[2] / 2, y: q[1] + q[3] / 2 + big * .36, "font-size": big }, String(list.indexOf(o) + 1)));
        g.addEventListener("pointerdown", function (e) { drag(e, o); });
        layer.append(g);
        if (on) {
          var c = svg("g", { class: "grip" }), cx = q[0] + q[2], cy = q[1] + q[3];
          c.append(svg("circle", { cx: cx, cy: cy, r: big * 1.1, class: "hit" }), svg("circle", { cx: cx, cy: cy, r: big * .42 }));
          c.addEventListener("pointerdown", function (e) { e.stopPropagation(); drag(e, o, true); });
          layer.append(c);
        }
      });
      if (names.children.length) [].forEach.call(names.children, function (n, i) { n.setAttribute("aria-pressed", String(list[i] === sel)); });
    }
    list.forEach(function (o, i) {
      names.append(h("button", { type: "button", class: "chip", "aria-pressed": "false", onclick: function () { pick(o); }, onkeydown: function (e) { if (sel === o) nudge(e); } }, h("b", { text: i + 1 }), " " + o.name));
    });
    draw();
    var at = S.data.rooms.indexOf(r), next = S.data.rooms[at + 1];
    return h("div", {}, h("a", { class: "back", href: "#room/" + r.id, text: "Back to " + r.name }), h("h2", { style: "font-size:44px;margin-top:4px", text: "Where things are" }),
      h("p", { class: "lead", text: "Drag each number to its spot in the " + r.name + ". Pull the round corner to change its size. It saves as you go." }),
      h("div", { class: "arr" }, el, h("div", {}, names,
        h("div", { class: "row", style: "margin-top:18px" },
          h("button", { type: "button", class: "btn alt", text: "Turn it", onclick: function () { var q = sel.r; put(sel, q[0] + (q[2] - q[3]) / 2, q[1] + (q[3] - q[2]) / 2, q[3], q[2]); draw(); keep(); } }),
          twice("Start over", "Tap again to start over", "btn alt", function () {
            clearTimeout(timer); timer = null;
            if (S.plan.spots) delete S.plan.spots[r.id];
            rpc("declutter_spots_set", { p_room: r.id, p_spots: null }).catch(function () { say("That didn't save. Check your connection and try again."); });
            render();
          }),
          h("a", { class: "btn", href: next ? "#arrange/" + next.id : "#house", text: next ? "Next: " + next.name : "See the house" })))));
  }

  // ---------- pages ----------
  function week() {
    var sat = saturday(), list = S.data.tasks.filter(mine);
    var now = list.filter(function (t) { return t.day <= sat && t.day > plus(sat, -7); });
    var old = list.filter(function (t) { return !t.done_at && t.day <= plus(sat, -7); });
    var later = list.filter(function (t) { return !t.done_at && t.day > sat; }).sort(function (a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; });
    var left = h("div", {}), right = h("div", {});
    function sec(title, sub, tasks, o) { return h("section", {}, h("h2", { text: title }), sub && h("p", { class: "sub", text: sub }), tasks.map(function (t) { return row(t, o); })); }
    var O = { where: true, noDate: true };
    if (now.length) left.append(sec("This week", done(now) === now.length ? "All done. Nice work." : "By " + long(sat), now, O));
    else left.append(h("section", {}, h("h2", { text: "This week" }), h("p", { class: "sub", text: "Nothing planned. Take the week off, or get ahead." })));
    if (old.length) left.append(sec("Carried over", "Still here whenever you're ready", old, { where: true }));
    if (later.length) {
      var d = later[0].day;
      left.append(sec("Coming up", long(d), later.filter(function (t) { return t.day === d; }), O));
      var p = S.pick && find(S.pick);
      if (p && p.done_at) p = null;
      right.append(h("section", { class: "pick" }, h("h2", { text: "Got a few extra minutes?" }),
        p ? row(p, { where: true }) : h("p", { text: "Pull one small task forward from later in the year." }),
        h("div", { class: "row" }, h("button", { type: "button", class: "btn", "data-k": "pick", text: p ? "Pick another" : "Pick one for me", onclick: function () {
          var pool = later.filter(function (t) { return t.id !== S.pick; });
          S.pick = (pool.length ? pool : later)[Math.floor(Math.random() * (pool.length || later.length))].id; render();
        } }))));
    }
    var map = matchMedia("(min-width: 760px)").matches && house(); // phones have it on the House page
    if (map) right.prepend(h("section", {}, map));
    return h("div", {}, filter(), h("div", { class: "cols" }, left, right));
  }
  function rooms() {
    return h("div", { class: "rooms" + (S.plan ? " side" : "") }, S.data.rooms.map(function (r) {
      var l = S.data.tasks.filter(function (t) { return t.room === r.id; }), n = done(l);
      return h("a", { class: "room", href: "#room/" + r.id }, h("h2", { text: r.name }),
        h("div", {}, h("p", { class: "sub", text: l.length && n === l.length ? "All " + n + " done" : n + " of " + l.length + " done" }), bar(n, l.length)));
    }));
  }
  function housePage() {
    var map = house();
    return map ? h("div", { class: "housepage" }, h("section", {}, h("h2", { text: "Turn the house green" }), h("p", { class: "sub", text: "Every finished task fills in a piece. Tap a room to open it." }), map,
      h("a", { class: "btn alt", style: "margin-top:16px", href: "#arrange/" + S.data.rooms[0].id, text: "Show where things are" })), rooms()) : rooms();
  }
  function roomPage(r) {
    var wide = matchMedia("(min-width: 760px)").matches;
    var l = S.data.tasks.filter(function (t) { return t.room === r.id; }), gs = [];
    l.forEach(function (t) { if (gs.indexOf(t.grp) < 0) gs.push(t.grp); });
    var title = h("input", { maxlength: 120, required: true }), day = h("input", { type: "date", value: saturday(), required: true });
    var owner = choices("Who has it", [["Adam", "Adam"], ["Hannah", "Hannah"], ["Shared", "Shared"]], "Shared");
    var add = h("form", { class: "add", onsubmit: function (e) {
      e.preventDefault(); var v = title.value.trim(); if (!v) return;
      title.value = ""; title.blur();
      save("declutter_task_add", { p_room: r.id, p_title: v, p_owner: owner.dataset.v, p_day: day.value });
    } }, h("label", {}, "Task", title), h("label", {}, "Date", day), owner, h("div", {}, h("button", { class: "btn", text: "Add task" })));
    return h("div", {}, h("a", { class: "back", href: "#house", text: "All rooms" }), h("h2", { style: "font-size:44px;margin-top:4px", text: r.name }),
      h("p", { class: "sub", text: done(l) + " of " + l.length + " done" }), h("p", { class: "lead", text: r.intro }), !wide && roomMap(r.id),
      h("div", { class: "cols" },
        h("div", {}, gs.map(function (g) { return h("div", {}, h("h3", { text: g || r.name }), l.filter(function (t) { return t.grp === g; }).map(function (t) { return row(t); })); }),
          h("section", {}, h("h3", { text: "Add a task" }), add)),
        h("div", {}, wide && roomMap(r.id), h("section", { class: "pick" }, h("h3", { style: "margin-top:0", text: "Before you start" }),
          h("ul", { class: "tips" }, r.tips.map(function (x) { return h("li", { text: x }); })), h("p", { class: "donewhen", text: "Done when: " + r.done_when })))));
  }
  function year() {
    var l = S.data.tasks.filter(mine), months = {}, out = h("div", {}), nav = h("nav", { class: "months", "aria-label": "Months" });
    l.forEach(function (t) { var m = t.day.slice(0, 7); (months[m] = months[m] || []).push(t); });
    Object.keys(months).sort().forEach(function (m) {
      var days = {}, id = "m" + m;
      months[m].forEach(function (t) { (days[t.day] = days[t.day] || []).push(t); });
      nav.append(h("button", { type: "button", class: "chip", text: fmt(m + "-01", { month: "short" }), onclick: function () { document.getElementById(id).scrollIntoView(); } }));
      out.append(h("section", { class: "month", id: id }, h("h2", { text: fmt(m + "-01", { month: "long", year: "numeric" }) }),
        h("p", { class: "sub", text: done(months[m]) + " of " + months[m].length + " done" }),
        Object.keys(days).sort().map(function (d) { return h("div", {}, h("h3", { text: long(d) }), days[d].map(function (t) { return row(t, { where: true, noDate: true }); })); })));
    });
    return h("div", {}, filter(), nav, out);
  }
  function selling() {
    var item = h("input", { maxlength: 120, required: true });
    function sellRow(x) {
      function set(p) { return save("declutter_sell_set", { p_id: x.id, p_patch: p }); }
      var box = h("span", { class: "box" }); box.innerHTML = CHECK;
      return h("div", { class: "task sell" + (x.sold_at ? " done" : "") },
        h("button", { type: "button", class: "chk", role: "checkbox", "aria-checked": String(!!x.sold_at), "aria-label": "Sold: " + x.item, "data-k": "s" + x.id, disabled: x.id === "new", onclick: function () {
          x.sold_at = x.sold_at ? null : new Date().toISOString(); set({ sold: !!x.sold_at });
        } }, box),
        h("span", {}, h("span", { class: "t", text: x.item }), x.sold_at && h("span", { class: "m", text: "Sold " + short(iso(new Date(x.sold_at))) })),
        x.id !== "new" && twice("Remove", "Sure?", "x", function () {
          S.data.sell = S.data.sell.filter(function (y) { return y.id !== x.id; }); set({ removed: true });
          say("Removed: " + x.item, [["Undo", function () { set({ removed: false }); }]]);
        }));
    }
    var open = S.data.sell.filter(function (x) { return !x.sold_at; }), sold = S.data.sell.filter(function (x) { return x.sold_at; });
    return h("div", {}, h("section", {}, h("h2", { text: "For sale" }), h("p", { class: "sub", text: "Only for things you want to sell. Anything donated or tossed doesn't need tracking." }),
      h("form", { class: "add", onsubmit: function (e) {
        e.preventDefault(); var v = item.value.trim(); if (!v) return;
        item.value = ""; item.blur();
        S.data.sell.push({ id: "new", item: v, sold_at: null });
        save("declutter_sell_add", { p_item: v, p_who: who() });
      } }, h("label", {}, "Item", item), h("div", {}, h("button", { class: "btn", text: "Add" }))),
      h("div", { style: "margin-top:18px" }, open.map(sellRow))),
      sold.length > 0 && h("section", {}, h("h2", { text: "Sold" }), sold.map(sellRow)));
  }

  function gate() {
    if (!S.code) {
      var inp = h("input", { autocomplete: "off", autocapitalize: "characters", required: true });
      return h("main", { class: "gate" }, h("div", {}, h("h1", { text: "Declutter 2027" }), h("p", { text: "Enter the family code, the same one Jarvis uses." }),
        h("form", { onsubmit: function (e) {
          e.preventDefault(); var v = inp.value.trim().toUpperCase(); if (!v) return;
          S.code = v; // rpc sends it along
          rpc("check_code", {}).then(function (ok) {
            if (ok) { localStorage.setItem(CODE_KEY, v); S.err = ""; render(); load(); loadPlan(); }
            else { S.code = ""; S.err = "That code didn't work. Try again."; render(); }
          }, function () { S.code = ""; S.err = "Can't connect right now. Try again in a minute."; render(); });
        } }, h("label", {}, "Family code", inp), S.err && h("p", { class: "err", role: "alert", text: S.err }), h("button", { class: "btn", text: "Open" }))));
    }
    return h("main", { class: "gate" }, h("div", {}, h("h1", { text: "Who's this?" }), h("p", { text: "You'll see your own tasks and the shared ones first." }),
      h("div", { class: "row" }, ["Adam", "Hannah", "Both"].map(function (n) { return h("button", { type: "button", class: "btn", text: n === "Both" ? "Both of us (shared screen)" : n, onclick: function () { S.me = n; S.pick = null; localStorage.setItem("declutter_me", n); render(); } }); }))));
  }

  var shown = null;
  function render() {
    var path = location.hash.slice(1).split("/"), page = path[0] || "week", key = location.hash;
    var act = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.k;
    if (!S.code || !S.me) { app.replaceChildren(gate()); return; }
    if (!S.data) {
      app.replaceChildren(h("main", { class: "gate" }, h("div", {}, h("h1", { text: "Declutter 2027" }), h("p", { role: "status", text: S.offline ? "Can't reach the list right now. Trying again." : "Opening the list." }))));
      return;
    }
    var r = /^(room|arrange)$/.test(page) && room(path[1]);
    if (page === "arrange" && r && (!S.plan || !spacesOf(r.id).length || !sections(r.id).length)) page = "room";
    if (/^(room|arrange)$/.test(page) && !r) page = "house";
    var n = done(S.data.tasks), of = S.data.tasks.length;
    var body = page === "arrange" ? arrangePage(r) : page === "room" ? roomPage(r) : page === "house" ? housePage() : page === "year" ? year() : page === "sell" ? selling() : week();
    function tab(id, label) { return h("a", { href: "#" + id, "aria-current": (page === id || (id === "house" && /^(room|arrange)$/.test(page)) || (id === "week" && ["house", "room", "arrange", "year", "sell"].indexOf(page) < 0)) && "page", text: label }); }
    app.replaceChildren(
      h("header", { class: "top" }, h("div", { class: "wrap" }, h("h1", { text: "Declutter 2027" }),
        h("button", { type: "button", class: "who", "aria-label": "Signed in as " + S.me + ". Switch person", text: who() || "Both of us", onclick: function () { S.me = ""; render(); } }),
        h("div", { class: "prog" }, bar(n, of), n + " of " + of + " done"))),
      S.offline ? h("div", { class: "stale" }, h("div", { class: "wrap", text: "Can't reach the list right now. This may be out of date." })) : "",
      h("nav", { class: "tabs", "aria-label": "Pages" }, tab("week", "This week"), tab("house", "House"), tab("year", "Year"), tab("sell", "Sell")),
      h("main", { class: "wrap" }, body));
    if (shown !== key) { if (shown !== null) scrollTo(0, 0); shown = key; }
    else if (act) { var el = app.querySelector('[data-k="' + act + '"]'); if (el) el.focus({ preventScroll: true }); }
  }

  addEventListener("hashchange", function () { toast.hidden = true; if (sheet.open) sheet.close(); render(); });
  sheet.addEventListener("close", function () { render(); });
  sheet.addEventListener("click", function (e) { if (e.target === sheet) sheet.close(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { load(); loadPlan(); } });
  setInterval(function () { if (!document.hidden) load(); }, 20000);
  render(); load(); loadPlan();
})();
