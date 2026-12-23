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
- countdown: big things the kids look forward to (field trip, last day of school, vacation).
- todo: one-off household tasks for the shared to-do list.
Use who = the kid's name when it applies to one child, or "everyone". Always include source (e.g. "School newsletter, Jan 5").
Before adding, call list_items for that range to avoid duplicates. Show the user a short list of what you plan to add and add it once they agree, unless they asked you to just add it. Skip general announcements, fundraising pitches and anything already past. Dates are Eastern time; today is given by family_info.`;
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
              kind: { type: "string", enum: ["special", "forget", "after", "event", "countdown", "todo"] },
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
    name: "remove_item",
    description: "Remove an item by the id that list_items shows.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
];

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
    if (!["special", "forget", "after", "event"].includes(kind)) { skipped.push(`${title}: unknown kind "${kind}"`); continue; }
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
  const { data: notes } = await db.from("jarvis_notes").select("id,kind,kid_id,title,day,end_day,weekdays,at,source").order("day", { nullsFirst: true });
  const inRange = (notes ?? []).filter((n: any) => !n.day || ((n.end_day ?? n.day) >= f && n.day <= t))
    .map((n: any) => ({ id: n.id, kind: n.kind, who: n.kid_id ? NAMES[n.kid_id] : "everyone", title: n.title, date: n.day, end_date: n.end_day, weekdays: n.weekdays, time: n.at, source: n.source }));
  const { data: cds } = await db.from("jarvis_countdowns").select("id,title,day").gte("day", today()).order("day");
  return { from: f, to: t, items: inRange, countdowns: (cds ?? []).map((c: any) => ({ id: c.id, kind: "countdown", title: c.title, date: c.day })) };
}

async function removeItem(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id ?? "")) return { removed: false, reason: "bad id" };
  const a = await db.from("jarvis_notes").delete().eq("id", id).select("id");
  if (a.data?.length) return { removed: true };
  const b = await db.from("jarvis_countdowns").delete().eq("id", id).select("id");
  return { removed: !!b.data?.length };
}

async function callTool(name: string, args: any) {
  switch (name) {
    case "family_info": return await familyInfo();
    case "add_items": return await addItems(args?.items ?? []);
    case "list_items": return await listItems(args?.from, args?.to);
    case "remove_item": return await removeItem(args?.id);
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
    case "tools/list": return ok({ tools: TOOLS });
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
