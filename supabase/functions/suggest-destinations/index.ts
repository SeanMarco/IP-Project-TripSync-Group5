import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const recent = new Map<string, number[]>();

function tooMany(userId: string) {
  const now = Date.now();
  const calls = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  calls.push(now);
  recent.set(userId, calls);
  return calls.length > 6;
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "";
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, key, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ error: "Please sign in first." }, 401);
  if (tooMany(user.id)) return reply({ error: "Too many requests. Wait a minute and try again." }, 429);
  if (!Deno.env.get("GROQ_API_KEY")) return reply({ error: "GROQ_API_KEY is not set." }, 500);

  const body = await req.json().catch(() => ({}));
  const trips = (Array.isArray(body.trips) ? body.trips : []).slice(0, 10)
    .map((t: { destination?: unknown; country?: unknown }) => [clean(t?.destination, 80), clean(t?.country, 80)].filter(Boolean).join(", "))
    .filter(Boolean);
  const month = clean(body.month, 20) || new Date().toLocaleString("en", { month: "long" });

  const prompt = `You recommend travel destinations for a trip planning app.
Suggest 6 different destinations (cities, islands or regions) that are great to visit in ${month}.
${trips.length ? `This traveler has planned trips to: ${trips.join("; ")}. Suggest new places with a similar feel, and do not repeat those.` : "This traveler has no trips yet, so mix famous and underrated places from different parts of the world."}
Include at least one place in the Philippines or Southeast Asia.
For each, write a tagline of at most 8 words saying why it is worth going in ${month}.
Reply only with JSON in this format: {"destinations": [{"name": "...", "country": "...", "tagline": "..."}]}`;

  const models = [...new Set([
    Deno.env.get("GROQ_MODEL") || "openai/gpt-oss-120b",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-20b",
  ])];
  let res: Response | null = null;
  for (const model of models) {
    res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${Deno.env.get("GROQ_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" },
        temperature: 0.9,
      }),
    }).catch(() => null);
    if (res?.ok) break;
    console.warn(`${model} unavailable (${res?.status ?? "timed out"}), trying the next model`);
  }

  if (!res?.ok) return reply({ error: "The AI service is unavailable right now." }, 502);

  try {
    const data = await res.json();
    const list = JSON.parse(data.choices?.[0]?.message?.content ?? "{}").destinations ?? [];
    const destinations = list
      .filter((d: { name?: unknown }) => typeof d?.name === "string" && d.name.trim())
      .slice(0, 6)
      .map((d: { name: string; country?: string; tagline?: string }) => ({
        name: d.name.slice(0, 80),
        country: (d.country ?? "").slice(0, 80),
        tagline: (d.tagline ?? "").slice(0, 120),
      }));
    if (!destinations.length) throw new Error("empty");
    return reply({ destinations });
  } catch {
    return reply({ error: "Could not read the AI reply." }, 502);
  }
});