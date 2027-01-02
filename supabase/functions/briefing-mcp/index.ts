// briefing-mcp: a private MCP connector for the daily briefing, separate from the family's Jarvis connector.
// Its address ends in jarvis_config 'brief_mcp_token'. The briefing page shows it under #connect, to someone with the briefing code.
// Three tools: read the day, check off a task in Things, and set a day's priorities. It speaks MCP over plain JSON responses.
import { createClient } from "npm:@supabase/supabase-js@2";
import { AREAS, MAX, build, dayList, openTasks, plus } from "./day.js";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const todayNY = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const must = ({ data, error }: any) => { if (error) throw new Error("The briefing's database didn't answer."); return data; };

const TOOLS = [
  { name: "get_day", description: "The daily briefing in short: today's reading, open tasks by area (most pressing first, and today's chosen priorities before them with set: true), the to-do list, and for today and tomorrow the chosen priorities in order (tops) and the calendar. Times are minutes after midnight, Eastern.",
    inputSchema: { type: "object", properties: {} }, annotations: { title: "Read the day", readOnlyHint: true, openWorldHint: false } },
  { name: "complete_task", description: "Checks off one open task in Things, by the id from get_day. The Mac Mini makes the change within a few minutes. An id that starts with note: is a typed priority, and is cleared.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] }, annotations: { title: "Check off a task", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "set_next", description: "Adds one priority to the plan for a day, which holds up to 3 in order, or takes one off. Give the id of an open task, or a title for something that isn't a task yet. It changes nothing in Things.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: "string", maxLength: 120 }, area: { type: "string", enum: Object.keys(AREAS), description: "Only with a title. sps is Smartphone Storytellers." }, date: { type: "string", description: "YYYY-MM-DD. Left out, it is tomorrow." }, first: { type: "boolean", description: "Puts it at the top." }, remove: { type: "boolean", description: "Takes it off the day's list." } } }, annotations: { title: "Plan a day's priorities", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];

async function read() {
  const [d, s, c, k] = await Promise.all([
    db.from("brief_doc").select("key,value").in("key", ["things", "morning", "projects", "rules"]), db.from("brief_state").select("key,value").eq("key", "next"),
    db.from("brief_cmds").select("kind,payload,status,created_at,done_at").gt("created_at", new Date(Date.now() - 3 * 864e5).toISOString()).order("created_at"),
    db.from("jarvis_cache").select("value").eq("key", "calendars").maybeSingle()]);
  const obj = (r: any) => Object.fromEntries(must(r).map((x: any) => [x.key, x.value]));
  return { docs: obj(d), state: obj(s), cmds: must(c), cal: must(k)?.value?.adam, now: new Date().toISOString(), today: todayNY() };
}
async function setNext(field: string, value: unknown) {
  // One field at a time, so a change on the page at the same moment isn't lost.
  must(await db.rpc("_brief_next", { p_field: field, p_value: value }));
}
async function complete(id: unknown) {
  if (typeof id !== "string" || !id || id.length > 100) throw new Error("Give the id of a task from get_day.");
  if (id.startsWith("note:")) {
    const r = await read(), key = Object.keys(r.state.next ?? {}).find((k) => (r.state.next[k].l ?? []).some((p: any) => "note:" + p.n === id));
    if (key) await setNext(key, { l: r.state.next[key].l.filter((p: any) => "note:" + p.n !== id), at: r.now });
    return { done: true };
  }
  if (note) { if (!note[1].startsWith("day:") && !Object.hasOwn(AREAS, note[1])) throw new Error("No such priority."); await setNext(note[1], null); return { done: true }; }
  const r = await read(), x = openTasks(r).find((t: any) => t.id === id);
  if (!x) return { done: true, note: "It wasn't open any more." };
  must(await db.from("brief_cmds").insert({ kind: "complete", payload: { id, name: x.raw } }));
  return { done: true };
}
async function next(a: any) {
  if (a.date != null && !/^\d{4}-\d\d-\d\d$/.test(a.date)) throw new Error("The date should look like 2027-01-05.");
  const r = await read(), tasks = openTasks(r), on = a.date ?? plus(r.today, 1), title = String(a.title ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const list = dayList(r.state.next, on, r.today, tasks), had = list.find((x: any) => a.id ? x.id === a.id : x.t.toLowerCase() === title.toLowerCase());
  if (!a.id && !title) throw new Error("Give a task's id, or a title.");
  let l = list.map((x: any) => x.item);
  if (a.remove) l = l.filter((p: any) => p !== had?.item);
  else {
    const x: any = had ?? (a.id ? tasks.find((t: any) => t.id === a.id) : null);
    if (a.id && !x) throw new Error("That task isn't open any more.");
    if (!had && l.length >= MAX) throw new Error("That day already has " + MAX + " priorities. Take one off first.");
    const p = had?.item ?? (x ? { id: x.id, t: x.t, k: x.k } : { n: crypto.randomUUID().slice(0, 8), t: title, k: Object.hasOwn(AREAS, a.area ?? "") ? a.area : "personal" });
    if (!had) l = a.first ? [p, ...l] : [...l, p]; else if (a.first) l = [p, ...l.filter((q: any) => q !== p)];
  }
  await setNext("day:" + on, { l, at: r.now });
  return { date: on, priorities: l.map((p: any) => p.t) };
}

async function handle(msg: any) {
  const { id, method, params } = msg ?? {};
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  if (id === undefined || id === null) return null; // notification
  switch (method) {
    case "initialize": return ok({ protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "briefing", title: "Daily Briefing", version: "1.0.0" },
      instructions: "One person's private daily briefing. To plan a day (\"tomorrow I need to film module 6\", \"my priorities for Monday are...\"), call set_next once for each priority, in order, up to 3. Use the id of a matching open task from get_day when there is one, else their words as the title. Areas: " + Object.entries(AREAS).map(([k, v]) => k + " (" + v + ")").join(", ") + "." });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: TOOLS });
    case "tools/call":
      try {
        const a = params?.arguments ?? {}, n = params?.name;
        const out = n === "get_day" ? build(await read()) : n === "complete_task" ? await complete(a.id) : n === "set_next" ? await next(a) : null;
        if (!out) throw new Error("Unknown tool");
        return ok({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
      } catch (e) { return ok({ content: [{ type: "text", text: String((e as Error).message ?? e) }], isError: true }); }
    case "resources/list": return ok({ resources: [] });
    case "prompts/list": return ok({ prompts: [] });
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
  }
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  const token = new URL(req.url).pathname.split("/").filter(Boolean).pop() ?? "";
  const { data: cfg } = await db.from("jarvis_config").select("value").eq("key", "brief_mcp_token").maybeSingle();
  if (!cfg?.value || token !== cfg.value) return new Response("Not found", { status: 404 });
  if (req.method === "DELETE") return new Response(null, { status: 204 });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
  let body: any;
  try { body = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  const out = (await Promise.all((Array.isArray(body) ? body : [body]).map(handle))).filter(Boolean);
  return out.length ? json(Array.isArray(body) ? out : out[0]) : new Response(null, { status: 202 });
});
