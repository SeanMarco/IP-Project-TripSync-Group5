import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const OTM_KINDS: Record<string, string> = {
  landmark: "historic,architecture,religion",
  attraction: "museums,amusements,cultural,theatres_and_entertainments,urban_environment",
  park: "natural,gardens_and_parks,beaches,view_points",
  restaurant: "foods",
  hotel: "accomodations",
  shopping: "shops,marketplaces",
  other: "interesting_places",
};

const GEO_CATS: Record<string, string> = {
  landmark: "tourism.sights,heritage",
  attraction: "tourism.attraction,entertainment",
  park: "leisure.park,natural,beach",
  restaurant: "catering",
  hotel: "accommodation",
  shopping: "commercial.shopping_mall,commercial.marketplace",
  other: "religion,entertainment",
};

const label = (kinds = "") => kinds.split(",")[0]?.replace(/_/g, " ") ?? "";

async function openTripMap(lat: number, lng: number, radius: number, group: string) {
  const key = Deno.env.get("OPENTRIPMAP_KEY");
  if (!key) return [];
  const url = `https://api.opentripmap.com/0.1/en/places/radius?radius=${radius}&lat=${lat}&lon=${lng}&kinds=${OTM_KINDS[group]}&rate=1&format=json&limit=300&apikey=${key}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res?.ok) return [];
  const rows = await res.json().catch(() => []);
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r.name && r.point)
    .map((r) => ({
      id: `otm-${r.xid}`, name: r.name, lat: r.point.lat, lng: r.point.lon, rate: r.rate ?? 0,
      description: label(r.kinds), url: `https://opentripmap.com/en/card/${r.xid}`, source: "OpenTripMap",
    }));
}

async function geoapify(lat: number, lng: number, radius: number, group: string) {
  const key = Deno.env.get("GEOAPIFY_KEY");
  if (!key) return [];
  const url = `https://api.geoapify.com/v2/places?categories=${GEO_CATS[group]}&filter=circle:${lng},${lat},${radius}&bias=proximity:${lng},${lat}&limit=200&apiKey=${key}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(12_000) }).catch(() => null);
  if (!res?.ok) return [];
  const data = await res.json().catch(() => ({}));
  return (data.features ?? [])
    .map((f: { properties: Record<string, any> }) => f.properties)
    .filter((p: Record<string, any>) => p.name)
    .map((p: Record<string, any>) => ({
      id: `geo-${p.place_id}`, name: p.name, lat: p.lat, lng: p.lon, rate: 0,
      description: label((p.categories ?? []).at(-1)?.split(".").at(-1)), address: p.address_line2 ?? "",
      hours: p.opening_hours ?? "", website: p.website ?? "", source: "Geoapify",
    }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY") ?? req.headers.get("apikey") ?? "", {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return reply({ error: "Please sign in first." }, 401);

  const body = await req.json().catch(() => ({}));
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const radius = Math.min(Math.max(Number(body.radius) || 5000, 500), 20000);
  const group = String(body.group ?? "");
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return reply({ error: "Bad location." }, 400);
  if (!OTM_KINDS[group]) return reply({ error: "Unknown category." }, 400);

  const [a, b] = await Promise.all([openTripMap(lat, lng, radius, group), geoapify(lat, lng, radius, group)]);
  return reply({ places: [...a, ...b] });
});
