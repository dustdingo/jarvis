// jarvis-photos: reads the family's shared Google Photos album link (jarvis_config 'photos_album', never in the repo)
// and keeps a list of its photos in jarvis_cache 'photos'. Called hourly by pg_cron with jarvis_config 'cron_token'.
// Google has no supported API for this; it reads the album's public share page, so it can break if Google changes it.
// When that happens the old list stays in place and the tablet keeps showing it.
import { createClient } from "npm:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const cfg = async (k: string) => (await db.from("jarvis_config").select("value").eq("key", k).maybeSingle()).data?.value as string | undefined;

Deno.serve(async (req) => {
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  if (!body.cron || body.cron !== await cfg("cron_token")) return new Response("Not found", { status: 404 });
  // {demo: n}: copy n photos from the cached list into jarvis_cache 'demo_photos' as base64 (used to make the welcome video).
  if (body.demo) {
    const { data } = await db.from("jarvis_cache").select("value").eq("key", "photos").maybeSingle();
    const list = ((data?.value as any)?.photos ?? []).filter((p: any) => p.w > p.h).slice(0, Math.min(8, +body.demo || 4));
    const out = [];
    for (const p of list) {
      const img = new Uint8Array(await (await fetch(p.u + "=w1000-h800")).arrayBuffer());
      let bin = ""; for (let i = 0; i < img.length; i += 8192) bin += String.fromCharCode(...img.subarray(i, i + 8192));
      out.push({ w: p.w, h: p.h, b64: btoa(bin) });
    }
    await db.from("jarvis_cache").upsert({ key: "demo_photos", value: out });
    return Response.json({ ok: true, count: out.length });
  }
  const album = await cfg("photos_album");
  if (!album) return Response.json({ ok: false, reason: "no album set" });
  const r = await fetch(album, { headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/124 Safari/537.36" }, redirect: "follow" });
  if (!r.ok) return Response.json({ ok: false, status: r.status });
  const html = await r.text();
  const seen = new Set<string>(), photos: { u: string; w: number; h: number }[] = [];
  for (const m of html.matchAll(/\["(https:\/\/lh3\.googleusercontent\.com\/pw\/[A-Za-z0-9_\-]+)",(\d+),(\d+)/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    photos.push({ u: m[1], w: +m[2], h: +m[3] });
  }
  if (!photos.length) return Response.json({ ok: false, reason: "no photos found (page format may have changed)" });
  await db.from("jarvis_cache").upsert({ key: "photos", value: { fetchedAt: new Date().toISOString(), photos } });
  return Response.json({ ok: true, count: photos.length });
});
