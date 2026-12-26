// jarvis-mcp: a private MCP connector for the family's Jarvis dashboard.
// Add it to Claude (or any MCP-capable assistant) with the URL
//   https://opgpxgvyacsyjdrdcoev.supabase.co/functions/v1/jarvis-mcp/<mcp_token>
// The token lives in jarvis_config 'mcp_token'; anyone without it gets 404.
// Speaks MCP over streamable HTTP with plain JSON responses (no SSE needed).
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TZ = "America/New_York";
// Kids come from public.kids; the family-specific briefing for the assistant lives in jarvis_config 'mcp_instructions'
// (kept out of this public repo). {KIDS} in it is replaced with the kids' names.
let KIDS: Record<string, string> = {}, NAMES: Record<string, string> = {};
async function loadKids() {
  const { data } = await db.from("kids").select("id,name").order("ord");
  NAMES = Object.fromEntries((data ?? []).map((k: any) => [k.id, k.name]));
  KIDS = Object.fromEntries((data ?? []).map((k: any) => [String(k.name).toLowerCase(), k.id]));
}
const WD: Record<string, number> = { mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7 };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
const isDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isTime = (s: unknown) => typeof s === "string" && /^\d{1,2}:\d{2}$/.test(s);
const addDays = (s: string, n: number) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

const GENERIC = `Jarvis is a family's kitchen dashboard (a tablet plus Alexa). Kids: {KIDS}.
When the user shares a school newsletter, church bulletin, flyer, email or notes, pull out only what the family needs to act on or remember, then call add_items:
- special: a day that changes what kids wear or bring (PJ day, spirit day, crazy hair day, dress-up Sunday). All-day; use end_date for several days.
- forget: something to bring or do on a day (permission slip due, library book, money for book fair, gym clothes every Tuesday).
- after: after-school plans and pickups (club until 4, violin 3:30, "Pickup: Mom").
- event: dated events the family may attend (concert 6 PM, church picnic, parent night).
- trash: that week's trash pickup moves to this date (holiday weeks). The usual day comes back the week after.
- countdown: big things the kids look forward to (field trip, last day of school, vacation).
- todo: one-off household tasks for the shared to-do list.
Use who = the kid's name when it applies to one child, or "everyone". Always include source (e.g. "School newsletter, Jan 5").
School lunch: kids pack unless marked buying. Use lunch_plan to see menus, choices and each kid's food likes, set_lunch to mark buying or packing, and set_food to record foods a kid likes or won't eat. When asked to plan lunches, mark buying on days the menu has something that kid likes and nothing they won't eat, then report what you set.
Dinners: set_dinners sets the family's dinner for a night or a weekly repeat. When asked to plan the week, check list_items first, suggest a short list, and set it once they agree. If they just name a dinner, set it right away.
Get-ready reminders: prep_rules adds a rule like "Book club, 3 days before: finish the book"; the tablet then flags matching calendar events ahead of time on that person's page.
Weekly plans use weekdays. When one week is off, find the weekly item with list_items and call skip_day.
Quick notes ("Lily needs her library book tomorrow"): add them right away and confirm in one short line. Only ask if the day or the child is unclear.
Before adding from a newsletter, call list_items for that range to avoid duplicates. Show the user a short list of what you plan to add and add it once they agree, unless they asked you to just add it. Skip general announcements, fundraising pitches and anything already past. Dates are Eastern time; today is given by family_info.`;
async function instructions() {
  const { data } = await db.from("jarvis_config").select("value").eq("key", "mcp_instructions").maybeSingle();
  return String(data?.value || GENERIC).replace("{KIDS}", Object.values(NAMES).join(", "));
}

