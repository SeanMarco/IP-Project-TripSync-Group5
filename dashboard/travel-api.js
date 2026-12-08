const TravelAPI = (() => {
  const cache = new Map();

  const memo = (key, load) => {
    if (!cache.has(key)) {
      cache.set(key, load().catch((error) => {
        console.error(`TravelAPI ${key} failed:`, error);
        cache.delete(key);
        return null;
      }));
    }
    return cache.get(key);
  };

  const timedFetch = (url, options = {}, ms = 12000) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
  };

  const getJSON = async (url, options) => {
    const res = await timedFetch(url, options);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return res.json();
  };

  const geocode = (name, country = '') => memo(`geocode:${name}|${country}`, async () => {
    const { results = [] } = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&name=${encodeURIComponent(name)}`);
    const hit = results.find((r) => country && r.country?.toLowerCase() === country.toLowerCase()) || results[0];
    return hit ? { name: hit.name, country: hit.country, countryCode: hit.country_code, admin1: hit.admin1, lat: hit.latitude, lng: hit.longitude } : null;
  });

  const usablePhoto = (img, thumb) => (img && !/\.svg$/i.test(img.source)
    ? (img.width > 1280 && thumb ? thumb.source.replace(/\/\d+px-/, '/1280px-') : img.source)
    : null);

  const wikiSearch = async (q) => {
    const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrlimit=5'
      + '&prop=pageimages|extracts|info&piprop=original|thumbnail&pithumbsize=1280&exintro=1&explaintext=1&exsentences=3&inprop=url'
      + `&gsrsearch=${encodeURIComponent(q)}`;
    const pages = Object.values((await getJSON(url)).query?.pages || {}).sort((a, b) => a.index - b.index);
    const hit = pages.find((p) => usablePhoto(p.original));
    return hit ? { extract: hit.extract, url: hit.fullurl, photo: usablePhoto(hit.original, hit.thumbnail) } : null;
  };

  const wiki = (name, country = '') => memo(`wiki:${name}|${country}`, async () => {
    let fallback = null;
    for (const title of [name, country && `${name}, ${country}`, `${name} City`].filter(Boolean)) {
      const res = await timedFetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`).catch(() => null);
      if (!res?.ok) continue;
      const page = await res.json();
      if (page.type === 'disambiguation') continue;
      const found = { extract: page.extract, url: page.content_urls?.desktop?.page, photo: usablePhoto(page.originalimage, page.thumbnail) };
      if (found.photo) return found;
      fallback = fallback || found;
    }
    const searched = await wikiSearch([name, country].filter(Boolean).join(' ')).catch(() => null);
    return searched ? { ...searched, extract: fallback?.extract || searched.extract, url: fallback?.url || searched.url } : fallback;
  });

  const CITY_STATES = ['Singapore', 'Monaco', 'Hong Kong', 'Macao', 'Macau', 'Vatican City', 'Luxembourg', 'Andorra'];
  const searchPlaces = (q) => memo(`places:${q.toLowerCase()}`, async () => {
    const data = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(q)}`);
    return (data.results || []).map((r) => ({
      name: (r.name === r.admin1 || r.name === r.country) && !CITY_STATES.includes(r.name) && /^PPL/.test(r.feature_code || '') ? `${r.name} City` : r.name,
      region: r.admin1 && r.admin1 !== r.name ? r.admin1 : '',
      country: r.country || '',
      countryCode: r.country_code,
      lat: r.latitude,
      lng: r.longitude
    }));
  });

  const country = (code) => memo(`country:${code}`, async () => {
    if (!/^[A-Z]{2}$/.test(code)) return null;
    const { data } = await getJSON('https://countries.trevorblades.com/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: `{ country(code: "${code}") { name emoji capital currency languages { name } } }` })
    });
    return data?.country || null;
  });

  const rate = (from, to) => memo(`rate:${from}-${to}`, async () => {
    const value = Number((await getJSON(`https://api.frankfurter.dev/v2/rate/${from.toLowerCase()}/${to.toLowerCase()}`)).rate);
    return Number.isFinite(value) && value > 0 ? value : null;
  });

  const weather = (lat, lng) => getJSON(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
    '&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=5'
  ).catch(() => null);

  const holidays = (code, start, end) => memo(`holidays:${code}:${start}:${end}`, async () => {
    const years = [...new Set([start.slice(0, 4), end.slice(0, 4)])];
    const lists = await Promise.all(years.map(async (year) => {
      const res = await timedFetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${code}`);
      if (!res.ok) return null;
      return res.status === 204 ? [] : res.json();
    }));
    if (lists.includes(null)) return null;
    return lists.flat().filter((h) => h.date >= start && h.date <= end);
  });

  const skipPlace = /^(capital |highly urbanized |component |independent )?(city|province|municipality|town|village|barangay|district|region|neighbou?rhood|suburb|island group)\b|\b(school|university|college|hospital|company|station|road|street|highway|electoral|census|subdivision)\b/i;

  const wikiAround = async (lat, lng, radius) => {
    const params = new URLSearchParams({
      action: 'query', generator: 'geosearch', ggscoord: `${lat}|${lng}`, ggsradius: Math.min(radius, 10000), ggslimit: 50,
      prop: 'coordinates|pageimages|description|info', piprop: 'thumbnail', pithumbsize: 500, pilimit: 50, inprop: 'url',
      format: 'json', origin: '*'
    });
    const { query } = await getJSON(`https://en.wikipedia.org/w/api.php?${params}`);
    return Object.values(query?.pages || {});
  };

  const nearby = (lat, lng, radius = 5000) => memo(`nearby:${lat.toFixed(4)},${lng.toFixed(4)}:${radius}`, async () => {
    const step = radius > 10000 ? (radius / 2) / 111320 : 0;
    const centers = step
      ? [[lat, lng], [lat + step, lng], [lat - step, lng], [lat, lng + step / Math.cos((lat * Math.PI) / 180)], [lat, lng - step / Math.cos((lat * Math.PI) / 180)]]
      : [[lat, lng]];
    const pages = (await Promise.all(centers.map(([a, b]) => wikiAround(a, b, radius).catch(() => [])))).flat();
    const seen = new Set();
    return pages
      .filter((p) => p.coordinates?.[0] && !skipPlace.test(p.description || '') && !seen.has(p.pageid) && seen.add(p.pageid))
      .map((p) => ({
        id: p.pageid, name: p.title, description: p.description || '', photo: p.thumbnail?.source || null,
        url: p.fullurl, lat: p.coordinates[0].lat, lng: p.coordinates[0].lon
      }));
  });

  const findPlace = (q) => memo(`find:${q}`, async () => {
    const rows = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(q)}`);
    return (Array.isArray(rows) ? rows : [])
      .map((r) => ({ name: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }))
      .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lng));
  });

  const OSM = {
    landmark: ['[historic~"^(monument|memorial|castle|fort|ruins|building|landmark|archaeological_site|city_gate|tower|palace)$"]', '[man_made=lighthouse]'],
    attraction: ['[tourism~"^(attraction|theme_park|zoo|aquarium)$"]', '[leisure=water_park]'],
    museum: ['[tourism~"^(museum|gallery)$"]'],
    restaurant: ['[amenity~"^(restaurant|fast_food|food_court)$"]'],
    cafe: ['[amenity~"^(cafe|ice_cream)$"]', '[shop~"^(bakery|pastry|confectionery)$"]'],
    bar: ['[amenity~"^(bar|pub|nightclub|biergarten)$"]'],
    hotel: ['[tourism~"^(hotel|hostel|guest_house|motel|apartment|resort|chalet)$"]'],
    shopping: ['[shop~"^(mall|department_store|souvenir|gift|art|books|supermarket)$"]'],
    market: ['[amenity=marketplace]'],
    park: ['[leisure~"^(park|garden)$"]'],
    beach: ['[natural=beach]', '[leisure=beach_resort]'],
    nature: ['[tourism=viewpoint]', '[natural~"^(peak|volcano|cave_entrance|hot_spring|spring)$"]', '[waterway=waterfall]', '[leisure=nature_reserve]'],
    religion: ['[amenity=place_of_worship]'],
    entertainment: ['[amenity~"^(cinema|theatre|arts_centre|casino|karaoke_box)$"]', '[leisure~"^(bowling_alley|amusement_arcade|escape_game)$"]'],
    wellness: ['[leisure~"^(spa|sauna)$"]', '[shop=massage]', '[amenity=public_bath]'],
    sports: ['[leisure~"^(sports_centre|golf_course|stadium|fitness_centre|ice_rink|marina|horse_riding)$"]', '[amenity=dive_centre]', '[shop=scuba_diving]'],
    essentials: ['[amenity~"^(pharmacy|hospital|clinic|atm|bank|bureau_de_change|police)$"]'],
    transport: ['[amenity~"^(bus_station|ferry_terminal|car_rental|bicycle_rental|taxi)$"]', '[railway=station]', '[aeroway=aerodrome][iata]']
  };
  const OVERPASS_URLS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];

  const overpass = (query) => {
    const body = new URLSearchParams({ data: `[out:json][timeout:10];${query}` });
    return Promise.any(OVERPASS_URLS.map(async (url) => {
      const res = await timedFetch(url, { method: 'POST', body }, 12000);
      if (!res.ok) throw new Error('Bad response');
      const data = await res.json();
      if (data.remark) throw new Error(data.remark);
      return data.elements || [];
    })).catch(() => { throw new Error('Overpass unavailable'); });
  };

  const address = (t) => [[t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' '), t['addr:city'] || t['addr:suburb']].filter(Boolean).join(', ');

  const placesByCategory = (lat, lng, radius, group) => memo(`osm:${group}:${lat.toFixed(4)},${lng.toFixed(4)}:${radius}`, async () => {
    const parts = OSM[group].map((tag) => `nwr(around:${radius},${lat},${lng})${tag}[name];`).join('');
    const rows = await overpass(`(${parts});out center tags 200;`);
    return rows.map((el) => {
      const t = el.tags || {};
      const pLat = el.lat ?? el.center?.lat;
      const pLng = el.lon ?? el.center?.lon;
      return {
        id: `osm-${el.type}-${el.id}`, name: t['name:en'] || t.name, lat: pLat, lng: pLng, group,
        description: [t.cuisine && t.cuisine.replace(/_/g, ' ').replace(/;/g, ', '), t.tourism || t.amenity || t.leisure || t.historic || t.shop || t.natural || t.man_made || t.railway || t.aeroway || (t.waterway && 'waterfall')].filter(Boolean)[0] || '',
        address: address(t), hours: t.opening_hours || '', phone: t.phone || t['contact:phone'] || '', website: t.website || t['contact:website'] || '',
        stars: Number(t.stars) || null, photo: null, url: `https://www.openstreetmap.org/${el.type}/${el.id}`
      };
    }).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  });

  const WIKIDATA_TYPES = {
    landmark: 'wd:Q4989906 wd:Q23413 wd:Q57821 wd:Q839954 wd:Q12518 wd:Q39715 wd:Q16560',
    attraction: 'wd:Q570116 wd:Q194195 wd:Q43501 wd:Q2281788 wd:Q1060829',
    museum: 'wd:Q33506 wd:Q207694 wd:Q1007870',
    park: 'wd:Q22698 wd:Q1107656 wd:Q167346',
    beach: 'wd:Q40080',
    nature: 'wd:Q34038 wd:Q8502 wd:Q35509 wd:Q46169 wd:Q8072',
    religion: 'wd:Q16970 wd:Q44539 wd:Q32815 wd:Q2977 wd:Q44613 wd:Q5393308'
  };

  const wikidata = (lat, lng, radius, group) => memo(`wd:${group}:${lat.toFixed(4)},${lng.toFixed(4)}:${radius}`, async () => {
    if (!WIKIDATA_TYPES[group]) return [];
    const query = `SELECT ?item ?itemLabel ?itemDescription ?coord ?image ?links WHERE {
      SERVICE wikibase:around { ?item wdt:P625 ?coord. bd:serviceParam wikibase:center "Point(${lng} ${lat})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "${radius / 1000}". }
      VALUES ?type { ${WIKIDATA_TYPES[group]} } ?item wdt:P31 ?type. ?item wikibase:sitelinks ?links.
      OPTIONAL { ?item wdt:P18 ?image. }
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    } ORDER BY DESC(?links) LIMIT 150`;
    const data = await getJSON(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`).catch(() => null);
    return (data?.results?.bindings || []).map((b) => {
      const [x, y] = (b.coord.value.match(/-?[\d.]+/g) || []).map(Number);
      return {
        id: `wd-${b.item.value.split('/').pop()}`, name: b.itemLabel?.value, lat: y, lng: x, rate: Number(b.links?.value) || 0,
        description: b.itemDescription?.value || '', photo: b.image ? `${b.image.value.replace('http:', 'https:')}?width=400` : null,
        url: b.item.value.replace('http:', 'https:'), source: 'Wikidata'
      };
    }).filter((p) => p.name && !/^Q\d+$/.test(p.name) && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  });

  const freeTier = (lat, lng, radius, group) => memo(`free:${group}:${lat.toFixed(4)},${lng.toFixed(4)}:${radius}`, async () => {
    if (typeof supabaseClient === 'undefined' || !supabaseClient?.functions) return [];
    const { data, error } = await supabaseClient.functions.invoke('find-places', { body: { lat, lng, radius, group } }).catch(() => ({ error: true }));
    return !error && Array.isArray(data?.places) ? data.places : [];
  });

  const sameName = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const closeBy = (a, b) => Math.abs(a.lat - b.lat) < 0.004 && Math.abs(a.lng - b.lng) < 0.004;

  const morePlaces = async (lat, lng, radius, group) => {
    const lists = await Promise.all([wikidata(lat, lng, radius, group).catch(() => []), freeTier(lat, lng, radius, group).catch(() => [])]);
    return lists.flat();
  };

  function mergePlaces(...lists) {
    const out = [];
    const byName = new Map();
    lists.flat().filter(Boolean).forEach((p) => {
      const key = sameName(p.name);
      const twins = byName.get(key) || [];
      const twin = twins.find((q) => closeBy(q, p));
      if (!twin) {
        const copy = { ...p };
        byName.set(key, [...twins, copy]);
        return out.push(copy);
      }
      ['photo', 'description', 'address', 'hours', 'website', 'url'].forEach((k) => { if (!twin[k] && p[k]) twin[k] = p[k]; });
      twin.rate = Math.max(twin.rate || 0, p.rate || 0);
    });
    return out;
  }

  const stations = (lat, lng) => memo(`stations:${lat.toFixed(3)},${lng.toFixed(3)}`, async () => {
    const rows = await overpass(`(nwr(around:900,${lat},${lng})[~"^(railway|public_transport|amenity)$"~"^(station|bus_station|ferry_terminal)$"][name];nwr(around:25000,${lat},${lng})[aeroway=aerodrome][iata][name];);out center tags 12;`);
    return rows.map((el) => ({
      name: el.tags['name:en'] || el.tags.name,
      kind: el.tags.aeroway ? 'Airport' : el.tags.amenity === 'ferry_terminal' ? 'Ferry terminal' : el.tags.amenity === 'bus_station' ? 'Bus station' : 'Station'
    })).filter((s, i, list) => list.findIndex((x) => x.name === s.name) === i).slice(0, 8);
  });

  const stepText = ({ maneuver: m, name, distance }) => {
    const onto = name ? ` onto ${name}` : '';
    const side = m.modifier ? ` ${m.modifier}` : '';
    const text = {
      depart: `Start${name ? ` on ${name}` : ''}`,
      arrive: 'Arrive at your destination',
      turn: `Turn${side}${onto}`,
      'new name': `Continue${onto}`,
      continue: `Continue${side === ' straight' ? '' : side}${onto}`,
      merge: `Merge${side}${onto}`,
      'on ramp': `Take the ramp${side}${onto}`,
      'off ramp': `Take the exit${side}${onto}`,
      fork: `Keep${side} at the fork${onto}`,
      'end of road': `At the end of the road, turn${side}${onto}`,
      roundabout: `At the roundabout, take exit ${m.exit || 1}${onto}`,
      rotary: `At the roundabout, take exit ${m.exit || 1}${onto}`
    }[m.type] || `Go${side}${onto}`;
    return { text, km: distance / 1000 };
  };

  const route = (profile, a, b) => memo(`route:${profile}:${a.lat},${a.lng}:${b.lat},${b.lng}`, async () => {
    const data = await getJSON(`https://routing.openstreetmap.de/routed-${profile}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson&steps=true`);
    const r = data.routes?.[0];
    return r ? {
      km: r.distance / 1000, minutes: Math.max(1, Math.round(r.duration / 60)), line: r.geometry.coordinates.map(([x, y]) => [y, x]),
      steps: (r.legs?.[0]?.steps || []).map(stepText).filter((s, i, all) => s.km > 0.005 || i === all.length - 1)
    } : null;
  });

  const stepsHtml = (steps = []) => steps.map((s) => `<li><span>${s.text.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`)}</span>${s.km ? `<small>${s.km < 1 ? `${Math.round(s.km * 1000)} m` : `${s.km.toFixed(1)} km`}</small>` : ''}</li>`).join('');

  const ENGLISH = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']];

  function englishLabels(gl) {
    gl.getStyle().layers.forEach((layer) => {
      if (layer.type !== 'symbol') return;
      const field = gl.getLayoutProperty(layer.id, 'text-field');
      if (field && JSON.stringify(field).includes('name')) gl.setLayoutProperty(layer.id, 'text-field', ENGLISH);
    });
  }

  const LOOK = {
    light: { land: '#F3F1ED', urban: '#ECEAE5', park: '#C5E8C5', water: '#AADAFF', building: '#E6E3DF', road: '#FFFFFF', casing: '#DCD9D4', highway: '#FDE293', highwayCase: '#F0C35A', rail: '#CFCCC7', text: '#5F6368', halo: '#FFFFFF', waterText: '#4A7CC2', border: '#A9A6A1' },
    dark: { land: '#242F3E', urban: '#283444', park: '#263C3F', water: '#17263C', building: '#2B3646', road: '#38414E', casing: '#212A37', highway: '#746855', highwayCase: '#1F2835', rail: '#3A4452', text: '#9CA5B3', halo: '#17263C', waterText: '#515C6D', border: '#4B5666' }
  };

  function googleLook(gl, dark) {
    const c = dark ? LOOK.dark : LOOK.light;
    const set = (id, prop, value) => {
      try {
        gl.setPaintProperty(id, prop, value);
      } catch {}
    };
    gl.getStyle().layers.forEach((layer) => {
      const id = layer.id;
      const name = `${id} ${layer['source-layer'] || ''}`.toLowerCase();
      const big = /motorway|trunk/.test(name);
      const water = /water|ocean|sea|lake|river|marine|bay/.test(name);
      if (layer.type === 'background') set(id, 'background-color', c.land);
      else if (layer.type === 'fill') {
        const park = /park|grass|wood|forest|garden|golf|pitch|cemetery|meadow|scrub|wetland/.test(name);
        const building = /building/.test(name);
        if (gl.getPaintProperty(id, 'fill-pattern')) set(id, 'fill-pattern', undefined);
        set(id, 'fill-color', water ? c.water : park ? c.park : building ? c.building : c.urban);
        set(id, 'fill-outline-color', building ? c.casing : water ? c.water : park ? c.park : c.urban);
        set(id, 'fill-opacity', 1);
      } else if (layer.type === 'fill-extrusion') set(id, 'fill-extrusion-color', c.building);
      else if (layer.type === 'line') {
        if (/waterway/.test(name) || (water && !/transportation|road/.test(name))) set(id, 'line-color', c.water);
        else if (/boundary|admin/.test(name)) set(id, 'line-color', c.border);
        else if (/rail|transit/.test(name)) set(id, 'line-color', c.rail);
        else if (/transportation|road|street|highway|bridge|tunnel|path|aeroway/.test(name)) {
          const casing = /casing|case|outline/.test(name);
          const path = /path|footway|track|pedestrian|cycle|steps/.test(name);
          set(id, 'line-color', casing ? (big ? c.highwayCase : c.casing) : path ? c.casing : big ? c.highway : c.road);
        }
      } else if (layer.type === 'symbol') {
        set(id, 'text-color', water ? c.waterText : c.text);
        set(id, 'text-halo-color', c.halo);
        set(id, 'text-halo-width', 1.5);
      } else if (layer.type === 'hillshade') set(id, 'hillshade-exaggeration', 0);
    });
  }

  const mapKey = typeof GEOAPIFY_MAP_KEY !== 'undefined' ? GEOAPIFY_MAP_KEY : '';
  const isDark = () => document.documentElement.dataset.theme === 'dark';
  const mapStyle = () => mapKey
    ? `https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=${mapKey}`
    : 'https://tiles.openfreemap.org/styles/bright';
  const mapCredit = mapKey
    ? 'Powered by <a href="https://www.geoapify.com" target="_blank">Geoapify</a> &copy; OpenStreetMap'
    : '&copy; <a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> &copy; OpenStreetMap';

  const mapDark = () => {
    const saved = localStorage.getItem('ts-map-theme');
    return saved ? saved === 'dark' : isDark();
  };

  function mapThemeButton(map, apply) {
    const Toggle = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const button = L.DomUtil.create('button', 'map-expand map-theme');
        button.type = 'button';
        L.DomEvent.disableClickPropagation(button);
        const label = () => {
          const dark = mapDark();
          button.textContent = dark ? '☀' : '☾';
          button.title = dark ? 'Light map' : 'Dark map';
          button.setAttribute('aria-label', button.title);
        };
        button.addEventListener('click', () => {
          localStorage.setItem('ts-map-theme', mapDark() ? 'light' : 'dark');
          window.dispatchEvent(new Event('ts-map-theme'));
        });
        const update = () => {
          apply();
          label();
        };
        window.addEventListener('ts-map-theme', update);
        new MutationObserver(() => {
          localStorage.removeItem('ts-map-theme');
          update();
        }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        update();
        return button;
      }
    });
    map.addControl(new Toggle());
  }

  function addBaseMap(map) {
    const box = map.getContainer();
    const paint = () => {
      box.classList.toggle('map-dark', mapDark());
      box.classList.toggle('map-light', !mapDark());
    };
    if (window.maplibregl && L.maplibreGL) {
      let layer = null;
      try {
        layer = L.maplibreGL({ style: mapStyle(), attribution: mapCredit });
        layer.addTo(map);
        const gl = layer.getMaplibreMap();
        const restyle = () => {
          englishLabels(gl);
          googleLook(gl, mapDark());
        };
        if (gl.isStyleLoaded()) restyle();
        else gl.once('load', restyle);
        mapThemeButton(map, () => {
          paint();
          if (gl.isStyleLoaded()) googleLook(gl, mapDark());
        });
        new ResizeObserver(() => {
          gl.resize();
          layer._update?.();
        }).observe(box);
        return layer;
      } catch (error) {
        console.error('English map unavailable, using standard map:', error);
        if (layer) map.removeLayer(layer);
      }
    }
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' }).addTo(map);
    let failed = 0;
    tiles.on('tileerror', () => {
      if (++failed === 6) box.classList.add('tiles-failed');
    });
    mapThemeButton(map, paint);
    return tiles;
  }

  async function fillCovers(client, trips) {
    let changed = false;
    for (const trip of trips.filter((t) => /wikimedia\.org.*\/1600px-/.test(t.cover_url || ''))) {
      const page = await wiki(trip.destination, trip.country || '');
      if (!page?.photo) continue;
      const { error } = await client.from('trips').update({ cover_url: page.photo }).eq('id', trip.id);
      if (error) continue;
      trip.cover_url = page.photo;
      changed = true;
    }
    return changed;
  }

  const PLACE_WORDS = /\b(city|capital|country|island|islands|archipelago|town|municipality|province|region|metropolis|sovereign state|emirate|prefecture|national park|resort|state in|state of)\b/i;
  const SKIP_TITLE = /^(Main_Page|Special:|Wikipedia:|Portal:|File:|Help:|Talk:|Category:|Template:)/;

  const trendingPlaces = () => memo('trending', async () => {
    let titles = [];
    for (let back = 1; back <= 2 && !titles.length; back++) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - back);
      const top = await getJSON(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/all-days`).catch(() => null);
      titles = (top?.items?.[0]?.articles || []).map((a) => a.article).filter((t) => !SKIP_TITLE.test(t)).slice(0, 300);
    }
    const places = [];
    for (let i = 0; i < titles.length && places.length < 12; i += 50) {
      const batch = titles.slice(i, i + 50);
      const data = await getJSON(`https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1&prop=coordinates|description|pageimages&piprop=thumbnail&pithumbsize=800&titles=${encodeURIComponent(batch.join('|'))}`).catch(() => null);
      Object.values(data?.query?.pages || {})
        .filter((p) => p.coordinates && PLACE_WORDS.test(p.description || ''))
        .map((p) => ({ p, rank: batch.indexOf(p.title.replace(/ /g, '_')) }))
        .sort((a, b) => (a.rank < 0 ? 99 : a.rank) - (b.rank < 0 ? 99 : b.rank))
        .forEach(({ p }) => places.push({ name: p.title, country: '', tagline: p.description.charAt(0).toUpperCase() + p.description.slice(1), image_url: p.thumbnail?.source || null }));
    }
    return places;
  });

  return { trendingPlaces, geocode, wiki, searchPlaces, country, rate, weather, holidays, nearby, findPlace, placesByCategory, morePlaces, mergePlaces, stations, route, stepsHtml, fillCovers, addBaseMap };
})();