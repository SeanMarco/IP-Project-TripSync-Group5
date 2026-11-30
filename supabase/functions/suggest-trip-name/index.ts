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
  return calls.length > 10;
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");
const whole = (value: unknown, min: number, max: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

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
  if (tooMany(user.id)) return reply({ error: "Too many suggestions in a row. Wait a minute and try again." }, 429);

  const body = await req.json().catch(() => ({}));
  const destination = clean(body.destination, 80);
  const country = clean(body.country, 80);
  const days = whole(body.days, 1, 366);
  const travelers = whole(body.travelers, 1, 99);
  const title = clean(body.title, 80);
  const tagline = clean(body.tagline, 120);
  const avoid = (Array.isArray(body.avoid) ? body.avoid : []).map((a: unknown) => clean(a, 120)).filter(Boolean).slice(0, 30);
  if (!destination) return reply({ error: "Destination is required." }, 400);

  const trip = [
    `Destination: ${destination}${country ? ", " + country : ""}`,
    days ? `Length: ${days} days` : "",
    travelers ? `Travelers: ${travelers}` : "",
    title ? `Trip name: ${title}` : "",
    tagline ? `Vibe: ${tagline}` : "",
  ].filter(Boolean).join("\n");

  const prompt = `You name trips for a travel planning app.
Suggest 3 short, catchy trip names (2 to 5 words each) and a one-line tagline (max 8 words) for each.
Base every suggestion on what this place is really known for: its landmarks, nature, food, culture, festivals or local words. Each of the 3 should use a different idea. Avoid generic names like "${destination} Getaway" or "Escape to ${destination}".
If a trip name is given, keep it and write 3 different taglines that fit it.
${trip}
${avoid.length ? `Do not repeat or closely copy any of these earlier suggestions:\n- ${avoid.join("\n- ")}` : ""}
Reply only with JSON in this format: [{"name": "...", "tagline": "..."}]`;

  const models = [Deno.env.get("GEMINI_MODEL") ?? "gemini-3.8-flash", "gemini-3.6-flash", "gemini-2.5-flash"];
  let res: Response | null = null;
  for (const model of models) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: { "x-goog-api-key": Deno.env.get("GEMINI_API_KEY") ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 1 },
      }),
    }).catch(() => null);
    if (!res) continue;
    if (res.ok || ![404, 429, 500, 503].includes(res.status)) break;
    console.warn(`${model} unavailable (${res.status}), trying the next model`);
  }

  if (!res?.ok) {
    const detail = res ? (await res.json().catch(() => ({}))).error?.message ?? "" : "timed out";
    console.error("Gemini error", res?.status, detail);
    return reply({ error: "The AI service is unavailable right now." }, 502);
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";

  try {
    const suggestions = JSON.parse(text)
      .filter((s: { name?: unknown }) => typeof s?.name === "string")
      .slice(0, 3)
      .map((s: { name: string; tagline?: string }) => ({ name: s.name.slice(0, 80), tagline: (s.tagline ?? "").slice(0, 120) }));
    return reply({ suggestions });
  } catch {
    console.error("Could not read the AI reply:", text);
    return reply({ error: "Could not read the AI reply." }, 502);
  }
});