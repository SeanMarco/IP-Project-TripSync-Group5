(() => {
  const { $, esc } = TS;

  let user = null;
  let trips = [];
  let places = [];
  let filter = 'all';
  let saving = false;

  const KINDS = {
    place: ['📍', 'Place'], restaurant: ['🍜', 'Restaurant'], attraction: ['🎡', 'Attraction'],
    hotel: ['🛏', 'Hotel'], destination: ['✈', 'Destination'], idea: ['💡', 'Travel idea']
  };
  const kindOf = (p) => (KINDS[p.category] ? p.category : p.latitude != null ? 'place' : 'destination');
  const savedOn = (s) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  async function init() {
    user = await TS.requireUser();
    if (!user) return render();
    const [loadedTrips, { data, error }] = await Promise.all([
      TS.loadTrips(),
      TS.client.from('saved_places').select('*').order('created_at', { ascending: false })
    ]);
    trips = loadedTrips || [];
    if (error) {
      $('#saved-grid').innerHTML = '<div class="empty-note"><strong>Couldn\'t load your saved places</strong>Refresh the page to try again.</div>';
      return TS.toast(error.message);
    }
    places = data || [];
    render();
    fillPhotos();
  }

  async function fillPhotos() {
    for (const p of places.filter((x) => !TS.safeUrl(x.image_url) && kindOf(x) !== 'idea')) {
      const page = await TravelAPI.wiki(p.name, p.latitude != null ? '' : p.country || '');
      const card = document.querySelector(`[data-card="${p.id}"] .saved-photo`);
      if (!page?.photo || !card) continue;
      p.image_url = page.photo;
      card.style.backgroundImage = `url('${TS.safeUrl(page.photo)}')`;
      card.classList.remove('photo-fallback');
    }
  }

  function card(p) {
    const kind = kindOf(p);
    const [icon, label] = KINDS[kind];
    const where = [p.address || p.destination, p.country].filter(Boolean).join(', ');
    const plan = `../dashboard.html?plan=${encodeURIComponent(p.destination || p.name)}&country=${encodeURIComponent(p.country || '')}`;
    const photo = TS.bgStyle(p.image_url);
    const link = TS.safeUrl(p.source_url) || (p.latitude != null ? `https://www.google.com/maps/search/?api=1&query=${Number(p.latitude)},${Number(p.longitude)}` : '');
    return `
      <article class="saved-card" data-card="${esc(p.id)}">
        <div class="saved-photo${photo ? '' : ' photo-fallback'}"${photo}>
          <span class="saved-kind${kind === 'destination' ? '' : kind === 'idea' ? ' is-idea' : ' is-spot'}">${icon} ${label}</span>
          <button class="saved-remove" type="button" data-remove="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">✕</button>
        </div>
        <div class="saved-body">
          <strong>${esc(p.name)}</strong>
          ${where ? `<span>${esc(where)}</span>` : ''}
          ${p.notes ? `<p class="saved-notes">${esc(p.notes)}</p>` : ''}
          <small>Saved ${savedOn(p.created_at)}</small>
        </div>
        <div class="saved-actions">
          ${kind === 'destination'
            ? `<a class="primary-button" href="${esc(plan)}"><span>＋</span> Plan a trip</a>`
            : `<button class="primary-button" type="button" data-add="${esc(p.id)}"><span>＋</span> Add to a trip</button>`}
          ${link ? `<a class="ghost-button" href="${esc(link)}" target="_blank" rel="noopener">${p.latitude != null && !p.source_url ? 'Map' : 'Details'} ↗</a>` : ''}
        </div>
      </article>`;
  }

  function render() {
    const counts = Object.fromEntries(Object.keys(KINDS).map((k) => [k, places.filter((p) => kindOf(p) === k).length]));
    $('#count-all').textContent = places.length;
    Object.entries(counts).forEach(([k, n]) => ($(`#count-${k}`).textContent = n));
    $('#saved-summary').textContent = places.length ? `${TS.plural(places.length, 'saved item')} across all your trips` : '';

    if (!places.length) {
      $('#saved-grid').innerHTML = `<div class="empty-note"><strong>Nothing saved yet</strong>Tap ♡ on a destination in Overview or a place in Where to Go, or add a travel idea.<br><a class="text-link" href="../nearby/nearby.html">Discover places →</a></div>`;
      return;
    }
    const q = $('#saved-search').value.trim().toLowerCase();
    const list = places
      .filter((p) => filter === 'all' || kindOf(p) === filter)
      .filter((p) => !q || [p.name, p.destination, p.country, p.address, p.notes].join(' ').toLowerCase().includes(q));
    $('#saved-grid').innerHTML = list.length
      ? list.map(card).join('')
      : `<div class="empty-note">${q ? `Nothing saved matches "${esc($('#saved-search').value.trim())}".` : `No ${KINDS[filter][1].toLowerCase()}s saved yet.`}</div>`;
  }

  async function removePlace(place) {
    if (!confirm(`Remove "${place.name}" from Saved?`)) return;
    const { error } = await TS.client.from('saved_places').delete().eq('id', place.id);
    if (error) return TS.toast(error.message);
    places = places.filter((p) => p.id !== place.id);
    TS.toast('Removed from Saved.');
    render();
  }

  function addToTrip(place) {
    const trip = trips.find((t) => [t.destination, t.country].some((v) => v && v.toLowerCase() === (place.destination || '').toLowerCase()));
    AddToTrip.open({
      place: { name: place.name, address: place.address, lat: place.latitude, lng: place.longitude, category: kindOf(place) },
      trips,
      tripId: trip?.id || TS.pickTrip(trips)?.id
    });
  }

  const ideaError = (message) => {
    $('#idea-error').textContent = message;
    $('#idea-error').hidden = !message;
  };

  async function saveIdea(event) {
    event.preventDefault();
    if (saving) return;
    const name = $('#idea-name').value.trim();
    if (!name) return ideaError('Write your idea first.');
    saving = true;
    $('#idea-submit').disabled = true;
    const { data, error } = await TS.client.from('saved_places').insert({
      user_id: user.id, name, destination: $('#idea-where').value.trim() || null, category: $('#idea-category').value, notes: $('#idea-notes').value.trim() || null
    }).select().single();
    saving = false;
    $('#idea-submit').disabled = false;
    if (error) return ideaError(error.code === '23505' ? 'You already saved this.' : error.message);
    places.unshift(data);
    TS.closeModal($('#idea-modal'));
    TS.toast('Saved.');
    render();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#saved-filters').addEventListener('click', (event) => {
      const tab = event.target.closest('[data-filter]');
      if (!tab) return;
      filter = tab.dataset.filter;
      document.querySelectorAll('#saved-filters .filter-tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-pressed', t === tab);
      });
      render();
    });
    $('#saved-search').addEventListener('input', render);
    $('#saved-grid').addEventListener('click', (event) => {
      const find = (id) => places.find((p) => p.id === id);
      const remove = event.target.closest('[data-remove]');
      const add = event.target.closest('[data-add]');
      if (remove) removePlace(find(remove.dataset.remove));
      if (add) addToTrip(find(add.dataset.add));
    });

    const closeIdea = () => TS.closeModal($('#idea-modal'));
    $('#add-idea-btn').addEventListener('click', () => {
      if (!user) return TS.toast('Sign in to save ideas.');
      $('#idea-form').reset();
      ideaError('');
      TS.openModal($('#idea-modal'));
      $('#idea-name').focus();
    });
    $('#idea-form').addEventListener('submit', saveIdea);
    $('#idea-close').addEventListener('click', closeIdea);
    $('#idea-cancel').addEventListener('click', closeIdea);
    TS.bindModal($('#idea-modal'), closeIdea);

    init();
  });
})();