const TOOLS = [
  {
    name: "family_info",
    description: "Today's date, the kids, their schools, and upcoming no-school and half days. Call this first.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "add_items",
    description: "Add special days, don't-forget reminders, after-school plans, events, countdowns or to-dos to Jarvis.",
    inputSchema: {
      type: "object",
      properties: {
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              kind: { type: "string", enum: ["special", "forget", "after", "event", "trash", "countdown", "todo"] },
              who: { type: "string", description: "A kid's first name, or everyone" },
              title: { type: "string", description: "Short, plain words, e.g. 'PJ day' or 'Permission slip due'" },
              date: { type: "string", description: "YYYY-MM-DD (required unless weekdays is given, or kind is todo)" },
              end_date: { type: "string", description: "YYYY-MM-DD, last day for multi-day special days or events" },
              weekdays: { type: "array", items: { type: "string" }, description: "For weekly repeats (forget/after only): e.g. ['Tue','Thu']" },
              time: { type: "string", description: "HH:MM 24-hour, optional" },
              source: { type: "string", description: "Where it came from, e.g. 'School newsletter, Jan 5'" },
            },
            required: ["kind", "title"],
          },
        },
      },
      required: ["items"],
    },
  },
  {
    name: "list_items",
    description: "List what Jarvis already has (special days, reminders, plans, events, countdowns) between two dates, plus weekly repeats.",
    inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } },
  },
  {
    name: "lunch_plan",
    description: "School days between two dates with each school's lunch menu, whether each kid is buying or packing, and each kid's food likes and dislikes.",
    inputSchema: { type: "object", properties: { from: { type: "string" }, to: { type: "string" } } },
  },
  {
    name: "set_lunch",
    description: "Mark kids as buying or packing lunch on given dates.",
    inputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: {
        who: { type: "string", description: "Kid's first name" }, date: { type: "string", description: "YYYY-MM-DD" }, choice: { type: "string", enum: ["buy", "pack"] } }, required: ["who", "date", "choice"] } } },
      required: ["items"],
    },
  },
  {
    name: "set_food",
    description: "Record foods a kid likes or won't eat (used to decide school lunch). likes=true, likes=false, or remove=true to forget it.",
    inputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: {
        who: { type: "string" }, food: { type: "string", description: "Simple words that appear in menus, e.g. 'pizza'" }, likes: { type: "boolean" }, remove: { type: "boolean" } }, required: ["who", "food"] } } },
      required: ["items"],
    },
  },
  {
    name: "set_dinners",
    description: "Set, change or clear the family's dinners, one or many at once. Use date for one night, or weekday for a dinner that repeats every week (pizza every Friday). A date beats the weekly one. Setting a night replaces what was there. Leave meal empty to clear it. See what's planned with list_items (kind dinner).",
    inputSchema: {
      type: "object",
      properties: { items: { type: "array", items: { type: "object", properties: {
        date: { type: "string", description: "YYYY-MM-DD" }, weekday: { type: "string", description: "e.g. Friday, only for a weekly repeat" }, meal: { type: "string", description: "Short, e.g. 'Tacos' or 'Leftovers'. Empty clears it." }, source: { type: "string" } }, required: ["meal"] } } },
      required: ["items"],
    },
  },
  {
    name: "prep_rules",
    description: "List, add or remove get-ready rules. A rule flags a calendar event whose title contains `match` on that person's page, days_before days ahead, with a note of what to do.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "add", "remove"] },
        person: { type: "string", enum: ["hannah", "adam"] }, match: { type: "string" }, days_before: { type: "number" }, note: { type: "string" }, id: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "skip_day",
    description: "Skip one date of a weekly item without deleting it, e.g. 'no violin this Tuesday'. Also hides the matching calendar event on the tablet that day. undo=true puts it back. For a one-time change of time, skip the date and add a dated item with the new time and a different first word (e.g. 'Moved: violin').",
    inputSchema: { type: "object", properties: { id: { type: "string", description: "The weekly item's id from list_items" }, date: { type: "string", description: "YYYY-MM-DD" }, undo: { type: "boolean" } }, required: ["id", "date"] },
  },
  {
    name: "remove_item",
    description: "Remove an item for good by the id that list_items shows. To cancel only one week of a weekly item, use skip_day.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
];

const READ_ONLY = new Set(["family_info", "list_items", "lunch_plan"]);

