// jarvis-verse: one verse a day for the family dashboard, text from the ESV API.
// The ESV key comes from the ESV_API_KEY secret (or jarvis_config key 'esv_key'). Cached per day in jarvis_cache.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// Short, family-friendly verses; one per day, in order, repeating.
const VERSES = [
  "Joshua 1:9", "Proverbs 3:5-6", "Philippians 4:13", "Psalm 118:24", "Jeremiah 29:11", "John 3:16", "Psalm 46:1",
  "Isaiah 40:31", "Romans 8:28", "Matthew 5:16", "Psalm 23:1", "1 Corinthians 16:14", "Ephesians 4:32", "Colossians 3:23",
  "Proverbs 17:17", "Psalm 119:105", "Matthew 6:33", "Philippians 4:6", "Isaiah 41:10", "John 14:27", "Psalm 56:3",
  "Galatians 5:22-23", "1 John 4:19", "Lamentations 3:22-23", "Psalm 139:14", "Micah 6:8", "Romans 12:12", "2 Timothy 1:7",
  "Proverbs 16:3", "Psalm 37:4", "Matthew 11:28", "Hebrews 13:8", "1 Peter 5:7", "Psalm 34:8", "Zephaniah 3:17",
  "Deuteronomy 31:6", "Psalm 9:1", "Colossians 3:13", "John 15:12", "Psalm 100:5", "Isaiah 26:3", "Romans 15:13",
  "Proverbs 15:1", "James 1:5", "Psalm 121:1-2", "1 Thessalonians 5:16-18", "Ephesians 2:10", "Psalm 27:1", "John 8:12",
  "Philippians 2:3", "Psalm 145:9", "Matthew 22:37", "Romans 12:10", "Proverbs 22:6", "Psalm 16:11", "Nehemiah 8:10",
  "1 Timothy 4:12", "Psalm 90:12", "Hebrews 11:1", "John 16:33",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let code = "";
  try { code = String((await req.json()).code ?? ""); } catch { /* empty */ }
  const { data: ok } = await db.rpc("_code_ok", { p: code });
  if (!ok) return json({ error: "locked" }, 401);

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
  const { data: cached } = await db.from("jarvis_cache").select("value").eq("key", "verse").maybeSingle();
  if ((cached?.value as any)?.date === today) return json(cached!.value);

  let key = Deno.env.get("ESV_API_KEY") ?? "";
  if (!key) {
    const { data } = await db.from("jarvis_config").select("value").eq("key", "esv_key").maybeSingle();
    key = data?.value ?? "";
  }
  if (!key) return json({ error: "no_key" }, 200);

  const dayNum = Math.floor(Date.parse(today) / 864e5);
  const ref = VERSES[dayNum % VERSES.length];
  const u = "https://api.esv.org/v3/passage/text/?" + new URLSearchParams({
    q: ref, "include-passage-references": "false", "include-verse-numbers": "false", "include-first-verse-numbers": "false",
    "include-footnotes": "false", "include-headings": "false", "include-short-copyright": "false", "indent-poetry": "false",
  });
  const r = await fetch(u, { headers: { Authorization: `Token ${key}` } });
  if (!r.ok) return json({ error: `esv ${r.status}` }, 200);
  const j = await r.json();
  const text = String((j.passages ?? [])[0] ?? "").replace(/\s+/g, " ").trim();
  if (!text) return json({ error: "empty" }, 200);
  const value = { date: today, ref: j.canonical ?? ref, text };
  await db.from("jarvis_cache").upsert({ key: "verse", value, updated_at: new Date().toISOString() });
  return json(value);
});
