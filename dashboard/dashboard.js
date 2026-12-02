(() => {
  const { $, esc, safeUrl, bgStyle } = TS;

  const state = {
    user: null,
    trips: [],
    saved: [],
    destinations: [],
    seeds: [],
    explore: {},
    exploreTab: 'ai',
    upcoming: [],
    itinerary: [],
    checklist: [],
    featured: null,
    selectedId: new URLSearchParams(location.search).get('trip')
  };

  const monDay = (s) => TS.nice(s, { month: 'short' }).toUpperCase() + ' ' + TS.pad2(TS.parseDate(s).getDate());
  const weekday = (s) => TS.nice(s, { weekday: 'short' });
  const shortDay = (s) => TS.nice(s, { month: 'short', day: 'numeric' });
  const active = () => state.trips.filter((t) => TS.status(t) !== 'completed');

  async function loadData() {
    const c = TS.client;
    const [trips, saved, dests, items] = await Promise.all([
      TS.loadTrips(),
      c.from('saved_places').select('*').order('created_at', { ascending: false }),
      c.from('destinations').select('*'),
      c.from('itinerary_items').select('id, trip_id, title, item_date, item_time, place, tag')
    ]);
    const failed = [saved, dests, items].find((r) => r.error);
    if (failed) TS.toast(`Some of your data didn't load. ${failed.error.message}`);

    state.trips = trips || [];
    const live = new Set(state.trips.map((t) => t.id));
    const mine = (r) => (r.data || []).filter((row) => live.has(row.trip_id));
    state.saved = saved.data || [];
    state.seeds = (dests.data || []).sort(() => Math.random() - 0.5).slice(0, 6);
    if (!state.destinations.length) state.destinations = state.seeds;
    const today = TS.today();
    const nowTime = `${TS.pad2(new Date().getHours())}:${TS.pad2(new Date().getMinutes())}`;
    state.upcoming = mine(items)
      .filter((i) => i.item_date > today || (i.item_date === today && (!i.item_time || i.item_time.slice(0, 5) >= nowTime)))
      .sort((a, b) => a.item_date.localeCompare(b.item_date) || (a.item_time || '99').localeCompare(b.item_time || '99'))
      .slice(0, 6);

    renderStats();
    renderFeeds();
    renderTrips();
    renderDestinations();
    loadExplore(state.exploreTab);
    await loadFeaturedDetails();
    if (await TravelAPI.fillCovers(c, state.trips)) renderTrips();
  }

  async function loadFeaturedDetails() {
    const t = state.featured;
    state.itinerary = [];
    state.checklist = [];
    if (t) {
      const [items, checks] = await Promise.all([
        TS.client.from('itinerary_items').select('*').eq('trip_id', t.id)
          .order('item_date', { ascending: true }).order('item_time', { ascending: true, nullsFirst: false }),
        TS.client.from('checklist_items').select('*').eq('trip_id', t.id).order('created_at', { ascending: true })
      ]);
      if (items.error || checks.error) TS.toast('Could not load this trip’s plans and checklist.');
      state.itinerary = items.data || [];
      state.checklist = checks.data || [];
    }
    renderTimeline();
    renderChecklist();
    renderPlacePanel();
  }

  function renderStats() {
    const upcoming = active();
    const done = state.trips.filter((t) => TS.status(t) === 'completed');
    TS.setTripCount(state.trips);
    $('#stat-upcoming').textContent = state.trips.filter((t) => TS.status(t) === 'planning').length;
    $('#stat-ongoing').textContent = state.trips.filter((t) => TS.status(t) === 'ongoing').length;
    $('#stat-completed').textContent = done.length;
    $('#stat-total').textContent = state.trips.length;
    $('#trip-count').textContent = upcoming.length;
  }

  function renderFeeds() {
    const tripName = (id) => state.trips.find((t) => t.id === id)?.title || '';
    $('#upcoming-feed').innerHTML = state.upcoming.length
      ? state.upcoming.map((i) => `
        <a class="feed-row" href="itinerary/itinerary.html?trip=${esc(i.trip_id)}">
          <span class="feed-icon">${i.tag === 'Food' ? '🍜' : '⛰'}</span>
          <span class="feed-text"><strong>${esc(i.title)}</strong><small>${esc(TS.dateTime(i.item_time ? `${i.item_date}T${i.item_time.slice(0, 5)}` : i.item_date))} · ${esc(tripName(i.trip_id))}</small></span>
        </a>`).join('')
      : '<div class="empty-note">No upcoming activities. <a class="text-link" href="itinerary/itinerary.html">Plan your days →</a></div>';
    $('#saved-feed').innerHTML = state.saved.length
      ? state.saved.slice(0, 5).map((p) => `
        <a class="feed-row" href="saved/saved.html">
          <span class="feed-icon">${p.category === 'restaurant' ? '🍜' : p.category === 'hotel' ? '🛏' : p.category === 'idea' ? '💡' : p.category === 'destination' ? '✈' : '📍'}</span>
          <span class="feed-text"><strong>${esc(p.name)}</strong><small>${esc([p.destination, p.country].filter(Boolean).join(', ') || 'Saved')}</small></span>
        </a>`).join('')
      : '<div class="empty-note">Nothing saved yet. Tap ♡ on a place to keep it here.</div>';
  }

  function renderTrips() {
    const upcoming = active();
    state.featured = upcoming.find((t) => t.id === state.selectedId) || upcoming[0] || null;

    if (!state.featured) {
      $('#featured-trip').innerHTML = '<div class="empty-note"><strong>No upcoming trips yet</strong>Search a place above or pick a destination below to start planning.</div>';
      $('#trip-list').innerHTML = '<p class="list-empty">Your other trips will show up here.</p>';
      return;
    }

    const t = state.featured;
    const ongoing = TS.status(t) === 'ongoing';
    const n = TS.dayDiff(TS.today(), t.start_date);
    const countdown = ongoing ? 'Happening now' : n === 1 ? 'Starts tomorrow' : `${n} days to go`;
    const place = [t.destination, t.country].filter(Boolean).join(', ');

    const dates = TS.tripDates(t);
    const dayNo = dates.indexOf(TS.today()) + 1;
    $('#featured-trip').innerHTML = `
      <article class="featured-trip ft-banner" data-stamp="${ongoing ? `DAY ${dayNo} OF ${dates.length}` : ''}">
        <div class="ft-body">
          <p class="ft-tag"><span>${ongoing ? 'HAPPENING NOW' : 'NEXT ADVENTURE'}</span>${ongoing ? `Day ${dayNo} of ${dates.length}` : esc(countdown)}</p>
          <h3>${esc(t.title)}</h3>
          <p class="ft-meta">${esc(place)} · ${esc(shortDay(t.start_date))} – ${esc(shortDay(t.end_date))}, ${TS.parseDate(t.end_date).getFullYear()} · ${TS.plural(dates.length, 'day')} · ${TS.plural(t.travelers || 1, 'traveler')}</p>
          <div class="ft-progress" aria-hidden="true">${dates.map((d) => `<i class="${d <= TS.today() ? 'done' : ''}"></i>`).join('')}</div>
          <div class="ft-actions">
            <a class="ft-open" href="itinerary/itinerary.html?trip=${esc(t.id)}">Open itinerary</a>
            <a class="near-link${ongoing ? ' now' : ''}" href="nearby/nearby.html?trip=${esc(t.id)}">📍 Where to go in ${esc(t.destination)}</a>
          </div>
        </div>
        <div class="trip-photo${safeUrl(t.cover_url) ? '' : ' photo-fallback'}"${bgStyle(t.cover_url)}>
          <button class="photo-menu" aria-label="Trip options" aria-haspopup="true" type="button">···</button>
          ${/wikimedia\.org/.test(t.cover_url || '') ? '<span class="photo-credit">Photo: Wikimedia Commons</span>' : ''}
          <div class="trip-menu" id="trip-menu" hidden>
            <button type="button" data-action="edit">✎ Edit trip</button>
            <button type="button" data-action="delete" class="danger">✕ Delete trip</button>
          </div>
        </div>
      </article>`;

    $('#trip-list').innerHTML = upcoming
      .filter((m) => m.id !== t.id)
      .map((m) => {
        const st = TS.STATUS[TS.status(m)];
        const name = [m.destination, m.country].filter(Boolean).join(', ') || m.title;
        return `
        <article class="mini-trip">
          <div class="mini-image${safeUrl(m.cover_url) ? '' : ' photo-fallback'}"${bgStyle(m.cover_url)} role="img" aria-label="${esc(name)}"></div>
          <div class="mini-trip-info">
            <div class="mini-title-row"><h3>${esc(name)}</h3><span class="mini-status ${st.cls}">${st.label}</span></div>
            <p>${esc(m.tagline || m.title)}</p>
            <div class="mini-trip-meta"><span>${esc(monDay(m.start_date))} – ${esc(monDay(m.end_date))}, ${TS.parseDate(m.end_date).getFullYear()}</span><span>·</span><span>${TS.plural(TS.tripDays(m), 'day')}</span></div>
          </div>
          <button class="mini-arrow" type="button" aria-label="Show ${esc(name)} trip" data-trip-id="${esc(m.id)}">↗</button>
        </article>`;
      })
      .join('') || '<p class="list-empty">No other upcoming trips yet.</p>';
  }

  function renderDestinations() {
    const grid = $('#destination-grid');
    if (!state.destinations.length) {
      grid.innerHTML = '<div class="empty-note" style="grid-column:1/-1"><strong>No destinations yet</strong>Places to explore will show up here.</div>';
      $('#hero-chips').innerHTML = '';
      return;
    }
    grid.innerHTML = state.destinations
      .map((d) => {
        const saved = !!savedFor(d);
        return `
        <div class="dest-card" data-plan="${esc(d.id)}" role="button" tabindex="0" aria-label="Plan a trip to ${esc(d.name)}">
          <div class="dest-photo${safeUrl(d.image_url) ? '' : ' photo-fallback'}"${bgStyle(d.image_url)}>
            <span class="destination-save" role="button" tabindex="0" data-id="${esc(d.id)}" aria-pressed="${saved}" aria-label="${saved ? 'Remove' : 'Save'} ${esc(d.name)}">${saved ? '♥' : '♡'}</span>
          </div>
          <div class="dest-body">
            <strong>${esc(d.name)}</strong>
            <span>${esc([d.country, d.tagline].filter(Boolean).join(' · '))}</span>
            <em>Plan a trip →</em>
          </div>
        </div>`;
      })
      .join('');

    state.destinations.filter((d) => !safeUrl(d.image_url)).forEach(async (d) => {
      const page = await TravelAPI.wiki(d.name, d.country || '');
      const photo = grid.querySelector(`[data-plan="${d.id}"] .dest-photo`);
      if (!page?.photo || !photo) return;
      d.image_url = page.photo;
      photo.classList.remove('photo-fallback');
      photo.style.backgroundImage = `url('${safeUrl(page.photo)}')`;
    });

    $('#hero-chips').innerHTML = '<span>Popular:</span>' + state.destinations.slice(0, 5).map((d) => `<button class="hero-chip" type="button" data-plan="${esc(d.id)}">${esc(d.name)}</button>`).join('');
  }

  const EXPLORE_NOTE = {
    ai: 'Picked for you by AI, based on your trips and the time of year.',
    trending: 'The most-read places on Wikipedia last month.',
    popular: 'Where TripSync travelers are planning to go most.'
  };
  const EXPLORE_EMPTY = {
    ai: 'AI picks aren\'t available right now, so here are our favorites.',
    trending: 'Trending places couldn\'t load, so here are our favorites.',
    popular: 'Not enough TripSync trips yet to rank places, so here are our favorites.'
  };
  const EXPLORE = {
    ai: async () => {
      const key = `ts-explore-ai:${state.trips.map((t) => t.destination).join('|')}`;
      const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
      if (cached) return cached;
      const { data, error } = await TS.client.functions.invoke('suggest-destinations', {
        body: { trips: state.trips.slice(0, 10).map((t) => ({ destination: t.destination, country: t.country || '' })), month: new Date().toLocaleString('en', { month: 'long' }) }
      });
      if (error || !data?.destinations?.length) throw error || new Error('No picks');
      sessionStorage.setItem(key, JSON.stringify(data.destinations));
      return data.destinations;
    },
    trending: () => TravelAPI.trendingPlaces(),
    popular: async () => {
      const { data, error } = await TS.client.rpc('popular_destinations', { max_rows: 6 });
      if (error) throw error;
      return (data || []).map((d) => ({ name: d.destination, country: d.country || '', tagline: `${TS.plural(Number(d.travelers), 'traveler')} planning a trip here` }));
    }
  };

  async function loadExplore(tab) {
    state.exploreTab = tab;
    document.querySelectorAll('[data-explore]').forEach((b) => {
      b.classList.toggle('active', b.dataset.explore === tab);
      b.setAttribute('aria-selected', String(b.dataset.explore === tab));
    });
    $('#explore-note').textContent = state.explore[tab] ? '' : 'Finding places…';
    if (!state.explore[tab]) {
      try {
        state.explore[tab] = (await EXPLORE[tab]()).slice(0, 6).map((d, i) => ({ ...d, id: `${tab}-${i}` }));
      } catch (error) {
        console.error(`Explore (${tab}) failed:`, error);
        state.explore[tab] = [];
      }
    }
    if (state.exploreTab !== tab) return;
    const list = state.explore[tab];
    state.destinations = list.length ? list : state.seeds;
    $('#explore-note').textContent = list.length ? EXPLORE_NOTE[tab] : EXPLORE_EMPTY[tab];
    renderDestinations();
  }

  const savedFor = (d) => state.saved.find((s) => (s.destination_id ? s.destination_id === d.id : (s.name || '').toLowerCase() === d.name.toLowerCase()));

  const TOP_PLACES = [
    ['Bali', 'Indonesia'], ['London', 'United Kingdom'], ['Dubai', 'United Arab Emirates'], ['Hanoi', 'Vietnam'], ['Paris', 'France'],
    ['Rome', 'Italy'], ['Marrakech', 'Morocco'], ['Bangkok', 'Thailand'], ['Crete', 'Greece'], ['New York City', 'United States']
  ];
  let lastSurprise = -1;

  function surprisePlace() {
    let i;
    do i = Math.floor(Math.random() * TOP_PLACES.length); while (i === lastSurprise);
    lastSurprise = i;
    const [name, country] = TOP_PLACES[i];
    planFromDestination({ name, country }, `🎲 Surprise! ${name} is #${i + 1} on Tripadvisor's top destinations for 2026. Pick your dates, press ✨ for a trip name or 📷 for a photo.`);
  }

  function planFromDestination(id, hint) {
    const d = typeof id === 'object' ? id : state.destinations.find((x) => x.id === id);
    if (!d) return;
    TripForm.open(null, {
      destination: d.name,
      country: d.country || '',
      hint: hint || `✈️ Planning a trip to ${d.name}! Pick your dates, press ✨ for a trip name or 📷 for a photo.`
    });
  }

  function renderTimeline() {
    const t = state.featured;
    const box = $('#timeline');
    if (!t) {
      $('#timeline-month').textContent = 'No upcoming trip';
      $('#timeline-trip').textContent = 'Add a trip to see your timeline';
      box.innerHTML = '';
      return;
    }

    const link = `itinerary/itinerary.html?trip=${encodeURIComponent(t.id)}`;
    $('#timeline-link').href = link;
    $('#timeline-month').textContent = TS.nice(t.start_date, { month: 'long', year: 'numeric' });
    $('#timeline-trip').textContent = t.title;

    const from = TS.status(t) === 'ongoing' ? TS.today() : t.start_date;
    const items = state.itinerary.filter((it) => it.item_date >= from).slice(0, 4);
    if (!items.length) {
      box.innerHTML = `<div class="empty-note">${state.itinerary.length ? 'Nothing else planned for this trip.' : 'No plans for this trip yet.'}<br><a class="text-link" href="${link}">Plan your days →</a></div>`;
      return;
    }

    box.innerHTML = items
      .map((it, i) => `
      <div class="timeline-item${i === items.length - 1 ? ' last-item' : ''}">
        <span class="timeline-point${i === 0 ? ' active-point' : ''}"></span>
        <div><strong>${esc(it.title)}</strong><p>${esc(weekday(it.item_date))}, ${esc(shortDay(it.item_date))} · ${esc(TS.fmtTime(it.item_time) || 'Anytime')}${it.item_time && it.end_time ? ` – ${esc(TS.fmtTime(it.end_time))}` : ''}${it.place ? ` · 📍 ${esc(it.place)}` : ''}</p>${it.tag ? `<span class="timeline-chip">${esc(it.tag)}</span>` : ''}</div>
      </div>`)
      .join('');
  }

  function renderChecklist() {
    const box = $('#checklist');
    $('#check-add').hidden = !state.featured;
    if (!state.featured) box.innerHTML = '<div class="empty-note">Plan a trip to start your checklist.</div>';
    else if (!state.checklist.length) box.innerHTML = '<div class="empty-note">Nothing here yet. Add your first item below.</div>';
    else {
      box.innerHTML = state.checklist
        .map((i) => `<div class="check-row"><label class="check-item${i.is_done ? ' completed' : ''}"><input type="checkbox" data-id="${esc(i.id)}"${i.is_done ? ' checked' : ''} /><span class="fake-check">✓</span><span>${esc(i.title)}</span></label><button class="check-remove" type="button" data-remove="${esc(i.id)}" aria-label="Remove ${esc(i.title)}">✕</button></div>`)
        .join('');
    }
    updateChecklist();
  }

  function updateChecklist() {
    const items = [...document.querySelectorAll('#checklist input[type="checkbox"]')];
    const done = items.filter((item) => item.checked).length;
    $('#check-count').textContent = `${done} of ${items.length}`;
    $('#check-progress-fill').style.width = `${items.length ? (done / items.length) * 100 : 0}%`;
    items.forEach((input) => input.closest('.check-item').classList.toggle('completed', input.checked));
  }

  async function toggleSaved(destinationId) {
    if (!state.user) return TS.toast('Sign in to save places.');
    const dest = state.destinations.find((d) => d.id === destinationId);
    if (!dest) return;

    const existing = savedFor(dest);
    if (existing) {
      const { error } = await TS.client.from('saved_places').delete().eq('id', existing.id);
      if (error) return TS.toast(error.message || 'Could not remove that place.');
      state.saved = state.saved.filter((s) => s.id !== existing.id);
      TS.toast('Removed from saved places.');
    } else {
      const { data, error } = await TS.client
        .from('saved_places')
        .insert({ user_id: state.user.id, destination_id: state.seeds.some((s) => s.id === dest.id) ? dest.id : null, name: dest.name, destination: dest.name, country: dest.country, image_url: dest.image_url })
        .select()
        .single();
      if (error) return TS.toast(error.code === '23505' ? 'That place is already saved.' : error.message || 'Could not save that place.');
      state.saved.unshift(data);
      TS.toast('Added to saved places.');
    }
    renderDestinations();
    renderFeeds();
  }

  async function addChecklistItem(event) {
    event.preventDefault();
    const input = $('#check-input');
    const title = input.value.trim();
    if (!title || !state.featured) return input.focus();
    input.disabled = true;
    const { data, error } = await TS.client
      .from('checklist_items')
      .insert({ trip_id: state.featured.id, user_id: state.user.id, title })
      .select()
      .single();
    input.disabled = false;
    if (error) return TS.toast(error.message || 'Could not add that item.');
    state.checklist.push(data);
    input.value = '';
    renderChecklist();
    input.focus();
  }

  async function removeChecklistItem(id) {
    const item = state.checklist.find((i) => i.id === id);
    if (!item || !confirm(`Remove "${item.title}" from your checklist?`)) return;
    const { error } = await TS.client.from('checklist_items').delete().eq('id', id);
    if (error) return TS.toast(error.message || 'Could not remove that item.');
    state.checklist = state.checklist.filter((i) => i.id !== id);
    renderChecklist();
  }

  let map = null;
  let mapMarker = null;
  let panelToken = 0;
  const weatherCache = new Map();

  const WEATHER_CODES = [
    [[0], '☀️', 'Clear sky'],
    [[1], '🌤️', 'Mostly clear'],
    [[2], '⛅', 'Partly cloudy'],
    [[3], '☁️', 'Overcast'],
    [[45, 48], '🌫️', 'Foggy'],
    [[51, 53, 55, 56, 57], '🌦️', 'Drizzle'],
    [[61, 63, 65, 66, 67], '🌧️', 'Rain'],
    [[71, 73, 75, 77], '❄️', 'Snow'],
    [[80, 81, 82], '🌦️', 'Rain showers'],
    [[85, 86], '🌨️', 'Snow showers'],
    [[95, 96, 99], '⛈️', 'Thunderstorm']
  ];
  const weatherInfo = (code) => {
    const hit = WEATHER_CODES.find(([codes]) => codes.includes(code));
    return hit ? [hit[1], hit[2]] : ['🌡️', 'Weather'];
  };

  function panelEmpty(heading, message) {
    $('#dest-info').hidden = true;
    $('#map').hidden = true;
    $('#weather').hidden = true;
    $('#map-open').hidden = true;
    $('#map-title').textContent = 'Map & weather';
    $('#map-empty').innerHTML = `<strong>${esc(heading)}</strong>${esc(message)}`;
    $('#map-empty').hidden = false;
  }

  function showMap(lat, lng, label) {
    const box = $('#map');
    if (typeof L === 'undefined') return (box.hidden = true);
    box.hidden = false;
    if (!map) {
      map = L.map(box, { scrollWheelZoom: false }).setView([lat, lng], 10);
      TravelAPI.addBaseMap(map);
      TS.expandableMap(map, box);
      mapMarker = L.marker([lat, lng]).addTo(map);
    } else {
      map.setView([lat, lng], 10);
      mapMarker.setLatLng([lat, lng]);
    }
    mapMarker.bindPopup(esc(label));
    setTimeout(() => map.invalidateSize(), 0);
  }

  async function loadWeather(lat, lng, label, token) {
    const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
    let cached = weatherCache.get(key);
    if (!cached || Date.now() - cached.at > 10 * 60 * 1000) {
      const json = await TravelAPI.weather(lat, lng);
      if (!json?.current) throw new Error('No weather data');
      cached = { at: Date.now(), json };
      weatherCache.set(key, cached);
    }
    if (token !== panelToken) return;

    const w = cached.json;
    const [icon, desc] = weatherInfo(w.current.weather_code);
    $('#weather-icon').textContent = icon;
    $('#weather-temp').textContent = `${Math.round(w.current.temperature_2m)}°C`;
    $('#weather-desc').textContent = `${desc} · right now in ${label}`;
    $('#weather-wind').textContent = `💨 ${Math.round(w.current.wind_speed_10m)} km/h`;
    $('#weather-humidity').textContent = `💧 ${Math.round(w.current.relative_humidity_2m)}%`;
    $('#forecast').innerHTML = w.daily.time
      .map((date, i) => {
        const [dayIcon] = weatherInfo(w.daily.weather_code[i]);
        const rain = w.daily.precipitation_probability_max?.[i];
        return `<div class="forecast-day"><b>${i === 0 ? 'Today' : esc(weekday(date))}</b><span>${dayIcon}</span><em>${Math.round(w.daily.temperature_2m_max[i])}° <small>${Math.round(w.daily.temperature_2m_min[i])}°</small></em><small>${rain == null ? '–' : rain + '% rain'}</small></div>`;
      })
      .join('');
    $('#weather').hidden = false;
  }

  async function renderPlacePanel() {
    const token = ++panelToken;
    const t = state.featured;
    if (!t) return panelEmpty('No destination yet', 'Plan a trip to see its map and weather.');

    const label = [t.destination, t.country].filter(Boolean).join(', ');
    let lat = t.latitude != null ? Number(t.latitude) : null;
    let lng = t.longitude != null ? Number(t.longitude) : null;

    if (lat == null || lng == null) {
      $('#map-title').textContent = t.destination;
      $('#map-empty').innerHTML = '<strong>Finding it on the map…</strong>';
      $('#map-empty').hidden = false;
      const found = await TravelAPI.geocode(t.destination, t.country || '');
      if (token !== panelToken) return;
      if (found) {
        ({ lat, lng } = found);
        Object.assign(t, { latitude: lat, longitude: lng });
        TS.client.from('trips').update({ latitude: lat, longitude: lng }).eq('id', t.id).then(() => null);
      }
    }
    if (lat == null || lng == null) return panelEmpty('Couldn’t find this place', `We couldn’t locate “${label}” on the map.`);

    $('#map-title').textContent = t.destination;
    $('#map-empty').hidden = true;
    $('#map-open').href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    $('#map-open').hidden = false;
    showMap(lat, lng, label);

    loadWeather(lat, lng, t.destination, token).catch(() => {
      if (token === panelToken) $('#weather').hidden = true;
    });
    renderDestInfo(t, token);
  }

  const money = (amount, currency) => new Intl.NumberFormat('en', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);

  async function renderDestInfo(t, token) {
    const box = $('#dest-info');
    box.hidden = true;
    const place = await TravelAPI.geocode(t.destination, t.country || '');
    const code = place?.countryCode;
    const [page, info, holidays] = await Promise.all([
      TravelAPI.wiki(t.destination, t.country || ''),
      code ? TravelAPI.country(code) : null,
      code ? TravelAPI.holidays(code, t.start_date, t.end_date) : null
    ]);
    const currency = info?.currency?.split(',')[0];
    const rate = currency && currency !== 'PHP' ? await TravelAPI.rate('PHP', currency) : null;
    if (token !== panelToken) return;

    const amount = 1000;
    const rows = [];
    if (info) {
      const languages = (info.languages || []).map((l) => l.name).join(', ');
      rows.push(['🌏', `${info.emoji} ${info.name}`, [info.capital && `Capital: ${info.capital}`, languages].filter(Boolean).join(' · ')]);
    }
    if (currency === 'PHP') rows.push(['💱', 'Philippine peso', 'Same currency as home']);
    else if (rate) rows.push(['💱', `${TS.peso(amount)} ≈ ${money(amount * rate, currency)}`, `Local currency · 1 PHP = ${rate} ${currency}`]);
    if (holidays) {
      rows.push(holidays.length
        ? ['🎉', `${TS.plural(holidays.length, 'public holiday')} during your trip`, holidays.slice(0, 3).map((h) => `${h.name} (${shortDay(h.date)})`).join(', ')]
        : ['🗓️', 'No public holidays during your trip', 'Shops and offices should keep normal hours']);
    }

    box.innerHTML =
      rows.map(([icon, title, sub]) => `<div class="info-row"><span>${icon}</span><div><strong>${esc(title)}</strong><small>${esc(sub)}</small></div></div>`).join('') +
      (page?.extract ? `<p class="wiki-extract">${esc(page.extract)}</p>${page.url ? `<a class="text-link" href="${esc(page.url)}" target="_blank" rel="noopener">Read on Wikipedia <span>↗</span></a>` : ''}` : '');
    box.hidden = !box.innerHTML;
  }

  async function refreshTrips() {
    renderStats();
    renderTrips();
    await loadFeaturedDetails();
  }

  async function deleteTrip(trip) {
    if (!confirm(`Delete "${trip.title}"? You can restore it later from My trips.`)) return;
    const { error } = await TS.client.from('trips').update({ deleted_at: new Date().toISOString() }).eq('id', trip.id);
    if (error) return TS.toast(error.message || 'Could not delete that trip.');
    state.trips = state.trips.filter((t) => t.id !== trip.id);
    state.upcoming = state.upcoming.filter((i) => i.trip_id !== trip.id);
    renderFeeds();
    state.selectedId = null;
    TS.toast('Trip deleted. You can restore it from My trips.');
    await refreshTrips();
  }

  document.addEventListener('DOMContentLoaded', async () => {
    TripForm.init({
      user: () => state.user,
      trips: () => state.trips,
      onSaved: async (data, wasEditing) => {
        if (!wasEditing) return location.assign(`itinerary/itinerary.html?trip=${encodeURIComponent(data.id)}`);
        state.trips = state.trips.filter((t) => t.id !== data.id).concat(data).sort((a, b) => a.start_date.localeCompare(b.start_date));
        state.selectedId = data.id;
        await refreshTrips();
      }
    });

    $('#checklist').addEventListener('change', async (event) => {
      const input = event.target.closest('input[type="checkbox"]');
      if (!input) return;
      updateChecklist();
      const { error } = await TS.client.from('checklist_items').update({ is_done: input.checked }).eq('id', input.dataset.id);
      if (error) {
        input.checked = !input.checked;
        updateChecklist();
        return TS.toast('Could not update that item.');
      }
      const item = state.checklist.find((i) => i.id === input.dataset.id);
      if (item) item.is_done = input.checked;
    });
    $('#checklist').addEventListener('click', (event) => {
      const remove = event.target.closest('[data-remove]');
      if (remove) removeChecklistItem(remove.dataset.remove);
    });
    $('#check-add').addEventListener('submit', addChecklistItem);

    const onDestination = (event) => {
      const heart = event.target.closest('.destination-save');
      const card = event.target.closest('[data-plan]');
      if (heart) toggleSaved(heart.dataset.id);
      else if (card) planFromDestination(card.dataset.plan);
    };
    $('#destination-grid').addEventListener('click', onDestination);
    document.querySelector('.explore-tabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-explore]');
      if (tab && tab.dataset.explore !== state.exploreTab) loadExplore(tab.dataset.explore);
    });
    $('#destination-grid').addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (!event.target.closest('.destination-save, [data-plan]')) return;
      event.preventDefault();
      onDestination(event);
    });

    document.addEventListener('click', async (event) => {
      const menu = $('#trip-menu');
      const arrow = event.target.closest('[data-trip-id]');
      const action = event.target.closest('#trip-menu [data-action]');

      if (event.target.closest('.photo-menu')) {
        menu.hidden = !menu.hidden;
        return;
      }
      if (menu) menu.hidden = true;

      if (arrow) {
        state.selectedId = arrow.dataset.tripId;
        TS.rememberTrip(state.selectedId);
        await refreshTrips();
        $('#my-trips').scrollIntoView({ behavior: 'smooth' });
      }
      if (action && state.featured) {
        if (action.dataset.action === 'edit') TripForm.open(state.featured);
        else deleteTrip(state.featured);
      }
    });

    $('#hero-form').addEventListener('submit', (event) => {
      event.preventDefault();
      const place = $('#hero-search').value.trim();
      if (!place) return TripForm.open();
      TripForm.open(null, { destination: place });
      $('#hero-search').value = '';
    });
    $('#hero-surprise').addEventListener('click', surprisePlace);
    $('#hero-chips').addEventListener('click', (event) => {
      const chip = event.target.closest('[data-plan]');
      if (chip) planFromDestination(chip.dataset.plan);
    });

    renderStats();
    renderFeeds();
    renderTrips();
    renderDestinations();
    renderTimeline();
    renderChecklist();
    renderPlacePanel();

    state.user = await TS.requireUser();
    if (state.user) await loadData();
    const params = new URLSearchParams(location.search);
    if (state.user && params.get('plan')) {
      history.replaceState(null, '', location.pathname);
      planFromDestination({ name: params.get('plan'), country: params.get('country') || '' });
    }
  });
})();