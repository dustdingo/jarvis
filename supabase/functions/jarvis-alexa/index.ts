// jarvis-alexa: the endpoint for the private Jarvis Alexa skill (invocation "erickson smarthome").
// Only requests from the family's own skill are answered: its skill ID is stored in jarvis_config ('alexa_skill_id').
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const TZ = "America/New_York";
const KIDS: Record<string, string> = { zelda: "k1", lily: "k2", titus: "k3" };
const NAMES: Record<string, string> = { k1: "Zelda", k2: "Lily", k3: "Titus" };

function say(text: string, end = true, reprompt?: string) {
  return new Response(JSON.stringify({
    version: "1.0",
    response: {
      outputSpeech: { type: "PlainText", text },
      ...(reprompt ? { reprompt: { outputSpeech: { type: "PlainText", text: reprompt } } } : {}),
      shouldEndSession: end,
    },
  }), { headers: { "Content-Type": "application/json" } });
}

const todayStr = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
function addDays(s: string, n: number) { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function dayWord(s: string) {
  const t = todayStr();
  if (s === t) return "today";
  if (s === addDays(t, 1)) return "tomorrow";
  return DAYS[new Date(s + "T12:00:00Z").getUTCDay()];
}
// AMAZON.DATE gives "2026-12-24", "2026-W52", "2026-W52-WE" and so on. Use exact days; otherwise today.
function pickDate(v?: string) { return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : todayStr(); }
function slot(intent: any, name: string): string {
  const s = intent?.slots?.[name];
  const res = s?.resolutions?.resolutionsPerAuthority?.[0];
  if (res?.status?.code === "ER_SUCCESS_MATCH") return res.values[0].value.name;
  return (s?.value ?? "").trim();
}
function list(names: string[]) {
  if (names.length <= 1) return names.join("");
  return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}
function hm12(t: string) { const [H, m] = t.split(":").map(Number); return `${(H + 11) % 12 + 1}${m ? ":" + String(m).padStart(2, "0") : ""} ${H < 12 ? "A M" : "P M"}`; }

async function schoolInfo(day: string) {
  const { data } = await db.from("jarvis_school_calendar").select("kind,label").eq("day", day).maybeSingle();
  return data as { kind: string; label: string } | null;
}
async function isSchoolDay(day: string) {
  const wd = new Date(day + "T12:00:00Z").getUTCDay();
  if (wd === 0 || wd === 6) return false;
  const info = await schoolInfo(day);
  return !(info && info.kind === "off");
}

async function handle(intentName: string, intent: any): Promise<Response> {
  switch (intentName) {
    case "AddTodoIntent": {
      const item = slot(intent, "item");
      if (!item) return say("What should I add?", false, "Say, add call the plumber to the to do list.");
      await db.from("jarvis_items").insert({ list: "todo", title: item.charAt(0).toUpperCase() + item.slice(1) });
      return say(`Added ${item} to the family to-do list.`);
    }
    case "SetLunchIntent": {
      const kidName = slot(intent, "kid").toLowerCase(), choiceRaw = slot(intent, "choice").toLowerCase();
      const kid = KIDS[kidName];
      if (!kid) return say("Which kid? Zelda, Lily or Titus?", false, "Say, Lily is buying lunch Friday.");
      const buy = /buy|get|hot|school/.test(choiceRaw);
      const day = pickDate(intent?.slots?.date?.value);
      if (!(await isSchoolDay(day))) return say(`There's no school ${dayWord(day)}.`);
      if (buy) await db.from("jarvis_lunch").upsert({ day, kid_id: kid, choice: "buy", set_at: new Date().toISOString() });
      else await db.from("jarvis_lunch").delete().eq("day", day).eq("kid_id", kid);
      return say(`Got it. ${NAMES[kid]} is ${buy ? "buying" : "packing"} lunch ${dayWord(day)}.`);
    }
    case "LunchQueryIntent": {
      const day = pickDate(intent?.slots?.date?.value);
      if (!(await isSchoolDay(day))) { const info = await schoolInfo(day); return say(`No school ${dayWord(day)}${info ? ", it's " + info.label.toLowerCase() : ""}.`); }
      const { data } = await db.from("jarvis_lunch").select("kid_id").eq("day", day).eq("choice", "buy");
      const buyers = (data ?? []).map((x: any) => NAMES[x.kid_id]).filter(Boolean);
      const packers = Object.values(NAMES).filter((n) => !buyers.includes(n));
      let text = buyers.length ? `${list(buyers)} ${buyers.length > 1 ? "are" : "is"} buying lunch ${dayWord(day)}.` : `Everyone is packing lunch ${dayWord(day)}.`;
      if (buyers.length && packers.length) text += ` ${list(packers)} ${packers.length > 1 ? "are" : "is"} packing.`;
      const { data: menu } = await db.from("jarvis_menu").select("school,items").eq("day", day);
      if (menu && menu.length) text += " On the menu: " + [...new Set(menu.map((m: any) => m.items))].join(", or ") + ".";
      return say(text);
    }
    case "HairQueryIntent": {
      const day = pickDate(intent?.slots?.date?.value);
      const wd = ((new Date(day + "T12:00:00Z").getUTCDay() + 6) % 7) + 1;
      const { data } = await db.from("jarvis_kid_info").select("kid_id,hair_up_days");
      const who = (data ?? []).filter((r: any) => (r.hair_up_days ?? []).includes(wd)).map((r: any) => NAMES[r.kid_id]);
      if (!(await isSchoolDay(day))) return say(`No school ${dayWord(day)}, so no hair rules.`);
      return say(who.length ? `Yes. ${list(who)} needs hair up ${dayWord(day)}.` : `No hair-up day ${dayWord(day)}.`);
    }
    case "TodayIntent": {
      const day = pickDate(intent?.slots?.date?.value);
      const { data } = await db.from("jarvis_cache").select("value").eq("key", "calendars").maybeSingle();
      const cal = (data?.value ?? {}) as Record<string, { events?: any[] }>;
      const parts: string[] = [];
      const info = await schoolInfo(day);
      if (info) parts.push(info.kind === "off" ? `No school, ${info.label.toLowerCase()}.` : `${info.label}.`);
      for (const [key, who] of [["family", "For the family"], ["hannah", "Hannah has"], ["adam", "Adam has"]] as const) {
        const evs = (cal[key]?.events ?? []).filter((e) => e.date === day);
        if (!evs.length) continue;
        const words = evs.slice(0, 4).map((e) => (e.allDay ? e.title : `${e.title} at ${hm12(e.start)}`));
        parts.push(`${who} ${list(words)}.`);
      }
      return say(parts.length ? `${dayWord(day) === "today" ? "Today" : "On " + dayWord(day)}: ${parts.join(" ")}` : `Nothing on the calendars ${dayWord(day)}.`);
    }
    case "CountdownIntent": {
      const title = slot(intent, "event");
      const day = intent?.slots?.date?.value;
      if (!title || !day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return say("Tell me the event and the date. For example, count down to Disney on February twentieth.", false, "What should I count down to, and when?");
      await db.from("jarvis_countdowns").insert({ title: title.charAt(0).toUpperCase() + title.slice(1), day });
      const n = Math.round((Date.parse(day) - Date.parse(todayStr())) / 864e5);
      return say(`Added. ${n} days until ${title}.`);
    }
    case "RememberIntent": {
      // "Remind Zelda to bring her violin tomorrow" -> a don't-forget note for that day. No kid named = everyone.
      const thing = slot(intent, "thing").replace(/^(her|his|their|the|a|an)\s+/i, "");
      if (!thing) return say("What should I remember? For example, Zelda needs her violin tomorrow.", false, "What should I remember?");
      const kidName = slot(intent, "kid").toLowerCase(), kid = KIDS[kidName] ?? null;
      const raw = intent?.slots?.date?.value;
      const nowH = +new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date());
      const day = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : (nowH >= 12 ? addDays(todayStr(), 1) : todayStr());
      const title = thing.charAt(0).toUpperCase() + thing.slice(1);
      await db.from("jarvis_notes").insert({ kind: "forget", kid_id: kid, title, day, source: "Alexa" });
      return say(`Got it. ${kid ? NAMES[kid] : "Everyone"}, ${thing}, ${dayWord(day)}.`);
    }
    case "AMAZON.HelpIntent":
      return say("You can say, Lily is buying lunch Friday. Zelda needs her violin tomorrow. Add call the plumber to the to do list. Who's buying lunch tomorrow. Or, what's going on today. What would you like?", false, "What would you like?");
    case "AMAZON.StopIntent":
    case "AMAZON.CancelIntent":
    case "AMAZON.NavigateHomeIntent":
      return say("Okay.");
    default:
      return say("Sorry, I didn't catch that. Try, who's buying lunch tomorrow, or, what's going on today.", false, "What would you like?");
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Jarvis Alexa endpoint", { status: 200 });
  let body: any;
  try { body = await req.json(); } catch { return new Response("bad request", { status: 400 }); }

  // Only our skill, and only fresh requests.
  const appId = body?.session?.application?.applicationId ?? body?.context?.System?.application?.applicationId;
  const { data: cfg } = await db.from("jarvis_config").select("value").eq("key", "alexa_skill_id").maybeSingle();
  if (!cfg?.value || appId !== cfg.value) return new Response("forbidden", { status: 403 });
  const ts = Date.parse(body?.request?.timestamp ?? "");
  if (!ts || Math.abs(Date.now() - ts) > 150_000) return new Response("stale", { status: 400 });

  const type = body?.request?.type;
  console.log("alexa", type, body?.request?.intent?.name ?? "", JSON.stringify(body?.request?.intent?.slots ?? {}));
  if (type === "LaunchRequest") return say("Jarvis here. What do you need?", false, "You can say, who's buying lunch tomorrow, or, what's going on today.");
  if (type === "SessionEndedRequest") return new Response(JSON.stringify({ version: "1.0", response: {} }), { headers: { "Content-Type": "application/json" } });
  if (type === "IntentRequest") {
    try { return await handle(body.request.intent?.name, body.request.intent); }
    catch (e) { console.error(e); return say("Sorry, Jarvis had a problem saving that. Try again in a minute."); }
  }
  return say("Okay.");
});
