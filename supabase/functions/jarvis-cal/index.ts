// jarvis-cal: returns the next 8 days of events from the family's private calendar feeds.
// Feed URLs live in public.jarvis_config (cal_adam, cal_hannah, cal_family, cal_kids) and never reach the browser.
// The caller must send the family code; results are cached for 10 minutes in public.jarvis_cache.
// A scheduled database job (pg_cron) also calls it every 10 minutes with {cron: <jarvis_config cron_token>},
// which forces a fresh pull, so the data stays current even when no screen is open.
import { createClient } from "npm:@supabase/supabase-js@2";
import ICAL from "npm:ical.js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const FEEDS = ["adam", "hannah", "family", "kids"] as const;
const TZ = "America/New_York";
const CACHE_MS = 10 * 60 * 1000;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function local(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

type Ev = { date: string; start: string | null; end: string | null; allDay: boolean; title: string; location: string };

function expand(icsText: string, from: Date, to: Date): Ev[] {
  const comp = new ICAL.Component(ICAL.parse(icsText));
  for (const tz of comp.getAllSubcomponents("vtimezone")) ICAL.TimezoneService.register(tz);
  const out: Ev[] = [];
  const vevents = comp.getAllSubcomponents("vevent");
  const exceptions = new Map<string, any[]>();
  for (const ve of vevents) {
    const ev = new ICAL.Event(ve);
    if (ev.isRecurrenceException()) {
      const list = exceptions.get(ev.uid) ?? [];
      list.push(ve);
      exceptions.set(ev.uid, list);
    }
  }
  const fromDate = local(from).date, toDate = local(to).date;
  const push = (title: string, location: string, s: any, e: any) => {
    const sd = s.toJSDate();
    if (sd > to) return;
    if (s.isDate) {
      const cur = new Date(Date.UTC(s.year, s.month - 1, s.day));
      const end = e ? new Date(Date.UTC(e.year, e.month - 1, e.day)) : new Date(cur.getTime() + 864e5);
      if (end.getTime() <= cur.getTime()) end.setTime(cur.getTime() + 864e5);
      while (cur < end) {
        const date = cur.toISOString().slice(0, 10);
        if (date >= fromDate && date <= toDate) out.push({ date, start: null, end: null, allDay: true, title, location });
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
      return;
    }
    const ed = e ? e.toJSDate() : sd;
    if (ed < from) return;
    const a = local(sd), b = local(ed);
    if (a.date > toDate) return;
    out.push({ date: a.date, start: a.time, end: b.date === a.date ? b.time : "23:59", allDay: false, title, location });
  };
  for (const ve of vevents) {
    const base = new ICAL.Event(ve);
    if (base.isRecurrenceException()) continue;
    const status = String(ve.getFirstPropertyValue("status") ?? "").toUpperCase();
    if (status === "CANCELLED") continue;
    const ev = new ICAL.Event(ve, { exceptions: exceptions.get(base.uid) ?? [] });
    const title = (ev.summary || "Busy").trim();
    const location = (ev.location || "").trim();
    if (!ev.isRecurring()) {
      push(title, location, ev.startDate, ev.endDate);
      continue;
    }
    const it = ev.iterator();
    let next: any;
    let guard = 0;
    const early = new Date(from.getTime() - 864e5 * 2);
    while ((next = it.next()) && guard++ < 5000) {
      const nd = next.toJSDate();
      if (nd > to) break;
      if (nd < early) continue;
      const occ = ev.getOccurrenceDetails(next);
      push((occ.item.summary || title).trim(), (occ.item.location || location).trim(), occ.startDate, occ.endDate);
    }
  }
  out.sort((x, y) => (x.date + (x.allDay ? "00:00" : x.start)).localeCompare(y.date + (y.allDay ? "00:00" : y.start)));
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let body: any = {};
  try { body = await req.json(); } catch { /* empty body */ }
  let fromCron = false;
  if (body.cron) {
    const { data: t } = await db.from("jarvis_config").select("value").eq("key", "cron_token").maybeSingle();
    fromCron = !!t?.value && body.cron === t.value;
  }
  if (!fromCron) {
    const { data: ok } = await db.rpc("_code_ok", { p: String(body.code ?? "") });
    if (!ok) return json({ error: "locked" }, 401);
  }

  const { data: cached } = await db.from("jarvis_cache").select("value, updated_at").eq("key", "calendars").maybeSingle();
  if (!fromCron && cached && Date.now() - new Date(cached.updated_at).getTime() < CACHE_MS) return json(cached.value);

  const { data: cfg } = await db.from("jarvis_config").select("key, value").like("key", "cal_%");
  const urls: Record<string, string> = Object.fromEntries((cfg ?? []).map((r: any) => [r.key.slice(4), r.value]));
  const from = new Date(Date.now() - 6 * 3600e3);
  const to = new Date(Date.now() + 8 * 864e5);
  const result: Record<string, unknown> = { fetchedAt: new Date().toISOString() };
  for (const f of FEEDS) {
    const url = urls[f];
    if (!url) { result[f] = { status: "not_set", events: [] }; continue; }
    try {
      const r = await fetch(url, { headers: { "User-Agent": "Jarvis family dashboard" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      result[f] = { status: "ok", events: expand(await r.text(), from, to) };
    } catch (e) {
      const prev = (cached?.value as any)?.[f];
      result[f] = { status: "error", error: String(e), events: prev?.events ?? [] };
    }
  }
  await db.from("jarvis_cache").upsert({ key: "calendars", value: result, updated_at: new Date().toISOString() });
  return json(result);
});
