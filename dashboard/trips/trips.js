(() => {
  const { $, esc } = TS;

  let user = null;
  let trips = [];
  let deleted = [];
  let filter = 'all';

  const SORTS = {
    soonest: (a, b) => a.start_date.localeCompare(b.start_date),
    latest: (a, b) => b.start_date.localeCompare(a.start_date),
    name: (a, b) => a.title.localeCompare(b.title)
  };

  async function init() {
    user = await TS.requireUser();
        if (!user) return render();
    if (location.hash === '#new') {
      history.replaceState(null, '', location.pathname + location.search);
      TripForm.open();
    }
    const rows = await TS.loadTrips(true);
    if (!rows) return;
    trips = rows.filter((t) => !t.deleted_at);
    deleted = rows.filter((t) => t.deleted_at);
    render();
    if (await TravelAPI.fillCovers(TS.client, trips)) render();
  }

  function card(t) {
    const status = t.deleted_at ? { label: 'Deleted', cls: 'status-deleted' } : TS.STATUS[TS.status(t)];
    const now = !t.deleted_at && TS.status(t) === 'ongoing';
    const place = [t.destination, t.country].filter(Boolean).join(', ');
    const cover = TS.bgStyle(t.cover_url);
    return `
      <article class="trip-card${TS.status(t) === 'completed' ? ' is-past' : ''}${now ? ' is-now' : ''}${t.deleted_at ? ' is-deleted' : ''}">
        <div class="trip-card-photo${cover ? '' : ' photo-fallback'}"${cover}>
          <span class="mini-status ${status.cls}">${status.label}</span>
        </div>
        <div class="trip-card-body">
          <h3>${esc(t.title)}</h3>
          <p class="trip-card-place">${esc(place)}</p>
          ${t.tagline ? `<p class="trip-card-tagline">${esc(t.tagline)}</p>` : ''}
          ${t.notes ? `<p class="trip-card-notes">${esc(t.notes)}</p>` : ''}
          <div class="trip-card-meta">
            <span>▦ ${TS.shortDate(t.start_date)} – ${TS.shortDate(t.end_date)}</span>
            <span>◷ ${TS.plural(TS.tripDays(t), 'day')}</span>
            <span>♧ ${TS.plural(t.travelers || 1, 'traveler')}</span>
          </div>
          ${now ? `<a class="now-link" href="../nearby/nearby.html?trip=${esc(t.id)}">📍 Where to go today →</a>` : ''}
        </div>
        <div class="trip-card-actions">
          ${t.deleted_at
            ? `<button class="ghost-button" type="button" data-restore="${esc(t.id)}">↺ Restore</button>`
            : `<a class="ghost-button primary-ghost" href="../itinerary/itinerary.html?trip=${esc(t.id)}">Plan →</a>
               <button class="ghost-button" type="button" data-edit="${esc(t.id)}">Edit</button>
               <button class="ghost-button danger" type="button" data-delete="${esc(t.id)}">Delete</button>`}
        </div>
      </article>`;
  }

  function render() {
    const count = (s) => trips.filter((t) => TS.status(t) === s).length;
    $('#count-all').textContent = trips.length;
    ['planning', 'ongoing', 'completed'].forEach((s) => ($(`#count-${s}`).textContent = count(s)));
    $('#count-deleted').textContent = deleted.length;
    $('#tab-deleted').hidden = !deleted.length;
    if (filter === 'deleted' && !deleted.length) setFilter('all');
    TS.setTripCount(trips);

    const search = $('#trip-search').value.trim().toLowerCase();
    const shown = (filter === 'deleted' ? deleted : trips)
      .filter((t) => filter === 'all' || filter === 'deleted' || TS.status(t) === filter)
      .filter((t) => [t.title, t.destination, t.country].join(' ').toLowerCase().includes(search))
      .sort(SORTS[$('#trip-sort').value]);

    $('#trips-grid').innerHTML = shown.length
      ? shown.map(card).join('')
      : `<div class="empty-note"><strong>${trips.length ? 'No trips match' : 'No trips yet'}</strong>${trips.length ? 'Try another filter or search.' : 'Press "Plan a new trip" to add your first one.'}</div>`;
  }

  function setFilter(value) {
    filter = value;
    document.querySelectorAll('.filter-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.filter === value);
      tab.setAttribute('aria-pressed', tab.dataset.filter === value);
    });
  }

  async function deleteTrip(trip) {
    if (!confirm(`Delete "${trip.title}"? You can restore it later from the Deleted tab.`)) return;
    const { data, error } = await TS.client.from('trips').update({ deleted_at: new Date().toISOString() }).eq('id', trip.id).select().single();
    if (error) return TS.toast(error.message);
    trips = trips.filter((t) => t.id !== trip.id);
    deleted.push(data);
    TS.toast('Trip deleted. You can restore it from the Deleted tab.');
    render();
  }

  async function restoreTrip(trip) {
    const { data, error } = await TS.client.from('trips').update({ deleted_at: null }).eq('id', trip.id).select().single();
    if (error) return TS.toast(error.message);
    deleted = deleted.filter((t) => t.id !== trip.id);
    trips.push(data);
    TS.toast(`"${trip.title}" is back.`);
    render();
  }

  document.addEventListener('DOMContentLoaded', () => {
    TripForm.init({
      user: () => user,
      trips: () => trips,
      onSaved: (data, wasEditing) => {
        if (!wasEditing) return location.assign(`../itinerary/itinerary.html?trip=${encodeURIComponent(data.id)}`);
        trips = trips.filter((t) => t.id !== data.id).concat(data);
        render();
      }
    });

    $('#trip-filters').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-filter]');
      if (!tab) return;
      setFilter(tab.dataset.filter);
      render();
    });
    $('#trip-search').addEventListener('input', render);
    $('#trip-sort').addEventListener('change', render);

    $('#trips-grid').addEventListener('click', (event) => {
      const find = (attr, list) => list.find((t) => t.id === event.target.closest(`[${attr}]`)?.getAttribute(attr));
      const edit = find('data-edit', trips);
      const del = find('data-delete', trips);
      const restore = find('data-restore', deleted);
      if (edit) TripForm.open(edit);
      if (del) deleteTrip(del);
      if (restore) restoreTrip(restore);
    });

    $('#new-trip-btn').addEventListener('click', () => TripForm.open());

        render();
    init();
  });
})();
