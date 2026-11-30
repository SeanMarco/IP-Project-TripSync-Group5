const TripForm = (() => {
  const { $ } = TS;
  let options = null;
  let editing = null;
  let hasDraft = false;
  let saving = false;
  let lastFocus = null;
  let warnedFor = '';
  let places = [];
  let picked = null;
  let active = -1;
  let placeTimer = null;

  const modal = () => $('#trip-modal');

  function setHint(text, ok = false) {
    $('#dest-hint').textContent = text;
    $('#dest-hint').classList.toggle('ok', ok);
  }

  function showError(message) {
    $('#trip-form-error').textContent = message;
    $('#trip-form-error').hidden = false;
  }

  const list = () => $('#dest-suggestions');

  function hidePlaces() {
    list().hidden = true;
    $('#trip-destination').setAttribute('aria-expanded', 'false');
    active = -1;
  }

  function renderPlaces() {
    list().innerHTML = places.map((p, i) => `<li role="option" id="dest-opt-${i}" data-i="${i}" class="${i === active ? 'active' : ''}" aria-selected="${i === active}"><span class="suggest-pin">📍</span><span class="suggest-text"><strong>${TS.esc(p.name)}</strong><small>${TS.esc([p.region, p.country].filter(Boolean).join(', '))}</small></span></li>`).join('');
    list().hidden = !places.length;
    $('#trip-destination').setAttribute('aria-expanded', String(!!places.length));
  }

  async function suggestPlaces() {
    const q = $('#trip-destination').value.trim();
    if (q.length < 2) return hidePlaces();
    const found = await TravelAPI.searchPlaces(q).catch(() => null);
    if ($('#trip-destination').value.trim() !== q) return;
    places = found || [];
    active = -1;
    renderPlaces();
  }

  function pickPlace(i) {
    const p = places[i];
    if (!p) return;
    picked = p;
    $('#trip-destination').value = p.name;
    $('#trip-country').value = p.country;
    $('#trip-country').dataset.auto = '';
    hidePlaces();
    setHint(`📍 ${[p.name, p.region, p.country].filter(Boolean).join(', ')}`, true);
    $('#trip-title').focus();
  }

  function setDateLimits() {
    const start = $('#trip-start');
    const end = $('#trip-end');
    start.min = editing && editing.start_date < TS.today() ? editing.start_date : TS.today();
    end.min = start.value || start.min;
    if (start.value && (!end.value || end.value < start.value)) end.value = start.value;
  }

  function open(trip = null, preset = null) {
    if (!options?.user()) return TS.toast('Sign in to plan a trip.');
    lastFocus = document.activeElement;
    editing = trip;
    picked = null;
    hidePlaces();
    warnedFor = '';
    $('#trip-modal-title').textContent = trip ? 'Edit trip' : 'Plan a new trip';
    $('#trip-submit-label').textContent = trip ? 'Save changes' : 'Save trip';
    $('#trip-reset').hidden = !!trip;
    TS.openModal(modal());

    if (trip || preset || !hasDraft) {
      $('#trip-form').reset();
      $('#ai-chips').hidden = true;
      $('#ai-tagline-chips').hidden = true;
      $('#trip-form-error').hidden = true;
      $('#trip-country').dataset.auto = '';
      setHint('Type a destination and the country fills in by itself.');
    }
    if (trip) {
      $('#trip-title').value = trip.title;
      $('#trip-destination').value = trip.destination;
      $('#trip-country').value = trip.country || '';
      $('#trip-start').value = trip.start_date;
      $('#trip-end').value = trip.end_date;
      $('#trip-travelers').value = trip.travelers || 1;
      $('#trip-tagline').value = trip.tagline || '';
      $('#trip-cover').value = trip.cover_url || '';
      $('#trip-notes').value = trip.notes || '';
    }
    if (preset) {
      $('#trip-destination').value = preset.destination || '';
      $('#trip-country').value = preset.country || '';
      if (preset.hint) setHint(preset.hint, true);
      if (preset.destination && !preset.country) $('#trip-destination').dispatchEvent(new Event('change'));
    }
    setDateLimits();
    (preset ? $('#trip-start') : $('#trip-destination')).focus();
  }

  function close() {
    hasDraft = !editing;
    TS.closeModal(modal());
    lastFocus?.focus?.();
  }

  async function outsideCounts(id, start, end) {
    const count = (table, filter) => TS.client.from(table).select('id', { count: 'exact', head: true }).eq('trip_id', id).or(filter);
    const [plans, stays] = await Promise.all([
      count('itinerary_items', `item_date.lt.${start},item_date.gt.${end}`),
      count('accommodations', `check_in.lt.${start},check_out.gt.${TS.addDays(end, 1)}`)
    ]);
    return { plans: plans.count || 0, stays: stays.count || 0 };
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    $('#trip-form-error').hidden = true;

    const val = (id) => $(id).value.trim();
    const fields = {
      title: val('#trip-title'),
      destination: val('#trip-destination'),
      country: val('#trip-country') || null,
      tagline: val('#trip-tagline') || null,
      start_date: $('#trip-start').value,
      end_date: $('#trip-end').value,
      travelers: Number($('#trip-travelers').value),
      cover_url: val('#trip-cover') || null,
      notes: val('#trip-notes') || null
    };
    const keptStart = editing && fields.start_date === editing.start_date;

    if (!fields.title || !fields.destination || !fields.start_date || !fields.end_date) return showError('Please fill in the trip name, destination and both dates.');
    if (fields.start_date < TS.today() && !keptStart) return showError('Your trip can’t start in the past. Pick today or a later date.');
    if (fields.end_date < fields.start_date) return showError('Your end date can’t be before your start date.');
    if (TS.dayDiff(fields.start_date, fields.end_date) > 59) return showError('A trip can be up to 60 days long. Split longer travel into separate trips.');
    const clash = options.trips().find((t) => t.id !== editing?.id && fields.start_date <= t.end_date && fields.end_date >= t.start_date);
    if (clash) return showError(`These dates overlap "${clash.title}" (${TS.shortDate(clash.start_date)} – ${TS.shortDate(clash.end_date)}). Pick other dates.`);
    if (!Number.isInteger(fields.travelers) || fields.travelers < 1 || fields.travelers > 99) return showError('Travelers must be a whole number from 1 to 99.');
    if (fields.cover_url && !/^https?:\/\//i.test(fields.cover_url)) return showError('The cover photo link must start with http:// or https://');

    saving = true;
    $('#trip-submit').disabled = true;
    $('#trip-submit-label').textContent = 'Saving…';
    try {
      if (editing && (fields.start_date > editing.start_date || fields.end_date < editing.end_date) && warnedFor !== `${fields.start_date}|${fields.end_date}`) {
        const outside = await outsideCounts(editing.id, fields.start_date, fields.end_date);
        if (outside.stays) {
          showError(`${TS.plural(outside.stays, 'stay')} would fall outside the new dates. Change or delete ${outside.stays === 1 ? 'that stay' : 'those stays'} in Itinerary first.`);
          return;
        }
        if (outside.plans) {
          warnedFor = `${fields.start_date}|${fields.end_date}`;
          const what = TS.plural(outside.plans, 'itinerary plan');
          showError(`${what} will fall outside the new dates. Nothing gets deleted: they'll show as "Outside trip dates" so you can move them. Press Save anyway to continue.`);
          return;
        }
      }

      if (editing && (editing.destination !== fields.destination || (editing.country || null) !== fields.country)) {
        Object.assign(fields, { latitude: null, longitude: null, place_id: null });
      }
      if (picked && picked.name === fields.destination) Object.assign(fields, { latitude: picked.lat, longitude: picked.lng });

      const query = editing
        ? TS.client.from('trips').update(fields).eq('id', editing.id)
        : TS.client.from('trips').insert({ user_id: options.user().id, ...fields });
      const { data, error } = await query.select().single();
      if (error) return showError(error.message || 'Could not save your trip. Please try again.');

      const wasEditing = !!editing;
      TS.toast(wasEditing ? 'Trip updated.' : 'Trip saved.');
      close();
      hasDraft = false;
      options.onSaved(data, wasEditing);
    } finally {
      saving = false;
      $('#trip-submit').disabled = false;
      $('#trip-submit-label').textContent = warnedFor && !modal().hidden ? 'Save anyway' : editing ? 'Save changes' : 'Save trip';
    }
  }

  function init(config) {
    options = config;
    $('#trip-form').addEventListener('submit', save);
    $('#trip-modal-close').addEventListener('click', close);
    $('#trip-cancel').addEventListener('click', close);
    $('#trip-reset').addEventListener('click', () => {
      hasDraft = false;
      open();
    });
    $('#trip-start').addEventListener('change', () => {
      warnedFor = '';
      setDateLimits();
    });
    $('#trip-end').addEventListener('change', () => (warnedFor = ''));
    $('#trip-destination').addEventListener('input', () => {
      picked = null;
      clearTimeout(placeTimer);
      placeTimer = setTimeout(suggestPlaces, 350);
    });
    $('#trip-destination').addEventListener('keydown', (event) => {
      if (list().hidden) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        active = (active + (event.key === 'ArrowDown' ? 1 : -1) + places.length) % places.length;
        renderPlaces();
        $('#trip-destination').setAttribute('aria-activedescendant', `dest-opt-${active}`);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        pickPlace(active < 0 ? 0 : active);
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        hidePlaces();
      }
    });
    $('#trip-destination').addEventListener('blur', () => setTimeout(hidePlaces, 150));
    list().addEventListener('mousedown', (event) => {
      const li = event.target.closest('[data-i]');
      if (!li) return;
      event.preventDefault();
      pickPlace(Number(li.dataset.i));
    });
    TS.bindModal(modal(), close);
  }

  return { init, open, setHint };
})();
