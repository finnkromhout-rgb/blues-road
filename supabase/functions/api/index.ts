// Blues Road: één functie voor het leaderboard, aanmoedigingen en de dagelijkse meldingen.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLIC = "BMwW1sujIxx9I8j2r-HNU3bQL6sGLodMP-GPrO8bRanRyRPVYiccItucoth3T6o4za4j0uYUroBo1hlmVBxzYAI";
const env = (k: string) => Deno.env.get(k) || "";
const db = () => createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const out = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function amsterdam(now = new Date()) {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const hm = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  const [h, m] = hm.split(":").map(Number);
  return { date, mins: h * 60 + m, hm };
}
const WINDOWS: [string, number, number][] = [["middag", 12 * 60 + 40, 14 * 60 + 30], ["avond", 18 * 60 + 40, 20 * 60 + 30], ["laat", 21 * 60 + 40, 23 * 60 + 15]];
const NUDGES_PER_DAY = 2;

let vapidSet = false;
function vapid() {
  if (!vapidSet) { webpush.setVapidDetails(env("VAPID_SUBJECT") || "mailto:noreply@example.com", VAPID_PUBLIC, env("VAPID_PRIVATE")); vapidSet = true; }
}
// Stuurt een melding naar alle telefoons van één speler. Afgemelde telefoons worden opgeruimd.
async function pushTo(sb: ReturnType<typeof db>, player: string, payload: unknown) {
  vapid();
  const { data: subs } = await sb.from("subs").select("endpoint, sub").eq("player", player);
  let ok = 0;
  for (const s of subs || []) {
    try { await webpush.sendNotification(s.sub, JSON.stringify(payload), { TTL: 3 * 3600, urgency: "normal" }); ok++; }
    catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      console.log("push mislukt", player, code);
      if (code === 404 || code === 410) await sb.from("subs").delete().eq("endpoint", s.endpoint);
    }
  }
  return ok;
}
async function auth(sb: ReturnType<typeof db>, player: string, token: string) {
  if (!player || !token) return null;
  const { data } = await sb.from("players").select("id, name, token_hash").eq("id", player).maybeSingle();
  if (!data || !data.token_hash || data.token_hash !== (await sha(token))) return null;
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: Record<string, any> = {};
  try { b = req.method === "POST" ? await req.json() : Object.fromEntries(new URL(req.url).searchParams); } catch (_) { b = {}; }
  const action = String(b.action || "");
  const sb = db();
  const { date, mins, hm } = amsterdam();

  try {
    // Telefoon koppelen aan een speler. Lukt één keer; daarna heeft alleen die telefoon de sleutel.
    if (action === "register") {
      const { data: p } = await sb.from("players").select("id, token_hash").eq("id", String(b.player || "")).maybeSingle();
      if (!p) return out({ error: "onbekende speler" }, 404);
      if (p.token_hash) return out({ error: "al gekoppeld" }, 409);
      const token = crypto.randomUUID() + crypto.randomUUID();
      await sb.from("players").update({ token_hash: await sha(token) }).eq("id", p.id);
      return out({ ok: true, token });
    }

    // Leaderboard en ontvangen aanmoedigingen.
    if (action === "board") {
      const { data: players } = await sb.from("players").select("id, name, stats, updated_at").order("id");
      const me = String(b.player || "");
      let sentToday: Record<string, number> = {}, inbox: unknown[] = [];
      if (me) {
        const { data: s } = await sb.from("nudges").select("to_player").eq("from_player", me).eq("day", date);
        (s || []).forEach((r) => (sentToday[r.to_player] = (sentToday[r.to_player] || 0) + 1));
        const { data: i } = await sb.from("nudges").select("id, from_player, msg, created_at").eq("to_player", me).order("created_at", { ascending: false }).limit(5);
        inbox = i || [];
      }
      return out({ ok: true, players, sentToday, inbox, perDay: NUDGES_PER_DAY, today: date });
    }

    // Alles hieronder vraagt om de sleutel van de telefoon.
    if (["update", "subscribe", "nudge"].includes(action)) {
      const me = await auth(sb, String(b.player || ""), String(b.token || ""));
      if (!me) return out({ error: "niet gekoppeld" }, 401);

      if (action === "update") {
        const stats = b.stats && typeof b.stats === "object" ? b.stats : {};
        if (JSON.stringify(stats).length > 12000) return out({ error: "te groot" }, 413);
        await sb.from("players").update({ stats, updated_at: new Date().toISOString() }).eq("id", me.id);
        return out({ ok: true });
      }

      if (action === "subscribe") {
        const sub = b.sub;
        if (!sub || typeof sub.endpoint !== "string" || !sub.keys) return out({ error: "ongeldige melding-code" }, 400);
        await sb.from("subs").upsert({ endpoint: sub.endpoint, player: me.id, sub });
        return out({ ok: true });
      }

      if (action === "nudge") {
        const to = String(b.to || "");
        const msg = String(b.msg || "").trim().slice(0, 140);
        if (!msg) return out({ error: "leeg bericht" }, 400);
        if (to === me.id) return out({ error: "jezelf aanmoedigen kan niet" }, 400);
        const { data: target } = await sb.from("players").select("id").eq("id", to).maybeSingle();
        if (!target) return out({ error: "onbekende speler" }, 404);
        const { count } = await sb.from("nudges").select("id", { count: "exact", head: true }).eq("from_player", me.id).eq("to_player", to).eq("day", date);
        if ((count || 0) >= NUDGES_PER_DAY) return out({ error: "max", left: 0 }, 429);
        await sb.from("nudges").insert({ from_player: me.id, to_player: to, msg, day: date });
        const delivered = await pushTo(sb, to, { nudge: { from: me.name, fromId: me.id, msg } });
        return out({ ok: true, delivered, left: NUDGES_PER_DAY - (count || 0) - 1 });
      }
    }

    // Dagelijkse meldingen: cron-job.org roept dit aan rond 12:45, 18:45 en 21:45.
    if (action === "remind") {
      if (!env("CRON_SECRET") || (req.headers.get("x-cron-secret") || b.secret) !== env("CRON_SECRET")) return out({ error: "geen toegang" }, 401);
      const force = ["middag", "avond", "laat"].includes(String(b.slot)) ? String(b.slot) : "";
      const found = WINDOWS.find(([, a, z]) => mins >= a && mins <= z);
      const slot = force || (found && found[0]);
      if (!slot) return out({ ok: true, skipped: "geen meldmoment (" + hm + ")" });
      const only = b.player ? String(b.player) : "";
      const { data: players } = await sb.from("players").select("id");
      const result: Record<string, unknown> = {};
      for (const p of players || []) {
        if (only && p.id !== only) continue;
        const key = date + ":" + slot + ":" + p.id;
        if (!force) {
          const { data: done } = await sb.from("sent").select("key").eq("key", key).maybeSingle();
          if (done) { result[p.id] = "al verstuurd"; continue; }
        }
        const n = await pushTo(sb, p.id, { slot });
        result[p.id] = n;
        if (n && !force) await sb.from("sent").upsert({ key });
      }
      return out({ ok: true, slot, result });
    }

    return out({ ok: true, hello: "Blues Road api", time: hm });
  } catch (e) {
    console.error(e);
    return out({ error: String((e as Error).message || e) }, 500);
  }
});