async function familyInfo() {
  const t = today();
  const { data: school } = await db.from("jarvis_school_calendar").select("day,kind,label").gte("day", t).lte("day", addDays(t, 60)).order("day");
  const { data: info } = await db.from("jarvis_kid_info").select("kid_id,school");
  const kids = Object.entries(NAMES).map(([id, name]) => ({ name, school: (info ?? []).find((r: any) => r.kid_id === id)?.school ?? null }));
  return { today: t, weekday: new Date(t + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" }), kids, upcoming_school_days_off_or_half: school ?? [] };
}

async function addItems(items: any[]) {
  const done: string[] = [], skipped: string[] = [];
  for (const it of items ?? []) {
    const kind = String(it.kind ?? ""), title = String(it.title ?? "").trim();
    const whoRaw = String(it.who ?? "everyone").trim().toLowerCase();
    const kid = KIDS[whoRaw] ?? null;
    if (!title) { skipped.push("(blank title)"); continue; }
    if (whoRaw && whoRaw !== "everyone" && whoRaw !== "all" && whoRaw !== "family" && !kid) { skipped.push(`${title}: unknown person "${it.who}"`); continue; }
    if (kind === "todo") {
      await db.from("jarvis_items").insert({ list: "todo", title });
      done.push(`to-do: ${title}`); continue;
    }
    if (kind === "countdown") {
      if (!isDate(it.date)) { skipped.push(`${title}: countdown needs a date`); continue; }
      const { data: dup } = await db.from("jarvis_countdowns").select("id").eq("day", it.date).ilike("title", title).maybeSingle();
      if (dup) { skipped.push(`${title}: already there`); continue; }
      await db.from("jarvis_countdowns").insert({ title, day: it.date });
      done.push(`countdown: ${title} (${it.date})`); continue;
    }
    if (!["special", "forget", "after", "event", "trash"].includes(kind)) { skipped.push(`${title}: unknown kind "${kind}"`); continue; }
    let weekdays: number[] | null = null;
    if (!isDate(it.date)) {
      if ((kind === "forget" || kind === "after") && Array.isArray(it.weekdays) && it.weekdays.length) {
        weekdays = [...new Set(it.weekdays.map((w: any) => typeof w === "number" ? w : WD[String(w).toLowerCase()]).filter((n: any) => n >= 1 && n <= 7))] as number[];
      }
      if (!weekdays?.length) { skipped.push(`${title}: needs a date${kind === "forget" || kind === "after" ? " or weekdays" : ""}`); continue; }
    }
    const day = isDate(it.date) ? it.date : null;
    let q = db.from("jarvis_notes").select("id").eq("kind", kind).ilike("title", title);
    q = kid ? q.eq("kid_id", kid) : q.is("kid_id", null);
    q = day ? q.eq("day", day) : q.is("day", null);
    const { data: dups } = await q;
    if (dups && dups.length) { skipped.push(`${title}: already there`); continue; }
    const { error } = await db.from("jarvis_notes").insert({
      kind, kid_id: kid, title, day, weekdays, at: isTime(it.time) ? it.time.padStart(5, "0") : null,
      end_day: day && isDate(it.end_date) && it.end_date > day ? it.end_date : null, source: it.source ? String(it.source).slice(0, 200) : null,
    });
    if (error) { skipped.push(`${title}: ${error.message}`); continue; }
    done.push(`${kind}: ${title} (${kid ? NAMES[kid] : "everyone"}, ${day ?? "every " + weekdays!.join(",")}${it.time ? " " + it.time : ""})`);
  }
  return { added: done, skipped };
}

async function listItems(from?: string, to?: string) {
  const f = isDate(from) ? from! : today(), t = isDate(to) ? to! : addDays(f, 45);
  const { data: notes } = await db.from("jarvis_notes").select("id,kind,kid_id,title,day,end_day,weekdays,skip_days,at,source").order("day", { nullsFirst: true });
  const inRange = (notes ?? []).filter((n: any) => !n.day || ((n.end_day ?? n.day) >= f && n.day <= t))
    .map((n: any) => ({ id: n.id, kind: n.kind, who: n.kid_id ? NAMES[n.kid_id] : "everyone", title: n.title, date: n.day, end_date: n.end_day, weekdays: n.weekdays, skipped_dates: n.skip_days?.length ? n.skip_days : undefined, time: n.at, source: n.source }));
  const { data: cds } = await db.from("jarvis_countdowns").select("id,title,day").gte("day", today()).order("day");
  return { from: f, to: t, items: inRange, countdowns: (cds ?? []).map((c: any) => ({ id: c.id, kind: "countdown", title: c.title, date: c.day })) };
}

async function skipDay(a: any) {
  if (!/^[0-9a-f-]{36}$/i.test(a?.id ?? "") || !isDate(a?.date)) return { ok: false, reason: "need an id and a date" };
  const { data: n } = await db.from("jarvis_notes").select("title,weekdays,skip_days").eq("id", a.id).maybeSingle();
  if (!n?.weekdays?.length) return { ok: false, reason: "not a weekly item" };
  const wd = new Date(a.date + "T12:00:00Z").getUTCDay() || 7;
  if (!n.weekdays.includes(wd)) return { ok: false, reason: `${n.title} isn't on that weekday` };
  const keep = (n.skip_days ?? []).filter((d: string) => d !== a.date && d >= addDays(today(), -7));
  const { error } = await db.from("jarvis_notes").update({ skip_days: a.undo ? keep : [...keep, a.date] }).eq("id", a.id);
  return error ? { ok: false, reason: error.message } : { ok: true, [a.undo ? "back_on" : "skipped"]: `${n.title}, ${a.date}` };
}

async function removeItem(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return { removed: false, reason: "bad id" };
  const a = await db.from("jarvis_notes").delete().eq("id", id).select("id");
  if (a.data?.length) return { removed: true };
  const b = await db.from("jarvis_countdowns").delete().eq("id", id).select("id");
  return { removed: !!b.data?.length };
}

const isSchoolDay = (d: string, off: Set<string>) => { const w = new Date(d + "T12:00:00Z").getUTCDay(); return w >= 1 && w <= 5 && !off.has(d); };
async function lunchPlan(from?: string, to?: string) {
  const f = isDate(from) ? from! : today(), t = isDate(to) ? to! : addDays(f, 30);
  const [{ data: info }, { data: menu }, { data: lunch }, { data: food }, { data: cal }] = await Promise.all([
    db.from("jarvis_kid_info").select("kid_id,school"),
    db.from("jarvis_menu").select("day,school,items").gte("day", f).lte("day", t),
    db.from("jarvis_lunch").select("day,kid_id,choice").gte("day", f).lte("day", t),
    db.from("jarvis_food").select("kid_id,food,likes"),
    db.from("jarvis_school_calendar").select("day,kind,label").gte("day", f).lte("day", t),
  ]);
  const off = new Set((cal ?? []).filter((c: any) => c.kind === "off").map((c: any) => c.day));
  const kids = Object.entries(NAMES).map(([id, name]) => ({ id, name, school: (info ?? []).find((r: any) => r.kid_id === id)?.school ?? null }));
  const days = [];
  for (let d = f; d <= t; d = addDays(d, 1)) {
    if (!isSchoolDay(d, off)) continue;
    days.push({ date: d, kids: kids.map((k) => ({ who: k.name, menu: (menu ?? []).find((m: any) => m.day === d && m.school === k.school)?.items ?? null,
      lunch: (lunch ?? []).some((l: any) => l.day === d && l.kid_id === k.id && l.choice === "buy") ? "buying" : "packing" })) });
  }
  const prefs = kids.map((k) => ({ who: k.name, likes: (food ?? []).filter((x: any) => x.kid_id === k.id && x.likes).map((x: any) => x.food),
    wont_eat: (food ?? []).filter((x: any) => x.kid_id === k.id && !x.likes).map((x: any) => x.food) }));
  return { from: f, to: t, note: days.some((d) => d.kids.some((k) => k.menu)) ? undefined : "No menus posted for these dates yet.", food: prefs, days };
}
async function setLunch(items: any[]) {
  const done: string[] = [], skipped: string[] = [];
  for (const it of items ?? []) {
    const kid = KIDS[String(it.who ?? "").toLowerCase().trim()];
    if (!kid || !isDate(it.date) || !["buy", "pack"].includes(it.choice)) { skipped.push(`${it.who} ${it.date}: need a kid, date and buy/pack`); continue; }
    await db.from("jarvis_lunch").delete().eq("day", it.date).eq("kid_id", kid);
    if (it.choice === "buy") await db.from("jarvis_lunch").insert({ day: it.date, kid_id: kid, choice: "buy" });
    done.push(`${NAMES[kid]} ${it.date}: ${it.choice === "buy" ? "buying" : "packing"}`);
  }
  return { set: done, skipped };
}
async function setFood(items: any[]) {
  const done: string[] = [], skipped: string[] = [];
  for (const it of items ?? []) {
    const kid = KIDS[String(it.who ?? "").toLowerCase().trim()], food = String(it.food ?? "").trim().toLowerCase();
    if (!kid || !food) { skipped.push(`${it.who} ${it.food}: need a kid and a food`); continue; }
    if (it.remove) { await db.from("jarvis_food").delete().eq("kid_id", kid).eq("food", food); done.push(`${NAMES[kid]}: forgot ${food}`); continue; }
    if (typeof it.likes !== "boolean") { skipped.push(`${food}: say likes true or false`); continue; }
    await db.from("jarvis_food").upsert({ kid_id: kid, food, likes: it.likes }, { onConflict: "kid_id,food" });
    done.push(`${NAMES[kid]} ${it.likes ? "likes" : "won't eat"} ${food}`);
  }
  return { set: done, skipped };
}
async function setDinners(items: any[]) {
  const done: string[] = [], skipped: string[] = [];
  for (const it of items ?? []) {
    const meal = String(it.meal ?? "").trim().slice(0, 80), wd = WD[String(it.weekday ?? "").trim().toLowerCase()];
    const day = isDate(it.date) ? it.date : null, label = day ?? (wd ? "every " + String(it.weekday).trim() : "");
    if (!label) { skipped.push(`${meal || "(blank)"}: needs a date or a weekday`); continue; }
    if (day && day < today()) { skipped.push(`${meal || "(blank)"}: ${day} is already past`); continue; }
    if (!meal) {
      const base = db.from("jarvis_notes").delete().eq("kind", "dinner");
      const { data } = await (day ? base.eq("day", day) : base.is("day", null).contains("weekdays", [wd])).select("id");
      if (data?.length) done.push(`cleared ${label}`); else skipped.push(`${label}: nothing was set`);
      continue;
    }
    // A database trigger replaces whatever dinner was already in that spot.
    const { error } = await db.from("jarvis_notes").insert({ kind: "dinner", title: meal, day, weekdays: day ? null : [wd], source: it.source ? String(it.source).slice(0, 200) : "Dinner plan" });
    if (error) skipped.push(`${label}: ${error.message}`); else done.push(`${label}: ${meal}`);
  }
  return { set: done, skipped };
}
async function prepRules(a: any) {
  if (a.action === "add") {
    if (!["hannah", "adam"].includes(a.person) || !a.match || !a.note) return { added: false, reason: "need person, match and note" };
    const days = Math.min(14, Math.max(1, Number(a.days_before) || 3));
    const { data } = await db.from("jarvis_prep").insert({ person: a.person, match: String(a.match).trim(), days_before: days, note: String(a.note).trim() }).select("id").single();
    return { added: true, id: data?.id };
  }
  if (a.action === "remove") {
    if (!/^[0-9a-f-]{36}$/i.test(a.id ?? "")) return { removed: false, reason: "bad id" };
    const r = await db.from("jarvis_prep").delete().eq("id", a.id).select("id");
    return { removed: !!r.data?.length };
  }
  const { data } = await db.from("jarvis_prep").select("id,person,match,days_before,note").order("created_at");
  return { rules: data ?? [] };
}

async function callTool(name: string, args: any) {
  switch (name) {
    case "family_info": return await familyInfo();
    case "add_items": return await addItems(args?.items ?? []);
    case "list_items": return await listItems(args?.from, args?.to);
    case "skip_day": return await skipDay(args);
    case "remove_item": return await removeItem(args?.id);
    case "lunch_plan": return await lunchPlan(args?.from, args?.to);
    case "set_lunch": return await setLunch(args?.items ?? []);
    case "set_food": return await setFood(args?.items ?? []);
    case "set_dinners": return await setDinners(args?.items ?? []);
    case "prep_rules": return await prepRules(args ?? {});
    default: throw new Error(`Unknown tool ${name}`);
  }
}

async function handle(msg: any) {
  const { id, method, params } = msg ?? {};
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (id === undefined || id === null) return null; // notification
  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "jarvis", title: "Jarvis", version: "1.0.0" },
        instructions: await instructions(),
      });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS.map((t) => ({ ...t, annotations: { readOnlyHint: READ_ONLY.has(t.name), destructiveHint: t.name === "remove_item", openWorldHint: false } })) });
    case "tools/call":
      try {
        const out = await callTool(params?.name, params?.arguments ?? {});
        return ok({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }], structuredContent: out });
      } catch (e) {
        return ok({ content: [{ type: "text", text: String((e as Error).message ?? e) }], isError: true });
      }
    case "resources/list": return ok({ resources: [] });
    case "prompts/list": return ok({ prompts: [] });
    default: return fail(-32601, `Method not found: ${method}`);
  }
}

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS", "Access-Control-Expose-Headers": "Mcp-Session-Id" };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const { data: cfg } = await db.from("jarvis_config").select("value").eq("key", "mcp_token").maybeSingle();
  if (!cfg?.value || token !== cfg.value) return new Response("Not found", { status: 404, headers: CORS });
  if (req.method === "GET") return new Response("Method not allowed", { status: 405, headers: { ...CORS, Allow: "POST" } });
  if (req.method === "DELETE") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: CORS });
  let body: any;
  try { body = await req.json(); } catch { return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }), { status: 400, headers: { ...CORS, "Content-Type": "application/json" } }); }
  await loadKids();
  const msgs = Array.isArray(body) ? body : [body];
  const out = (await Promise.all(msgs.map(handle))).filter(Boolean);
  if (!out.length) return new Response(null, { status: 202, headers: CORS });
  return new Response(JSON.stringify(Array.isArray(body) ? out : out[0]), { headers: { ...CORS, "Content-Type": "application/json" } });
});
