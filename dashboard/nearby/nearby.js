(() => {
  const { $, esc } = TS;

  let user = null;
  let trips = [];
  let trip = null;
  let center = null;
  let origin = null;
  let radius = 5000;
  let group = 'landmark';
  let places = [];
  let saved = [];
  let map = null;
  let layer = null;
  let loadToken = 0;
  let currentPage = 0;
  let prefetched = '';
  let typing = null;
  let routeLayer = null;
  let routeTo = null;

  const PAGE_SIZE = 9;
  const PREFETCH = ['restaurant', 'attraction', 'cafe', 'park', 'hotel', 'museum', 'beach', 'shopping'];
  const GROUP_LABEL = {
    landmark: 'Landmark', attraction: 'Attraction', museum: 'Museum', restaurant: 'Restaurant', cafe: 'Café', bar: 'Bar', hotel: 'Hotel',
    shopping: 'Shopping', market: 'Market', park: 'Park', beach: 'Beach', nature: 'Nature', religion: 'Church & temple',
    entertainment: 'Entertainment', wellness: 'Spa', sports: 'Activity', essentials: 'Essentials', transport: 'Transport', search: 'Search result'
  };
  const SAVE_CATEGORY = {
    landmark: 'attraction', attraction: 'attraction', museum: 'attraction', park: 'attraction', beach: 'attraction', nature: 'attraction',
    religion: 'attraction', entertainment: 'attraction', sports: 'attraction', restaurant: 'restaurant', cafe: 'restaurant', bar: 'restaurant', hotel: 'hotel'
  };

  function distanceKm(a, b) {
    const rad = (x) => (x * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  function howFar(km) {
    if (km < 1) return `${Math.round(km * 1000)} m away · ~${Math.max(1, Math.round((km / 5) * 60))} min walk`;
    if (km <= 2.5) return `${km.toFixed(1)} km away · ~${Math.round((km / 5) * 60)} min walk`;
    return `${km.toFixed(1)} km away in a straight line`;
  }

  async function init() {
    user = await TS.requireUser();
    if (!user) return renderEmpty();
    trips = (await TS.loadTrips()) || [];
    if (!trips.length) return renderEmpty();
    const { data: spots } = await TS.client.from('saved_places').select('id, name, destination');
    saved = spots || [];
    $('#trip-select').innerHTML = trips.map((t) => `<option value="${esc(t.id)}">${esc(t.title)} · ${esc(t.destination)}</option>`).join('');
    selectTrip(TS.pickTrip(trips).id);
  }

  function renderEmpty() {
    $('#stay-panel').hidden = true;
    $('#near-map').hidden = true;
    $('#trip-select').hidden = true;
    $('#near-grid').innerHTML = '<div class="empty-note"><strong>No trips yet</strong>Plan a trip first, then come here to find places to visit.<br><a class="text-link" href="../trips/trips.html">Go to Trips →</a></div>';
  }

  async function selectTrip(id) {
    trip = trips.find((t) => t.id === id);
    $('#trip-select').value = id;
    TS.rememberTrip(id);
    $('#near-summary').textContent = `Places worth visiting around ${[trip.destination, trip.country].filter(Boolean).join(', ')}.`;
    $('#stay-input').value = '';
    $('#stay-results').hidden = true;
    $('#near-count').textContent = 'Finding places…';

    const [place, stays] = await Promise.all([
      trip.latitude != null ? { lat: Number(trip.latitude), lng: Number(trip.longitude) } : TravelAPI.geocode(trip.destination, trip.country || ''),
      TS.client.from('accommodations').select('name, latitude, longitude, check_in, check_out').eq('trip_id', id).not('latitude', 'is', null)
    ]);
    if (trip.id !== id) return;
    trip.stays = stays.data || [];
    center = place ? { type: 'center', lat: place.lat, lng: place.lng, label: `${trip.destination} city center` } : null;
    origin = stayOrigin() || center;
    renderStay();
    if (!origin) {
      $('#origin-label').textContent = `Couldn't find ${trip.destination} on the map`;
      $('#near-count').textContent = 'Places nearby';
      $('#near-grid').innerHTML = '<div class="empty-note"><strong>Location not found</strong>Type where you\'re staying above to search around it.</div>';
      return;
    }
    loadPlaces();
  }

  function stayOrigin() {
    const today = TS.today();
    const booked = trip.stays?.find((s) => s.check_in <= today && today < s.check_out) || trip.stays?.[0];
    if (booked) return { type: 'stay', lat: Number(booked.latitude), lng: Number(booked.longitude), label: booked.name };
    return trip.stay_lat != null ? { type: 'stay', lat: Number(trip.stay_lat), lng: Number(trip.stay_lng), label: trip.stay_name } : null;
  }

  function renderStay() {
    const stay = stayOrigin();
    $('#origin-label').textContent = origin ? origin.label : '—';
    $('#origin-stay').disabled = !stay;
    $('#stay-clear').hidden = trip.stay_lat == null;
    document.querySelectorAll('#origin-chips button').forEach((b) => {
      b.classList.toggle('active', b.dataset.origin === origin?.type);
      b.setAttribute('aria-pressed', b.dataset.origin === origin?.type);
    });
  }

  const savedSpot = (p) => saved.find((s) => s.name === p.name && s.destination === trip.destination);

  function loadPlaces() {
    const token = ++loadToken;
    closeRoute();
    const at = origin;
    const g = group;
    const r = radius;
    const lists = [];
    let pending = 2;
    let baseFailed = false;
    places = [];
    currentPage = 0;
    $('#near-count').textContent = 'Finding places…';
    $('#near-grid').innerHTML = '<div class="empty-note">Looking around…</div>';

    const add = (list, isBase) => {
      pending--;
      if (isBase && !list) baseFailed = true;
      lists.push(list || []);
      if (token !== loadToken) return;
      places = TravelAPI.mergePlaces(...lists).map((p) => ({ ...p, group: p.group || g, km: distanceKm(at, p) })).filter((p) => p.km <= r / 1000);
      if (!pending && !places.length && baseFailed) {
        $('#near-count').textContent = 'Places nearby';
        $('#near-grid').innerHTML = '<div class="empty-note"><strong>Couldn\'t load places</strong>The map service didn\'t answer. Check your connection, or try again in a minute.</div>';
        return drawMap([]);
      }
      if (places.length || !pending) renderPlaces(pending > 0);
    };

    (g === 'landmark' ? TravelAPI.nearby(at.lat, at.lng, r) : TravelAPI.placesByCategory(at.lat, at.lng, r, g)).catch(() => null).then((list) => add(list, true));
    TravelAPI.morePlaces(at.lat, at.lng, r, g).catch(() => []).then((list) => add(list, false));
  }

  async function prefetch(at, r) {
    const key = `${at.lat},${at.lng},${r}`;
    if (prefetched === key) return;
    prefetched = key;
    for (const g of PREFETCH) {
      if (prefetched !== key) return;
      await Promise.all([TravelAPI.placesByCategory(at.lat, at.lng, r, g).catch(() => null), TravelAPI.morePlaces(at.lat, at.lng, r, g).catch(() => [])]);
    }
  }

  function card(p, i) {
    const stars = p.stars ? `<span class="near-stars" title="${p.stars}-star hotel (OpenStreetMap)">${'★'.repeat(Math.min(5, Math.round(p.stars)))}</span>` : '';
    return `
      <article class="near-card">
        <div class="near-photo${p.photo ? '' : ' photo-fallback'}"${TS.bgStyle(p.photo)}><span class="near-no">${i + 1}</span><span class="near-kind">${GROUP_LABEL[p.group] || 'Place'}</span></div>
        <div class="near-body">
          <strong>${esc(p.name)} ${stars}</strong>
          ${p.description ? `<span class="near-desc">${esc(p.description)}</span>` : ''}
          ${p.address ? `<span class="near-meta">📍 ${esc(p.address)}</span>` : ''}
          ${p.hours ? `<span class="near-meta">🕘 ${esc(p.hours)}</span>` : ''}
          ${p.phone ? `<span class="near-meta">☎ ${esc(p.phone)}</span>` : ''}
          <span class="near-dist">${howFar(p.km)}</span>
        </div>
        <div class="near-actions">
          <button class="ghost-button" type="button" data-route="${esc(p.id)}">🧭 Directions</button>
          <button class="ghost-button" type="button" data-add="${esc(p.id)}">＋ Itinerary</button>
          <button class="near-save${savedSpot(p) ? ' is-saved' : ''}" type="button" data-save="${esc(p.id)}" aria-pressed="${!!savedSpot(p)}" aria-label="Save ${esc(p.name)}">${savedSpot(p) ? '♥' : '♡'}</button>
          <a class="near-wiki" href="${esc(TS.safeUrl(p.website || p.url))}" target="_blank" rel="noopener" aria-label="More about ${esc(p.name)}">${/wikipedia/.test(p.url || '') && !p.website ? 'W' : 'ⓘ'}</a>
        </div>
      </article>`;
  }

  function renderPlaces(loading = false) {
    const q = $('#near-query').value.trim().toLowerCase();
    const popular = $('#near-sort').value === 'popular';
    const score = (p) => (p.rate || 0) + (p.photo ? 2 : 0) + (/wikipedia|wikidata/.test(p.url || '') ? 3 : 0);
    const shown = places.filter((p) => !q || [p.name, p.description, p.address].join(' ').toLowerCase().includes(q))
      .sort((a, b) => (popular ? score(b) - score(a) : 0) || a.km - b.km);
    const pageCount = Math.ceil(shown.length / PAGE_SIZE);
    currentPage = Math.min(currentPage, Math.max(0, pageCount - 1));
    const start = currentPage * PAGE_SIZE;
    const visible = shown.slice(start, start + PAGE_SIZE);
    $('#near-count').textContent = group === 'search'
      ? `${TS.plural(shown.length, 'search result')}`
      : `${TS.plural(shown.length, 'place')} within ${radius / 1000} km${q ? ` matching "${$('#near-query').value.trim()}"` : ''}${loading ? ' · finding more…' : ''}`;
    $('#near-grid').innerHTML = shown.length
      ? visible.map((p, i) => card(p, start + i)).join('') + (pageCount > 1
        ? `<nav class="near-pagination" aria-label="Place result pages">
            <button class="ghost-button" type="button" data-page="-1" ${currentPage === 0 ? 'disabled' : ''}>Previous</button>
            <span aria-live="polite">Page ${currentPage + 1} of ${pageCount}</span>
            <button class="ghost-button" type="button" data-page="1" ${currentPage === pageCount - 1 ? 'disabled' : ''}>Next</button>
          </nav>`
        : '')
      : `<div class="empty-note"><strong>${places.length ? 'Nothing matches that filter' : `No ${GROUP_LABEL[group].toLowerCase()} places found within ${radius / 1000} km`}</strong>${places.length ? 'Press Enter to search the whole city instead.' : 'Try a bigger distance or another category.'}</div>`;
    drawMap(visible, start);
  }

  async function searchCity(event) {
    event.preventDefault();
    const q = $('#near-query').value.trim();
    if (!q || !trip) return;
    const token = ++loadToken;
    $('#near-count').textContent = 'Searching…';
    const results = await TravelAPI.findPlace(`${q}, ${trip.destination}${trip.country ? `, ${trip.country}` : ''}`);
    if (token !== loadToken) return;
    if (!results) return ($('#near-count').textContent = 'Search is unavailable right now. Try again in a minute.');
    group = 'search';
    setGroupChips();
    places = results.map((r, i) => ({ id: `search-${i}`, name: r.name.split(',')[0], address: r.name.split(',').slice(1, 4).join(',').trim(), lat: r.lat, lng: r.lng, group: 'search', description: '', url: `https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}`, km: distanceKm(origin || r, r) }));
    $('#near-query').value = '';
    currentPage = 0;
    renderPlaces();
  }

  function drawMap(list = places, offset = 0) {
    if (typeof L === 'undefined' || !origin) return ($('#near-map').hidden = true);
    $('#near-map').hidden = false;
    if (!map) {
      map = L.map('near-map', { scrollWheelZoom: false }).setView([origin.lat, origin.lng], 13);
      TravelAPI.addBaseMap(map);
      TS.expandableMap(map, $('#near-map'));
      layer = L.layerGroup().addTo(map);
      routeLayer = L.layerGroup().addTo(map);
    }
    layer.clearLayers();
    L.circleMarker([origin.lat, origin.lng], { radius: 9, color: '#fff', weight: 3, fillColor: '#FF6B5B', fillOpacity: 1 })
      .bindPopup(`<b>${esc(origin.label)}</b>`).addTo(layer);
    list.forEach((p, i) => {
      L.marker([p.lat, p.lng], { title: p.name, alt: p.name, icon: L.divIcon({ className: 'near-pin', html: `<span>${offset + i + 1}</span>`, iconSize: [26, 26] }) })
        .bindPopup(`<b>${esc(p.name)}</b><br>${howFar(p.km)}`).addTo(layer);
    });
    if (routeTo) return setTimeout(() => map.invalidateSize(), 0);
    const points = [[origin.lat, origin.lng], ...list.map((p) => [p.lat, p.lng])];
    if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
    else map.setView(points[0], 14);
    setTimeout(() => map.invalidateSize(), 0);
  }

  const minutes = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}` : `${m} min`);

  function closeRoute() {
    routeTo = null;
    routeLayer?.clearLayers();
    $('#near-route').hidden = true;
  }

  async function showRoute(p, profile) {
    const from = origin;
    profile = profile || (p.km < 1.5 ? 'foot' : 'car');
    routeTo = { p, profile };
    const mine = routeTo;
    $('#near-route').hidden = false;
    $('#near-route-title').textContent = `${from.label} → ${p.name}`;
    document.querySelectorAll('#near-route-profiles [data-profile]').forEach((b) => b.classList.toggle('active', b.dataset.profile === profile));
    $('#near-route-transit').href = `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${p.lat},${p.lng}&travelmode=transit`;
    $('#near-route-result').textContent = 'Getting directions…';
    $('#near-route-steps').innerHTML = '';
    $('#near-map').scrollIntoView({ behavior: 'smooth', block: 'start' });
    const r = await TravelAPI.route(profile, from, p);
    if (routeTo !== mine || !routeLayer) return;
    routeLayer.clearLayers();
    L.marker([p.lat, p.lng], { title: p.name, icon: L.divIcon({ className: 'near-pin', html: '<span>★</span>', iconSize: [26, 26] }) }).bindPopup(`<b>${esc(p.name)}</b>`).addTo(routeLayer);
    if (!r) {
      L.polyline([[from.lat, from.lng], [p.lat, p.lng]], { color: '#2F80ED', weight: 3, dashArray: '6 8' }).addTo(routeLayer);
      map.fitBounds([[from.lat, from.lng], [p.lat, p.lng]], { padding: [40, 40] });
      $('#near-route-result').textContent = `${p.km.toFixed(1)} km in a straight line. The routing service didn't answer, so try again in a minute.`;
      return;
    }
    L.polyline(r.line, { color: '#FF6B5B', weight: 5, opacity: 0.9, dashArray: '2 12', lineCap: 'round' }).addTo(routeLayer);
    map.fitBounds(r.line, { padding: [30, 30] });
    const how = { foot: 'walk', bike: 'bike ride', car: 'drive' }[profile];
    $('#near-route-result').innerHTML = `About <b>${r.km.toFixed(1)} km</b>, <b>${minutes(r.minutes)}</b> ${how}. OpenStreetMap estimate, no live traffic.`;
    $('#near-route-steps').innerHTML = TravelAPI.stepsHtml(r.steps);
  }

  function setGroupChips() {
    document.querySelectorAll('#category-chips button').forEach((b) => {
      b.classList.toggle('active', b.dataset.group === group);
      b.setAttribute('aria-pressed', b.dataset.group === group);
    });
  }

  async function toggleSave(place, button) {
    const existing = savedSpot(place);
    button.disabled = true;
    if (existing) {
      const { error } = await TS.client.from('saved_places').delete().eq('id', existing.id);
      button.disabled = false;
      if (error) return TS.toast(error.message);
      saved = saved.filter((s) => s !== existing);
      TS.toast(`Removed "${place.name}" from Saved.`);
    } else {
      const { data, error } = await TS.client.from('saved_places').insert({
        user_id: user.id, name: place.name, destination: trip.destination, country: trip.country || null, category: SAVE_CATEGORY[place.group] || 'place',
        image_url: place.photo || null, latitude: place.lat, longitude: place.lng, address: place.address || null, source_url: TS.safeUrl(place.website || place.url) || null
      }).select('id, name, destination').single();
      button.disabled = false;
      if (error) return TS.toast(error.code === '23505' ? 'You already saved this place.' : error.message);
      saved.push(data);
      TS.toast(`Saved "${place.name}".`);
    }
    button.classList.toggle('is-saved', !existing);
    button.setAttribute('aria-pressed', !existing);
    button.textContent = existing ? '♡' : '♥';
  }

  async function findStay(event) {
    event.preventDefault();
    const q = $('#stay-input').value.trim();
    if (!q) return $('#stay-input').focus();
    const query = q.toLowerCase().includes(trip.destination.toLowerCase()) ? q : `${q}, ${trip.destination}`;
    $('#stay-search').disabled = true;
    const results = await TravelAPI.findPlace(query);
    $('#stay-search').disabled = false;
    const box = $('#stay-results');
    box.hidden = false;
    box.innerHTML = results == null
      ? '<p>Address search is unavailable right now. Try again in a moment.</p>'
      : results.length
        ? results.map((r, i) => `<button type="button" data-pick="${i}">${esc(r.name)}</button>`).join('')
        : '<p>No matches. Try the hotel name plus the street or area.</p>';
    box.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => saveStay(results[Number(b.dataset.pick)])));
  }

  async function saveStay(place) {
    const fields = { stay_name: place.name.split(',').slice(0, 2).join(',').trim(), stay_lat: place.lat, stay_lng: place.lng };
    const { error } = await TS.client.from('trips').update(fields).eq('id', trip.id);
    if (error) return TS.toast(error.message);
    Object.assign(trip, fields);
    $('#stay-results').hidden = true;
    $('#stay-input').value = '';
    origin = { type: 'stay', lat: place.lat, lng: place.lng, label: fields.stay_name };
    renderStay();
    TS.toast('Showing places near your stay. Add the full booking in Itinerary.');
    loadPlaces();
  }

  async function clearStay() {
    const fields = { stay_name: null, stay_lat: null, stay_lng: null };
    const { error } = await TS.client.from('trips').update(fields).eq('id', trip.id);
    if (error) return TS.toast(error.message);
    Object.assign(trip, fields);
    if (origin?.type === 'stay') origin = stayOrigin() || center;
    renderStay();
    if (origin) loadPlaces();
  }

  function useMyLocation() {
    if (!navigator.geolocation) return TS.toast('Your browser can\'t share its location.');
    TS.toast('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        origin = { type: 'me', lat: pos.coords.latitude, lng: pos.coords.longitude, label: 'Your current location' };
        renderStay();
        loadPlaces();
      },
      () => TS.toast('Location access was blocked. Allow it in your browser, or set your stay instead.'),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#trip-select').addEventListener('change', (event) => selectTrip(event.target.value));
    $('#stay-form').addEventListener('submit', findStay);
    $('#stay-clear').addEventListener('click', clearStay);
    $('#origin-chips').addEventListener('click', (event) => {
      const button = event.target.closest('[data-origin]');
      if (!button || button.disabled) return;
      if (button.dataset.origin === 'me') return useMyLocation();
      origin = button.dataset.origin === 'stay' ? stayOrigin() : center;
      if (!origin) return;
      renderStay();
      loadPlaces();
    });
    $('#radius-km').addEventListener('change', (event) => {
      const km = Math.min(50, Math.max(1, Math.round(Number(event.target.value) || 0)));
      if (!km || !origin) return;
      event.target.value = km;
      radius = km * 1000;
      document.querySelectorAll('#radius-chips button').forEach((b) => b.classList.remove('active'));
      if (group === 'search') group = 'landmark';
      setGroupChips();
      loadPlaces();
    });
    $('#radius-chips').addEventListener('click', (event) => {
      const button = event.target.closest('[data-radius]');
      if (!button || !origin) return;
      radius = Number(button.dataset.radius);
      document.querySelectorAll('#radius-chips button').forEach((b) => b.classList.toggle('active', b === button));
      $('#radius-km').value = '';
      if (group === 'search') group = 'landmark';
      setGroupChips();
      loadPlaces();
    });
    $('#category-chips').addEventListener('click', (event) => {
      const button = event.target.closest('[data-group]');
      if (!button || !origin) return;
      group = button.dataset.group;
      setGroupChips();
      loadPlaces();
    });
    $('#near-query').addEventListener('input', () => {
      clearTimeout(typing);
      typing = setTimeout(() => {
        currentPage = 0;
        if (places.length) renderPlaces();
      }, 200);
    });
    $('#near-sort').addEventListener('change', () => {
      currentPage = 0;
      if (places.length) renderPlaces();
    });
    $('#near-search').addEventListener('submit', searchCity);
    $('#near-route-close').addEventListener('click', () => {
      closeRoute();
      renderPlaces();
    });
    $('#near-route-profiles').addEventListener('click', (event) => {
      const button = event.target.closest('[data-profile]');
      if (button && routeTo) showRoute(routeTo.p, button.dataset.profile);
    });
    $('#near-grid').addEventListener('click', (event) => {
      const add = event.target.closest('[data-add]');
      const save = event.target.closest('[data-save]');
      const go = event.target.closest('[data-route]');
      if (go) return showRoute(places.find((p) => String(p.id) === go.dataset.route));
      const page = event.target.closest('[data-page]');
      if (page) {
        currentPage += Number(page.dataset.page);
        renderPlaces();
        $('#near-grid').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      const find = (id) => places.find((p) => String(p.id) === id);
      if (add) {
        const p = find(add.dataset.add);
        AddToTrip.open({
          place: { name: p.name, address: p.address, lat: p.lat, lng: p.lng, category: SAVE_CATEGORY[p.group] || p.group },
          trips, tripId: trip.id,
          onAdded: () => (add.textContent = '✓ Added')
        });
      }
      if (save) toggleSave(find(save.dataset.save), save);
    });

    init();
  });
})();