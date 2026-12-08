(() => {
  const { $, esc } = TS;

  let user = null;
  let trips = [];
  let trip = null;
  let data = { stays: [], items: [] };
  let view = 'days';
  let editingItem = null;
  let editingStay = null;
  let selectedTag = null;
  let stayPoint = null;
  let saving = false;
  let routeMap = null;
  let routeLayer = null;
  let routeDay = null;
  let routeStops = [];
  let routeLeg = 0;
  let focusDay = null;
  let sideMap = null;
  let sideLayer = null;
  let forecast = null;
  let forecastTrip = null;
  let saved = [];

  const ICONS = { Flight: '✈', Hotel: '🛏', Food: '🍜', Activity: '⛰', Sightseeing: '📸', Shopping: '🛍', Transport: '🚌', Other: '✦' };
  const minutes = (t) => {
    const [h, m] = t.split(':').map(Number);
    return h * 60 + m;
  };
  const humanMinutes = (d) => (d >= 60 ? `${Math.floor(d / 60)}h${d % 60 ? ` ${d % 60}m` : ''}` : `${d}m`);
  const dayLabel = (d) => TS.nice(d, { weekday: 'short', month: 'short', day: 'numeric' });
  const dayNumber = (d) => TS.tripDates(trip).indexOf(d) + 1;
  const mapLink = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

  function showError(id, message) {
    $(id).textContent = message;
    $(id).hidden = !message;
  }

  async function init() {
    user = await TS.requireUser();
    if (!user) return render();
    trips = (await TS.loadTrips()) || [];
    TS.client.from('saved_places').select('id, name, latitude, longitude').then(({ data: rows }) => {
      saved = rows || [];
      if (trip) renderSide();
    });
    $('#trip-select').innerHTML = trips.map((t) => `<option value="${esc(t.id)}">${esc(t.title)} · ${esc(t.destination)}</option>`).join('');
    const first = TS.pickTrip(trips);
    if (first) await selectTrip(first.id);
    else render();
  }

  async function selectTrip(id) {
    trip = trips.find((t) => t.id === id) || null;
    focusDay = null;
    $('#trip-select').value = id;
    TS.rememberTrip(id);
    $('#days').innerHTML = '<div class="empty-note">Loading your plans…</div>';
    const loaded = await TripData.load(id);
    if (trip?.id !== id) return;
    if (loaded.error) TS.toast(`Some of your plans didn't load. ${loaded.error.message}`);
    data = loaded;
    render();
  }

  async function reload() {
    const loaded = await TripData.load(trip.id);
    if (loaded.error) return TS.toast(`Couldn't refresh your plans. ${loaded.error.message}`);
    data = loaded;
    render();
  }

  function render() {
    ['#add-item-btn', '#add-stay-btn'].forEach((b) => ($(b).disabled = !trip));
    $('#trip-select').hidden = !trips.length;
    $('#plan-panels').hidden = !trip;
    $('#itin-side').hidden = !trip;
    $('#view-bar').hidden = !trip;

    if (!trip) {
      $('#trip-summary').textContent = '';
      $('#banner-tag').textContent = '';
      $('#banner-title').textContent = 'Day by day';
      $('#banner-progress').innerHTML = '';
      $('#timeline-view').hidden = true;
      $('#days').hidden = false;
      $('#days').innerHTML = `<div class="empty-note"><strong>No trips yet</strong>Plan a trip first, then build its day-by-day plan here.<br><a class="text-link" href="../trips/trips.html">Go to Trips →</a></div>`;
      return;
    }

    const dates = TS.tripDates(trip);
    const place = [trip.destination, trip.country].filter(Boolean).join(', ');
    $('#trip-summary').textContent = `${place} · ${TS.nice(trip.start_date, { month: 'short', day: 'numeric' })} – ${TS.shortDate(trip.end_date)} · ${TS.plural(dates.length, 'day')} · ${data.items.length} ${data.items.length === 1 ? 'activity' : 'activities'}`;

    const st = TS.status(trip);
    const today = TS.today();
    const n = dayNumber(today);
    $('#banner-title').textContent = trip.title;
    $('#banner-tag').innerHTML = st === 'ongoing' ? `<span>Ongoing</span>Day ${n} of ${dates.length}`
      : st === 'planning' ? `<span>Planning</span>Starts in ${TS.plural(TS.dayDiff(today, trip.start_date), 'day')}` : '<span>Completed</span>Trip finished';
    $('#banner-progress').innerHTML = dates.map((d) => `<i class="${d <= today ? 'done' : ''}"></i>`).join('');
    if (!dates.includes(focusDay)) focusDay = dates.includes(today) ? today : dates[0];

    renderStays();
    $('#day-strip').innerHTML = dates.map((d, i) => `<a href="#day-${d}" data-focus="${d}" class="${[d === today && 'is-today', d === focusDay && 'is-focus'].filter(Boolean).join(' ')}">Day ${i + 1}<small>${TS.nice(d, { month: 'short', day: 'numeric' })}</small></a>`).join('');
    $('#days').hidden = view !== 'days';
    $('#timeline-view').hidden = view !== 'timeline';
    if (view === 'days') renderDays();
    else renderTimeline();
    renderSide();
  }

  const hasPoint = (st) => st && st.row.latitude != null && st.row.longitude != null;
  const point = (st) => ({ lat: Number(st.row.latitude), lng: Number(st.row.longitude) });

  function legText(a, b) {
    const km = legKm(point(a), point(b));
    const walk = km < 1.5;
    const mins = walk ? Math.max(1, Math.round(km * 12)) : Math.round((km / 30) * 60) + 3;
    return `${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`} · ~${humanMinutes(mins)} ${walk ? 'walk' : 'drive'}`;
  }

  function legsFor(date) {
    const stops = dayStops(date);
    const legs = {};
    stops.forEach((st, i) => {
      if (i && hasPoint(st) && hasPoint(stops[i - 1])) legs[st.key + i] = legText(stops[i - 1], st);
    });
    return { stops, legs };
  }

  const legRow = (text) => (text ? `<div class="leg" aria-label="${esc(text)}">${esc(text)}</div>` : '');

  const WEATHER = (code) => (code <= 1 ? 'Sunny' : code <= 3 ? 'Cloudy' : code < 50 ? 'Foggy' : code < 70 ? 'Rain' : code < 80 ? 'Snow' : 'Storms');

  function centerPoint() {
    const st = TripData.stayOn(data.stays, focusDay) || data.stays.find((s) => s.latitude != null);
    if (st && st.latitude != null) return { lat: Number(st.latitude), lng: Number(st.longitude) };
    if (trip.latitude != null) return { lat: Number(trip.latitude), lng: Number(trip.longitude) };
    return null;
  }

  async function renderSide() {
    if (!trip || !focusDay) return;
    const tripId = trip.id;
    const date = focusDay;
    const stops = dayStops(date);
    const pts = stops.filter(hasPoint);
    let c = centerPoint();
    if (!c) {
      const place = await TravelAPI.geocode(trip.destination, trip.country || '');
      if (trip?.id !== tripId || focusDay !== date) return;
      c = place ? { lat: place.lat, lng: place.lng } : null;
    }
    $('#side-day-title').textContent = `Day ${dayNumber(date)} · ${dayLabel(date)}`;
    $('#side-route').disabled = stops.length < 2;
    $('#side-map-note').textContent = !stops.length ? 'Add activities with a place to see them on the map.'
      : pts.length < stops.length ? `${stops.length - pts.length} of ${TS.plural(stops.length, 'stop')} not on the map yet. Open Directions to find them.` : `${TS.plural(stops.length, 'stop')} on this day.`;

    if (typeof L !== 'undefined') {
      if (!sideMap) {
        sideMap = L.map('side-map', { scrollWheelZoom: false, zoomControl: false }).setView([0, 0], 2);
        TravelAPI.addBaseMap(sideMap);
        TS.expandableMap(sideMap, $('#side-map'));
        sideLayer = L.layerGroup().addTo(sideMap);
      }
      sideLayer.clearLayers();
      pts.forEach((st) => {
        const n = stops.indexOf(st) + 1;
        L.marker([point(st).lat, point(st).lng], { title: st.name, icon: L.divIcon({ className: 'near-pin', html: `<span>${n}</span>`, iconSize: [26, 26] }) }).addTo(sideLayer);
      });
      if (pts.length > 1) L.polyline(pts.map((st) => [point(st).lat, point(st).lng]), { color: '#FF6B5B', weight: 5, lineCap: 'round', lineJoin: 'round' }).addTo(sideLayer);
      if (pts.length) sideMap.fitBounds(pts.map((st) => [point(st).lat, point(st).lng]), { padding: [30, 30], maxZoom: 15 });
      else if (c) sideMap.setView([c.lat, c.lng], 12);
      setTimeout(() => sideMap.invalidateSize(), 50);
    }

    const night = TripData.stayOn(data.stays, date) || TripData.checkingOut(data.stays, date);
    $('#side-stay').innerHTML = night
      ? `<strong>${esc(night.name)}</strong>${night.address ? `<small>${esc(night.address)}</small>` : ''}<div class="side-dates"><span><small>Check-in</small>${dayLabel(night.check_in)}</span><span><small>Check-out</small>${dayLabel(night.check_out)}</span></div>`
      : `<small>No stay for this night.</small><button class="text-link link-button" type="button" data-stay-on="${date}">＋ Add stay</button>`;

    const near = c ? saved.filter((p) => p.latitude != null).map((p) => ({ ...p, km: legKm(c, { lat: Number(p.latitude), lng: Number(p.longitude) }) })).filter((p) => p.km <= 30).sort((a, b) => a.km - b.km).slice(0, 4) : [];
    $('#side-saved').innerHTML = near.length
      ? near.map((p) => `<span>${esc(p.name)} · ${p.km < 1 ? '<1' : Math.round(p.km)} km</span>`).join('')
      : '<small>Nothing saved near here yet. <a class="text-link" href="../nearby/nearby.html">Find places →</a></small>';

    $('#side-weather').innerHTML = '<small>Checking the forecast…</small>';
    if (!c) return ($('#side-weather').innerHTML = '<small>Add a stay or a destination with a location to see the weather.</small>');
    if (forecastTrip !== trip.id) {
      forecastTrip = trip.id;
      forecast = await TravelAPI.weather(c.lat, c.lng);
    }
    if (focusDay !== date) return;
    const i = forecast?.daily?.time?.indexOf(date) ?? -1;
    $('#side-weather').innerHTML = i < 0
      ? '<small>The forecast shows up about 5 days before this day.</small>'
      : `<b>${Math.round(forecast.daily.temperature_2m_max[i])}°</b><span>${WEATHER(forecast.daily.weather_code[i])}<small>Low ${Math.round(forecast.daily.temperature_2m_min[i])}° · ${forecast.daily.precipitation_probability_max[i] ?? 0}% rain</small></span>`;
  }

  function renderStays() {
    $('#stay-count').textContent = data.stays.length;
    const gaps = TripData.uncovered(trip, data.stays);
    const nights = TripData.nightsOf(trip).length;
    $('#stay-alerts').innerHTML = data.stays.length && gaps.length
      ? `<p class="alert">⚠ No stay yet for ${gaps.length === nights ? 'any night' : `the night${gaps.length === 1 ? '' : 's'} of ${gaps.map((d) => TS.nice(d, { month: 'short', day: 'numeric' })).join(', ')}`}.</p>`
      : '';
    $('#stay-list').innerHTML = data.stays.length
      ? data.stays.map((s) => `
        <article class="stay-row">
          <span class="plan-icon">🛏</span>
          <div class="stay-text">
            <strong>${esc(s.name)} <small class="pill">${TripData.STAY_KINDS[s.kind] || 'Stay'}</small></strong>
            <small>Check-in ${dayLabel(s.check_in)} → check-out ${dayLabel(s.check_out)} · ${TS.plural(TripData.stayNights(s), 'night')}</small>
            ${s.address ? `<a class="plan-place" href="${mapLink(s.latitude != null ? `${s.latitude},${s.longitude}` : s.address)}" target="_blank" rel="noopener">📍 ${esc(s.address)}</a>` : ''}
            ${s.notes ? `<small class="plan-notes">${esc(s.notes)}</small>` : ''}
          </div>
          <button class="plan-btn" type="button" data-edit-stay="${esc(s.id)}" aria-label="Edit ${esc(s.name)}">✎</button>
          <button class="plan-btn danger" type="button" data-delete-stay="${esc(s.id)}" aria-label="Delete ${esc(s.name)}">✕</button>
        </article>`).join('')
      : `<p class="day-empty">Add your hotel, hostel or Airbnb. ${nights ? `This trip has ${TS.plural(nights, 'night')}.` : 'This is a day trip.'}</p>`;
  }

  function stayLines(date) {
    const out = TripData.checkingOut(data.stays, date);
    const inn = TripData.checkingIn(data.stays, date);
    const night = TripData.stayOn(data.stays, date);
    const needsNight = TripData.nightsOf(trip).includes(date);
    const lines = [];
    if (out && inn && out.id !== inn.id) {
      lines.push(`<div class="stay-change"><span>🧳 Check out of <b>${esc(out.name)}</b></span><span class="arrow">→</span><span><button class="link-button" type="button" data-transfer="${date}">🗺 Directions</button></span><span class="arrow">→</span><span>🛏 Check in to <b>${esc(inn.name)}</b></span></div>`);
    } else {
      if (out) lines.push(`<p class="stay-line">🧳 Check out of <b>${esc(out.name)}</b></p>`);
      if (inn) lines.push(`<p class="stay-line">🛏 Check in to <b>${esc(inn.name)}</b>${inn.address ? ` · ${esc(inn.address)}` : ''}</p>`);
      else if (night) lines.push(`<p class="stay-line">🛏 Staying at <b>${esc(night.name)}</b></p>`);
    }
    if (needsNight && !night) lines.push(`<p class="stay-line warn">⚠ No stay booked for tonight · <button class="link-button" type="button" data-stay-on="${date}">Add stay</button></p>`);
    return lines.join('');
  }

  const overlapWith = TS.overlapWith;

  const stayStop = (st) => ({ key: `stay:${st.id}`, table: 'accommodations', row: st, name: st.name, query: st.address ? `${st.name}, ${st.address}` : st.name });

  function dayStops(date) {
    const start = TripData.stayOn(data.stays, TS.addDays(date, -1)) || TripData.checkingIn(data.stays, date) || TripData.stayOn(data.stays, date);
    const end = TripData.stayOn(data.stays, date);
    const acts = data.items.filter((i) => i.item_date === date && (i.place || i.address));
    const stops = start ? [stayStop(start)] : [];
    acts.forEach((a) => stops.push({ key: `item:${a.id}`, table: 'itinerary_items', row: a, name: a.place || a.title, query: [a.place, a.address].filter(Boolean).join(', ') }));
    if (end && (!start || end.id !== start.id || acts.length)) stops.push(stayStop(end));
    return stops;
  }

  function dayStatus(date) {
    if (date !== TS.today()) return {};
    const nowMin = TS.now().getHours() * 60 + TS.now().getMinutes();
    const timed = data.items.filter((i) => i.item_date === date && i.item_time).sort((a, b) => minutes(a.item_time) - minutes(b.item_time));
    const next = timed.find((i) => minutes(i.item_time) > nowMin);
    const current = timed.filter((i) => minutes(i.item_time) <= nowMin).pop();
    const end = current && (current.end_time ? minutes(current.end_time) : next ? minutes(next.item_time) : minutes(current.item_time) + 60);
    return { now: current && nowMin < end ? current.id : null, next: next?.id };
  }

  function activityRow(i, list, compact) {
    const clash = overlapWith(i, list.slice(0, list.indexOf(i)));
    const status = dayStatus(i.item_date);
    const isNow = status.now === i.id;
    const isNext = status.next === i.id;
    const first = list[0] === i;
    const last = list[list.length - 1] === i;
    return `
      <div class="plan-row${isNow ? ' is-now' : isNext ? ' is-next' : ''}">
        <span class="plan-time">${i.item_time ? `<b>${TS.fmtTime(i.item_time)}</b>${i.end_time ? `<small>to ${TS.fmtTime(i.end_time)}</small>` : ''}` : '<b>Anytime</b>'}</span>
        <span class="plan-icon">${ICONS[i.tag] || '•'}</span>
        <div class="plan-text">
          <strong>${esc(i.title)}${isNow ? ' <em class="now-chip">Happening now</em>' : isNext ? ' <em class="now-chip next-chip">Next stop!</em>' : ''}</strong>
          <small>${[i.tag && esc(i.tag), i.item_time && i.end_time && humanMinutes(minutes(i.end_time) - minutes(i.item_time)), clash && `<span class="overlap">⚠ overlaps ${esc(clash.title)}</span>`].filter(Boolean).join(' · ')}</small>
          ${i.place || i.address ? `<a class="plan-place" href="${mapLink(i.latitude != null ? `${i.latitude},${i.longitude}` : [i.place, i.address, trip.destination].filter(Boolean).join(', '))}" target="_blank" rel="noopener">📍 ${esc([i.place, i.address].filter(Boolean).join(' · '))}</a>` : ''}
          ${i.notes ? `<small class="plan-notes">${esc(i.notes)}</small>` : ''}
        </div>
        ${compact ? '' : `
        <button class="plan-btn" type="button" data-up="${esc(i.id)}" aria-label="Move ${esc(i.title)} up"${first ? ' disabled' : ''}>↑</button>
        <button class="plan-btn" type="button" data-down="${esc(i.id)}" aria-label="Move ${esc(i.title)} down"${last ? ' disabled' : ''}>↓</button>
        ${dayStops(i.item_date).findIndex((st) => st.key === `item:${i.id}`) > 0 ? `<button class="plan-btn" type="button" data-directions="${esc(i.id)}" aria-label="Directions to ${esc(i.title)}" title="How do I get here?">🗺</button>` : ''}`}
        <button class="plan-btn" type="button" data-edit="${esc(i.id)}" aria-label="Edit ${esc(i.title)}">✎</button>
        <button class="plan-btn danger" type="button" data-delete="${esc(i.id)}" aria-label="Delete ${esc(i.title)}">✕</button>
      </div>`;
  }

  function renderDays() {
    const dates = TS.tripDates(trip);
    const outside = [...new Set(data.items.map((i) => i.item_date))].filter((d) => !dates.includes(d)).sort();
    const today = TS.today();
    $('#days').innerHTML = [...dates, ...outside].map((date) => {
      const n = dayNumber(date);
      const acts = data.items.filter((i) => i.item_date === date);
      const { stops, legs } = legsFor(date);
      const legBefore = (i) => {
        const k = stops.findIndex((st) => st.key === `item:${i.id}`);
        return k > 0 ? legRow(legs[stops[k].key + k]) : '';
      };
      const last = stops.length - 1;
      const endLeg = last > 0 && stops[last].table === 'accommodations' ? legRow(legs[stops[last].key + last] && `${legs[stops[last].key + last]} back to ${stops[last].name}`) : '';
      return `
      <article class="day-card${date === today ? ' is-today' : ''}${n ? '' : ' is-outside'}" id="day-${date}">
        <div class="day-head">
          <div><span class="day-no">${n ? `Day ${n}` : 'Outside trip dates'}${date === today ? ' · Today' : ''}</span><h3>${TS.nice(date, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>${n ? '' : '<small class="day-span">Your trip dates changed. Press ✎ to move these to a trip day.</small>'}</div>
          ${n ? `<div class="day-actions">${dayStops(date).length > 1 ? `<button class="text-link link-button" type="button" data-day-route="${date}">🗺 Directions</button>` : ''}<button class="text-link link-button add-to-day" type="button" data-date="${date}">＋ Activity</button></div>` : ''}
        </div>
        ${n ? stayLines(date) : ''}
        ${acts.length
          ? acts.map((i) => legBefore(i) + activityRow(i, acts, false)).join('') + endLeg
          : '<p class="day-empty">Nothing planned yet.</p>'}
      </article>`;
    }).join('');
  }

  function renderTimeline() {
    const rows = TS.tripDates(trip).map((date) => {
      const acts = data.items.filter((i) => i.item_date === date);
      const timed = acts.slice().sort((a, b) => (a.item_time || '99').localeCompare(b.item_time || '99'));
      const stay = stayLines(date);
      if (!timed.length && !stay) return '';
      return `<div class="timeline-day"><h3>Day ${dayNumber(date)} · ${dayLabel(date)}</h3>${stay}${timed.map((i) => activityRow(i, acts, true)).join('')}</div>`;
    }).join('');
    $('#timeline-view').innerHTML = rows || '<div class="empty-note">Nothing planned yet. Add stays and activities to see your whole trip in order.</div>';
  }

  function setTag(tag) {
    selectedTag = tag;
    document.querySelectorAll('#tag-picker button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tag === tag);
      b.setAttribute('aria-pressed', b.dataset.tag === tag);
    });
  }

  function dayOptions(current) {
    const dates = TS.tripDates(trip);
    return dates.map((d, i) => `<option value="${d}">Day ${i + 1} · ${dayLabel(d)}</option>`).join('')
      + (current && !dates.includes(current) ? `<option value="${current}">Outside trip · ${dayLabel(current)}</option>` : '');
  }

  function updateDuration() {
    const s = $('#item-time').value;
    const e = $('#item-end').value;
    $('#item-duration').textContent = s && e && e > s ? humanMinutes(minutes(e) - minutes(s)) : 'Add start and end times';
  }

  function openItem(item = null, date = null) {
    editingItem = item;
    $('#item-form').reset();
    showError('#item-form-error', '');
    $('#item-modal-title').textContent = item ? 'Edit activity' : 'Add activity';
    $('#item-submit-label').textContent = item ? 'Save changes' : 'Add activity';
    const dates = TS.tripDates(trip);
    const current = item ? item.item_date : date || (dates.includes(TS.today()) ? TS.today() : dates[0]);
    $('#item-date').innerHTML = dayOptions(current);
    $('#item-date').value = current;
    $('#item-title').value = item?.title || '';
    $('#item-time').value = item?.item_time?.slice(0, 5) || '';
    $('#item-end').value = item?.end_time?.slice(0, 5) || '';
    $('#item-place').value = item?.place || '';
    $('#item-address').value = item?.address || '';
    $('#item-notes').value = item?.notes || '';
    setTag(item ? item.tag : null);
    updateDuration();
    TS.openModal($('#item-modal'));
    $('#item-title').focus();
  }

  async function renumber(date, ordered) {
    const changes = ordered.map((row, index) => ({ row, index })).filter(({ row, index }) => row.position !== index);
    const results = await Promise.all(changes.map(({ row, index }) => TS.client.from('itinerary_items').update({ position: index }).eq('id', row.id)));
    const failed = results.find((r) => r.error);
    if (failed) TS.toast(`Couldn't save the new order. ${failed.error.message}`);
  }

  async function saveItem(event) {
    event.preventDefault();
    if (saving) return;
    const fields = {
      title: $('#item-title').value.trim(),
      item_date: $('#item-date').value,
      item_time: $('#item-time').value || null,
      end_time: $('#item-end').value || null,
      place: $('#item-place').value.trim() || null,
      address: $('#item-address').value.trim() || null,
      notes: $('#item-notes').value.trim() || null,
      tag: selectedTag
    };
    const inTrip = TS.tripDates(trip).includes(fields.item_date);
    const dupe = fields.place && data.items.find((i) => i.id !== editingItem?.id && i.item_date === fields.item_date && (i.place || '').toLowerCase() === fields.place.toLowerCase());
    const problem = !fields.title ? 'Please describe the plan.'
      : !inTrip && fields.item_date !== editingItem?.item_date ? 'Pick one of your trip days.'
      : fields.end_time && !fields.item_time ? 'Add a start time too, or clear the end time.'
      : fields.end_time && fields.end_time <= fields.item_time ? 'The end time has to be after the start time.'
      : dupe ? `${fields.place} is already on Day ${dayNumber(fields.item_date)} ("${dupe.title}").`
      : '';
    if (problem) return showError('#item-form-error', problem);
    const clash = overlapWith({ ...fields, id: editingItem?.id }, data.items.filter((i) => i.item_date === fields.item_date));
    if (clash) return showError('#item-form-error', `That time overlaps "${clash.title}" (${TS.timeRange(clash)}). Pick another time.`);

    const sameDay = data.items.filter((i) => i.item_date === fields.item_date && i.id !== editingItem?.id);
    const moved = !editingItem || editingItem.item_date !== fields.item_date;
    if (moved) {
      const at = fields.item_time ? sameDay.findIndex((i) => i.item_time && i.item_time.slice(0, 5) > fields.item_time) : -1;
      fields.position = at < 0 ? sameDay.length : at;
    }

    saving = true;
    $('#item-submit').disabled = true;
    const query = editingItem
      ? TS.client.from('itinerary_items').update(fields).eq('id', editingItem.id)
      : TS.client.from('itinerary_items').insert({ user_id: user.id, trip_id: trip.id, ...fields });
    const { data: row, error } = await query.select().single();
    saving = false;
    $('#item-submit').disabled = false;
    if (error) return showError('#item-form-error', error.message);

    if (moved) {
      const ordered = sameDay.slice();
      ordered.splice(fields.position, 0, row);
      await renumber(fields.item_date, ordered);
    }
    TS.toast(editingItem ? 'Activity updated.' : `Added to Day ${dayNumber(row.item_date) || ''}.`);
    TS.closeModal($('#item-modal'));
    await reload();
  }

  async function moveItem(id, step) {
    const item = data.items.find((i) => i.id === id);
    const ordered = data.items.filter((i) => i.item_date === item.item_date);
    const from = ordered.indexOf(item);
    const to = from + step;
    if (to < 0 || to >= ordered.length) return;
    ordered.splice(to, 0, ordered.splice(from, 1)[0]);
    const times = ordered.filter((i) => i.item_time).map((i) => i.item_time.slice(0, 5));
    if (times.some((t, k) => k && t < times[k - 1])) return TS.toast('That would put the times out of order. Change the start time instead.');
    await renumber(item.item_date, ordered);
    await reload();
  }

  async function deleteRow(table, row, name) {
    if (!confirm(`Delete "${name}"?`)) return;
    const { error } = await TS.client.from(table).delete().eq('id', row.id);
    if (error) return TS.toast(error.message);
    TS.toast('Deleted.');
    await reload();
  }

  function stayNightsText() {
    const a = $('#stay-in').value;
    const b = $('#stay-out').value;
    if (!a || !b) return 'Pick the dates to see the nights.';
    if (b <= a) return 'Check-out has to be after check-in.';
    const n = TS.dayDiff(a, b);
    return `${TS.plural(n, 'night')}: ${Array.from({ length: n }, (_, i) => TS.nice(TS.addDays(a, i), { month: 'short', day: 'numeric' })).join(', ')}`;
  }

  function openStay(stay = null, checkIn = null) {
    editingStay = stay;
    stayPoint = stay?.latitude != null ? { lat: stay.latitude, lng: stay.longitude } : null;
    $('#stay-form').reset();
    showError('#stay-form-error', '');
    $('#stay-modal-title').textContent = stay ? 'Edit stay' : 'Add stay';
    $('#stay-submit-label').textContent = stay ? 'Save changes' : 'Add stay';
    $('#stay-suggest').hidden = true;
    ['#stay-in', '#stay-out'].forEach((id) => {
      $(id).min = trip.start_date;
      $(id).max = TS.addDays(trip.end_date, 1);
    });
    const gap = TripData.uncovered(trip, data.stays)[0];
    const start = checkIn || gap || trip.start_date;
    const end = data.stays.filter((s) => s.check_in > start).map((s) => s.check_in)[0] || TS.addDays(trip.end_date, 1);
    $('#stay-name').value = stay?.name || '';
    $('#stay-address').value = stay?.address || '';
    $('#stay-in').value = stay?.check_in || start;
    $('#stay-out').value = stay?.check_out || (end > start ? end : TS.addDays(start, 1));
    $('#stay-locate-hint').textContent = stayPoint ? '✓ Found on the map.' : 'Start typing and pick your hotel from the list.';
    $('#stay-nights').textContent = stayNightsText();
    TS.openModal($('#stay-modal'));
    $('#stay-name').focus();
  }

  let stayResults = [];
  let stayTimer = null;

  const splitPlace = (full) => {
    const parts = full.split(',').map((p) => p.trim());
    return { name: parts[0], address: parts.slice(1, 4).join(', ') };
  };

  function pickStay(i) {
    const r = stayResults[i];
    if (!r) return;
    const { name, address } = splitPlace(r.name);
    $('#stay-name').value = name;
    $('#stay-address').value = address;
    stayPoint = { lat: r.lat, lng: r.lng };
    $('#stay-suggest').hidden = true;
    $('#stay-locate-hint').textContent = '✓ Found on the map.';
  }

  async function searchStay() {
    const q = $('#stay-name').value.trim();
    if (q.length < 3) return ($('#stay-suggest').hidden = true);
    $('#stay-locate-hint').textContent = 'Searching…';
    const results = await TravelAPI.findPlace(`${q}, ${trip.destination}${trip.country ? `, ${trip.country}` : ''}`);
    if ($('#stay-name').value.trim() !== q) return;
    stayResults = results || [];
    $('#stay-locate-hint').textContent = !results ? 'Search isn\'t working right now. You can still type the address yourself.'
      : results.length ? 'Pick your hotel from the list.' : `No match in ${trip.destination}. Check the spelling, or type the address yourself.`;
    $('#stay-suggest').innerHTML = stayResults.map((r, i) => {
      const { name, address } = splitPlace(r.name);
      return `<li role="option" data-pick="${i}"><span class="suggest-pin">🛏</span><span class="suggest-text"><strong>${esc(name)}</strong><small>${esc(address)}</small></span></li>`;
    }).join('');
    $('#stay-suggest').hidden = !stayResults.length;
  }

  async function saveStay(event) {
    event.preventDefault();
    if (saving) return;
    const fields = {
      name: $('#stay-name').value.trim(),
      address: $('#stay-address').value.trim() || null,
      check_in: $('#stay-in').value,
      check_out: $('#stay-out').value
    };
    const problem = TripData.stayProblem(trip, data.stays, { ...fields, id: editingStay?.id });
    if (problem) return showError('#stay-form-error', problem);

    saving = true;
    $('#stay-submit').disabled = true;
    if (!stayPoint) {
      const found = await TravelAPI.findPlace(`${fields.address || fields.name}, ${trip.destination}`);
      if (found?.[0]) {
        stayPoint = { lat: found[0].lat, lng: found[0].lng };
        fields.address = fields.address || splitPlace(found[0].name).address || null;
      }
    }
    Object.assign(fields, { latitude: stayPoint?.lat ?? null, longitude: stayPoint?.lng ?? null });
    const query = editingStay
      ? TS.client.from('accommodations').update(fields).eq('id', editingStay.id)
      : TS.client.from('accommodations').insert({ user_id: user.id, trip_id: trip.id, ...fields });
    const { data: row, error } = await query.select().single();
    saving = false;
    $('#stay-submit').disabled = false;
    if (error) return showError('#stay-form-error', error.message);
    TS.toast(editingStay ? 'Stay updated.' : `${row.name} added for ${TS.plural(TripData.stayNights(row), 'night')}.`);
    TS.closeModal($('#stay-modal'));
    await reload();
  }

  async function pointFor(stop) {
    if (stop.row.latitude != null && stop.row.longitude != null) return { lat: Number(stop.row.latitude), lng: Number(stop.row.longitude) };
    const found = await TravelAPI.findPlace(`${stop.query}, ${trip.destination}`) || [];
    const hit = found[0] || (await TravelAPI.findPlace(`${stop.name}, ${trip.destination}`) || [])[0];
    if (!hit) return null;
    Object.assign(stop.row, { latitude: hit.lat, longitude: hit.lng });
    TS.client.from(stop.table).update({ latitude: hit.lat, longitude: hit.lng }).eq('id', stop.row.id).then(() => null);
    return { lat: hit.lat, lng: hit.lng };
  }

  function legKm(a, b) {
    const rad = (x) => (x * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(h));
  }

  async function openRoute(date, focusKey) {
    const stops = dayStops(date);
    if (stops.length < 2) return TS.toast('Add a place or address to at least two stops to get directions.');
    routeDay = date;
    routeStops = stops;
    $('#route-modal-title').textContent = `Day ${dayNumber(date)} directions`;
    $('#route-sub').textContent = `${dayLabel(date)} · ${stops.length} stops`;
    $('#route-result').textContent = 'Finding your stops on the map…';
    $('#route-links').innerHTML = '';
    TS.openModal($('#route-modal'));
    if (!routeMap && typeof L !== 'undefined') {
      routeMap = L.map('route-map', { scrollWheelZoom: true }).setView([0, 0], 2);
      TravelAPI.addBaseMap(routeMap);
      TS.expandableMap(routeMap, $('#route-map'));
      routeLayer = L.layerGroup().addTo(routeMap);
    }
    setTimeout(() => routeMap?.invalidateSize(), 50);
    const points = [];
    for (const st of stops) points.push(await pointFor(st));
    if (routeDay !== date) return;
    stops.forEach((st, i) => (st.point = points[i]));
    const focus = stops.findIndex((st) => st.key === focusKey);
    routeLeg = focus > 0 ? focus - 1 : 0;
    drawLeg();
  }

  async function drawLeg(profile) {
    const date = routeDay;
    const from = routeStops[routeLeg];
    const to = routeStops[routeLeg + 1];
    const a = from.point;
    const b = to.point;
    profile = profile || (a && b && legKm(a, b) < 1.5 ? 'foot' : 'car');
    document.querySelectorAll('#route-profiles [data-profile]').forEach((btn) => btn.classList.toggle('active', btn.dataset.profile === profile));
    const end = (st) => encodeURIComponent(st.point ? `${st.point.lat},${st.point.lng}` : `${st.query}, ${trip.destination}`);
    const gmaps = (mode) => `https://www.google.com/maps/dir/?api=1&origin=${end(from)}&destination=${end(to)}&travelmode=${mode}`;
    $('#route-links').innerHTML = `<div class="route-legs">${routeStops.slice(1).map((st, i) => `<button type="button" data-leg="${i}" class="${i === routeLeg ? 'active' : ''}"><b>${i + 1} → ${i + 2}</b> ${esc(routeStops[i].name)} → ${esc(st.name)}</button>`).join('')}</div>`
      + `<a class="ghost-button" target="_blank" rel="noopener" href="${gmaps('transit')}">Public transport (Google Maps) ↗</a>`;
    $('#route-steps').innerHTML = '';

    if (!routeLayer) return;
    routeLayer.clearLayers();
    const pins = routeStops.filter((st) => st.point);
    pins.forEach((st) => {
      const n = routeStops.indexOf(st) + 1;
      L.marker([st.point.lat, st.point.lng], { title: st.name, icon: L.divIcon({ className: 'near-pin', html: `<span>${n}</span>`, iconSize: [26, 26] }) })
        .bindPopup(`<b>${n}. ${esc(st.name)}</b>`).addTo(routeLayer);
    });
    if (pins.length) routeMap.fitBounds(pins.map((st) => [st.point.lat, st.point.lng]), { padding: [40, 40], maxZoom: 15 });

    const missing = [from, to].filter((st) => !st.point).map((st) => `"${st.name}"`);
    if (missing.length) {
      $('#route-result').textContent = `Couldn't find ${missing.join(' and ')} on the map. Add an address to it.`;
      return;
    }
    $('#route-result').textContent = `Getting directions from ${from.name} to ${to.name}…`;
    const r = await TravelAPI.route(profile, a, b);
    if (routeDay !== date || routeStops[routeLeg] !== from) return;
    if (!r) {
      L.polyline([[a.lat, a.lng], [b.lat, b.lng]], { color: '#2F80ED', weight: 3, dashArray: '6 8' }).addTo(routeLayer);
      $('#route-result').textContent = `${legKm(a, b).toFixed(1)} km in a straight line. The routing service didn't answer, so try again in a minute for turn-by-turn directions.`;
      return;
    }
    L.polyline(r.line, { color: '#FF6B5B', weight: 5, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
    routeMap.fitBounds(r.line, { padding: [30, 30] });
    const how = { foot: 'walk', bike: 'bike ride', car: 'drive' }[profile];
    $('#route-result').innerHTML = `<b>${esc(from.name)} → ${esc(to.name)}</b>: about <b>${r.km.toFixed(1)} km</b>, ${humanMinutes(Math.max(1, Math.round(r.minutes)))} ${how}. OpenStreetMap estimate, no live traffic.`;
    $('#route-steps').innerHTML = TravelAPI.stepsHtml(r.steps);
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#trip-select').addEventListener('change', (event) => selectTrip(event.target.value));
    $('#add-item-btn').addEventListener('click', () => trip && openItem());
    $('#add-stay-btn').addEventListener('click', () => trip && openStay());
    $('#stay-add-link').addEventListener('click', () => trip && openStay());

    $('#day-strip').addEventListener('click', (event) => {
      const chip = event.target.closest('[data-focus]');
      if (!chip) return;
      focusDay = chip.dataset.focus;
      document.querySelectorAll('#day-strip [data-focus]').forEach((a) => a.classList.toggle('is-focus', a === chip));
      renderSide();
    });
    $('#side-route').addEventListener('click', () => focusDay && openRoute(focusDay));

    $('#view-tabs').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-view]');
      if (!tab) return;
      view = tab.dataset.view;
      document.querySelectorAll('#view-tabs .filter-tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-pressed', t === tab);
      });
      render();
    });

    document.querySelector('.main-content').addEventListener('click', (event) => {
      const get = (attr) => event.target.closest(`[${attr}]`)?.getAttribute(attr);
      const item = (id) => data.items.find((i) => i.id === id);
      const stay = (id) => data.stays.find((s) => s.id === id);
      if (get('data-date')) openItem(null, get('data-date'));
      else if (get('data-edit')) openItem(item(get('data-edit')));
      else if (get('data-delete')) deleteRow('itinerary_items', item(get('data-delete')), item(get('data-delete')).title);
      else if (get('data-up')) moveItem(get('data-up'), -1);
      else if (get('data-down')) moveItem(get('data-down'), 1);
      else if (get('data-directions')) openRoute(item(get('data-directions')).item_date, `item:${get('data-directions')}`);
      else if (get('data-edit-stay')) openStay(stay(get('data-edit-stay')));
      else if (get('data-delete-stay')) deleteRow('accommodations', stay(get('data-delete-stay')), stay(get('data-delete-stay')).name);
      else if (get('data-stay-on')) openStay(null, get('data-stay-on'));
      else if (get('data-day-route')) openRoute(get('data-day-route'));
      else if (get('data-transfer')) openRoute(get('data-transfer'), `stay:${TripData.checkingIn(data.stays, get('data-transfer')).id}`);
    });

    $('#tag-picker').addEventListener('click', (event) => {
      const button = event.target.closest('[data-tag]');
      if (button) setTag(selectedTag === button.dataset.tag ? null : button.dataset.tag);
    });
    $('#item-time').addEventListener('change', updateDuration);
    $('#item-end').addEventListener('change', updateDuration);
    $('#item-form').addEventListener('submit', saveItem);

    $('#stay-in').addEventListener('change', () => {
      if ($('#stay-out').value <= $('#stay-in').value) $('#stay-out').value = TS.addDays($('#stay-in').value, 1);
      $('#stay-nights').textContent = stayNightsText();
    });
    $('#stay-out').addEventListener('change', () => ($('#stay-nights').textContent = stayNightsText()));
    $('#stay-name').addEventListener('input', () => {
      stayPoint = null;
      clearTimeout(stayTimer);
      stayTimer = setTimeout(searchStay, 500);
    });
    $('#stay-address').addEventListener('input', () => (stayPoint = null));
    $('#stay-suggest').addEventListener('mousedown', (event) => {
      const li = event.target.closest('[data-pick]');
      if (!li) return;
      event.preventDefault();
      pickStay(Number(li.dataset.pick));
    });
    $('#stay-name').addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !$('#stay-suggest').hidden && stayResults.length) {
        event.preventDefault();
        pickStay(0);
      }
    });
    $('#stay-name').addEventListener('blur', () => setTimeout(() => ($('#stay-suggest').hidden = true), 150));
    $('#stay-form').addEventListener('submit', saveStay);

    $('#route-profiles').addEventListener('click', (event) => {
      const button = event.target.closest('[data-profile]');
      if (button && routeStops.length) drawLeg(button.dataset.profile);
    });
    $('#route-links').addEventListener('click', (event) => {
      const leg = event.target.closest('[data-leg]');
      if (!leg) return;
      routeLeg = Number(leg.dataset.leg);
      drawLeg();
    });

    [['item', 'item-modal'], ['stay', 'stay-modal'], ['route', 'route-modal']].forEach(([prefix, id]) => {
      const close = () => {
        if (id === 'route-modal') routeDay = null;
        TS.closeModal($(`#${id}`));
      };
      $(`#${prefix}-modal-close`).addEventListener('click', close);
      $(`#${prefix}-cancel`)?.addEventListener('click', close);
      TS.bindModal($(`#${id}`), close);
    });

    let lastStatus = '';
    setInterval(() => {
      if (!trip) return;
      const key = JSON.stringify(dayStatus(TS.today()));
      if (key === lastStatus) return;
      lastStatus = key;
      if (view === 'days') renderDays();
      else renderTimeline();
    }, 20000);
    init();
  });
})();