const AddToTrip = (() => {
  const { $, esc } = TS;
  const TAGS = { restaurant: 'Food', shopping: 'Shopping', hotel: 'Other' };
  const VERBS = { restaurant: 'Eat at', hotel: 'Visit', shopping: 'Shop at' };
  let place = null;
  let trips = [];
  let items = [];
  let pickedDay = null;
  let onAdded = null;
  let saving = false;

  const html = `
  <div class="modal" id="att-modal" hidden role="dialog" aria-modal="true" aria-labelledby="att-title">
    <div class="modal-card">
      <div class="modal-head">
        <div><h2 id="att-title">Add to itinerary</h2><p class="trip-summary" id="att-place"></p></div>
        <button class="modal-close" id="att-close" type="button" aria-label="Close">✕</button>
      </div>
      <p class="form-error" id="att-error" role="alert" hidden></p>
      <form id="att-form" novalidate>
        <div class="form-grid">
          <div class="field full"><label for="att-trip">Which trip?</label><select id="att-trip"></select></div>
          <div class="field full"><label id="att-day-label">Which day do you want to go?</label><div class="day-picker" id="att-days" role="radiogroup" aria-labelledby="att-day-label"></div><small class="field-hint" id="att-hint"></small></div>
          <div class="field"><label for="att-start">Starts <small>(optional)</small></label><input type="time" id="att-start" /></div>
          <div class="field"><label for="att-end">Ends <small>(optional)</small></label><input type="time" id="att-end" /></div>
        </div>
        <div class="modal-actions">
          <button class="ghost-button" id="att-cancel" type="button">Cancel</button>
          <button class="primary-button" id="att-submit" type="submit"><span>＋</span> <b>Add to this day</b></button>
        </div>
      </form>
    </div>
  </div>`;

  const sameName = (i) => (i.place || '').toLowerCase() === place.name.toLowerCase();

  function error(message) {
    $('#att-error').textContent = message;
    $('#att-error').hidden = !message;
  }

  async function showDays(tripId) {
    const trip = trips.find((t) => t.id === tripId);
    pickedDay = null;
    error('');
    $('#att-days').innerHTML = '<p class="day-empty">Loading the days…</p>';
    const { data, error: loadError } = await TS.client.from('itinerary_items').select('id, item_date, item_time, end_time, place, title').eq('trip_id', tripId);
    if ($('#att-trip').value !== tripId) return;
    if (loadError) return error(`Couldn't load that trip's days. ${loadError.message}`);
    items = data || [];
    const today = TS.today();
    const dates = TS.tripDates(trip);
    const open = dates.filter((d) => d >= today);
    pickedDay = open.includes(today) ? today : open[0] || null;
    $('#att-days').innerHTML = dates.map((d, i) => {
      const count = items.filter((row) => row.item_date === d).length;
      const here = items.some((row) => row.item_date === d && sameName(row));
      return `<button type="button" role="radio" data-day="${d}" aria-checked="${d === pickedDay}" class="${d === pickedDay ? 'active' : ''}"${d < today ? ' disabled' : ''}>
        <b>Day ${i + 1}${d === today ? ' · Today' : ''}</b><small>${TS.nice(d, { weekday: 'short', month: 'short', day: 'numeric' })} · ${here ? 'already added' : count ? TS.plural(count, 'plan') : 'Free'}</small></button>`;
    }).join('');
    const already = items.filter(sameName).map((row) => `Day ${dates.indexOf(row.item_date) + 1}`).filter((d) => d !== 'Day 0');
    $('#att-hint').textContent = already.length ? `Already on ${already.join(', ')} of this trip.` : '';
    if (!pickedDay) error('This trip is already over, so there are no days left to add to.');
    $('#att-submit').disabled = !pickedDay;
  }

  function pick(day) {
    pickedDay = day;
    document.querySelectorAll('#att-days [data-day]').forEach((b) => {
      b.classList.toggle('active', b.dataset.day === day);
      b.setAttribute('aria-checked', b.dataset.day === day);
    });
    error('');
  }

  function close() {
    place = null;
    TS.closeModal($('#att-modal'));
  }

  async function save(event) {
    event.preventDefault();
    if (saving || !place) return;
    const trip = trips.find((t) => t.id === $('#att-trip').value);
    const start = $('#att-start').value || null;
    const end = $('#att-end').value || null;
    const problem = !pickedDay ? 'Pick a day first.'
      : items.some((i) => i.item_date === pickedDay && sameName(i)) ? `${place.name} is already on that day.`
      : end && !start ? 'Add a start time too, or clear the end time.'
      : end && end <= start ? 'The end time has to be after the start time.'
      : '';
    if (problem) return error(problem);
    const clash = TS.overlapWith({ item_time: start, end_time: end }, items.filter((i) => i.item_date === pickedDay));
    if (clash) return error(`That time overlaps "${clash.title}" (${TS.timeRange(clash)}) on that day. Pick another time.`);

    saving = true;
    $('#att-submit').disabled = true;
    const position = items.filter((i) => i.item_date === pickedDay).length;
    const { error: saveError } = await TS.client.from('itinerary_items').insert({
      user_id: trip.user_id, trip_id: trip.id, title: `${VERBS[place.category] || 'Visit'} ${place.name}`.slice(0, 100), item_date: pickedDay,
      item_time: start, end_time: end, place: place.name.slice(0, 120), address: place.address || null, latitude: place.lat ?? null, longitude: place.lng ?? null,
      tag: TAGS[place.category] || 'Sightseeing', position
    });
    saving = false;
    $('#att-submit').disabled = false;
    if (saveError) return error(saveError.message);
    const day = pickedDay;
    const name = place.name;
    TS.rememberTrip(trip.id);
    close();
    TS.toast(`Added "${name}" to Day ${TS.tripDates(trip).indexOf(day) + 1} of ${trip.title}.`);
    onAdded?.(trip, day);
  }

  function open(options) {
    if (!$('#att-modal')) {
      document.body.insertAdjacentHTML('beforeend', html);
      $('#att-form').addEventListener('submit', save);
      $('#att-close').addEventListener('click', close);
      $('#att-cancel').addEventListener('click', close);
      $('#att-trip').addEventListener('change', (event) => showDays(event.target.value));
      $('#att-days').addEventListener('click', (event) => {
        const button = event.target.closest('[data-day]');
        if (button && !button.disabled) pick(button.dataset.day);
      });
      TS.bindModal($('#att-modal'), close);
    }
    place = options.place;
    onAdded = options.onAdded;
    trips = options.trips.filter((t) => TS.status(t) !== 'completed');
    $('#att-form').reset();
    error('');
    $('#att-place').textContent = [place.name, place.address].filter(Boolean).join(' · ');
    TS.openModal($('#att-modal'));
    if (!trips.length) {
      $('#att-trip').innerHTML = '';
      $('#att-days').innerHTML = '<p class="day-empty">You have no upcoming trips. <a class="text-link" href="../trips/trips.html">Plan one first →</a></p>';
      $('#att-submit').disabled = true;
      return;
    }
    $('#att-trip').innerHTML = trips.map((t) => `<option value="${esc(t.id)}">${esc(t.title)} · ${esc(t.destination)} (${TS.nice(t.start_date, { month: 'short', day: 'numeric' })})</option>`).join('');
    $('#att-trip').value = trips.some((t) => t.id === options.tripId) ? options.tripId : trips[0].id;
    showDays($('#att-trip').value);
  }

  return { open };
})();
