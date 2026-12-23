// jarvis-verse: the Bible app's (YouVersion) verse of the day for the family dashboard.
// YouVersion picks the verse (key: jarvis_config 'youversion_key'). Text is ESV when an ESV key is set
// (secret ESV_API_KEY or jarvis_config 'esv_key'); otherwise the Berean Standard Bible from YouVersion,
// since this YouVersion key cannot serve ESV text. Cached per day in jarvis_cache 'verse'.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const cfg = async (k: string) => (await db.from("jarvis_config").select("value").eq("key", k).maybeSingle()).data?.value ?? "";
const BSB = 3034;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let code = "";
  try { code = String((await req.json()).code ?? ""); } catch { /* empty */ }
  const { data: ok } = await db.rpc("_code_ok", { p: code });
  if (!ok) return json({ error: "locked" }, 401);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const { data: cached } = await db.from("jarvis_cache").select("value").eq("key", "verse").maybeSingle();
  if ((cached?.value as any)?.date === today) return json(cached!.value);

  const yv = await cfg("youversion_key");
  if (!yv) return json({ error: "no_key" }, 200);
  const H = { "X-YVP-App-Key": yv };
  const [y, m, d] = today.split("-").map(Number);
  const dayOfYear = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5) + 1;

  const v = await fetch(`https://api.youversion.com/v1/verse_of_the_days/${dayOfYear}`, { headers: H });
  if (!v.ok) return json({ error: `votd ${v.status}` }, 200);
  const passage = (await v.json()).passage_id as string;

  const p = await fetch(`https://api.youversion.com/v1/bibles/${BSB}/passages/${encodeURIComponent(passage)}?format=text`, { headers: H });
  if (!p.ok) return json({ error: `passage ${p.status}` }, 200);
  const pj = await p.json();
  let ref = String(pj.reference ?? passage), text = String(pj.content ?? "").replace(/\s+/g, " ").trim(), version = "BSB";

  const esv = Deno.env.get("ESV_API_KEY") || await cfg("esv_key");
  if (esv) {
    const u = "https://api.esv.org/v3/passage/text/?" + new URLSearchParams({
      q: ref, "include-passage-references": "false", "include-verse-numbers": "false", "include-first-verse-numbers": "false",
      "include-footnotes": "false", "include-headings": "false", "include-short-copyright": "false", "indent-poetry": "false",
    });
    try {
      const r = await fetch(u, { headers: { Authorization: `Token ${esv}` } });
      if (r.ok) {
        const j = await r.json();
        const t = String((j.passages ?? [])[0] ?? "").replace(/\s+/g, " ").trim();
        if (t) { text = t; ref = j.canonical ?? ref; version = "ESV"; }
      }
    } catch { /* keep BSB */ }
  }
  if (!text) return json({ error: "empty" }, 200);
  const value = { date: today, ref, text, version };
  await db.from("jarvis_cache").upsert({ key: "verse", value, updated_at: new Date().toISOString() });
  return json(value);
});
