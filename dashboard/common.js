const TS = (() => {
  const $ = (selector) => document.querySelector(selector);
  const client = typeof supabaseClient !== 'undefined' && supabaseClient?.auth ? supabaseClient : null;
  const loginPage = new URL('../index/index.html', document.currentScript.src).href;
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  let toastTimer;
  let userId = null;

  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const safeUrl = (url) => (/^https?:\/\//i.test(url || '') ? String(url).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29') : '');
  const bgStyle = (url) => (safeUrl(url) ? ` style="background-image:url('${esc(safeUrl(url))}')"` : '');
  const pad2 = (n) => String(n).padStart(2, '0');
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  const toStr = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const testNow = new URLSearchParams(location.search).get('now');
  if (testNow === 'off') sessionStorage.removeItem('ts-now');
  else if (testNow) sessionStorage.setItem('ts-now', isNaN(new Date(testNow)) ? 0 : new Date(testNow) - Date.now());
  const now = () => new Date(Date.now() + Number(sessionStorage.getItem('ts-now') || 0));
  const today = () => toStr(now());
  const parseDate = (s) => {
    const [y, m, d] = String(s).split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  const addDays = (s, n) => {
    const d = parseDate(s);
    d.setDate(d.getDate() + n);
    return toStr(d);
  };
  const dayDiff = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
  const tripDays = (t) => dayDiff(t.start_date, t.end_date) + 1;
  const tripDates = (t) => Array.from({ length: tripDays(t) }, (_, i) => addDays(t.start_date, i));
  const nice = (s, opts) => parseDate(s).toLocaleDateString('en-US', opts);
  const shortDate = (s) => nice(s, { month: 'short', day: 'numeric', year: 'numeric' });
  const dateTime = (s) => {
    if (!s) return '';
    const [d, t] = String(s).split('T');
    return `${nice(d, { weekday: 'short', month: 'short', day: 'numeric' })}${t ? ` · ${fmtTime(t)}` : ''}`;
  };
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const span = (i) => [mins(i.item_time), i.end_time ? mins(i.end_time) : mins(i.item_time) + 1];
  const overlapWith = (item, list) => item.item_time && list.find((p) => {
    if (p.id === item.id || !p.item_time) return false;
    const [a, b] = span(item);
    const [c, d] = span(p);
    return a < d && c < b;
  }) || null;
  const timeRange = (i) => `${fmtTime(i.item_time)}${i.end_time ? ` – ${fmtTime(i.end_time)}` : ''}`;

  const fmtTime = (t) => {
    if (!t) return '';
    const [h, m] = String(t).split(':').map(Number);
    return `${h % 12 || 12}:${pad2(m)} ${h < 12 ? 'AM' : 'PM'}`;
  };

  const status = (t) => (t.end_date < today() ? 'completed' : t.start_date <= today() ? 'ongoing' : 'planning');
  const STATUS = {
    planning: { label: 'Planning', cls: 'status-planning' },
    ongoing: { label: '● Ongoing', cls: 'status-now' },
    completed: { label: '✓ Completed', cls: 'status-completed' }
  };

  const cents = (n) => Math.round((Number(n) || 0) * 100);
  const sumCents = (list, key) => list.reduce((sum, row) => sum + cents(row[key]), 0);
  const peso = (n, decimals = 0) => '₱' + (Number(n) || 0).toLocaleString('en-PH', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

  function toast(message) {
    const box = $('#toast');
    if (!box) return;
    box.textContent = message;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 2800);
  }

  function setUserName(user) {
    const meta = user?.user_metadata || {};
    const name = [meta.first_name, meta.last_name].filter(Boolean).join(' ') || meta.full_name || user?.email?.split('@')[0] || 'Traveler';
    const parts = name.trim().split(/\s+/);
    $('#top-name').textContent = parts[0];
    $('#top-avatar').textContent = (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
    if ($('#hero-name')) $('#hero-name').textContent = parts[0];
  }

  async function requireUser() {
    if (!client) {
      toast('TripSync could not connect. Refresh the page and try again.');
      return null;
    }
    const { data, error } = await client.auth.getSession();
    if (error || !data.session) {
      if (!preview) location.replace(loginPage);
      return null;
    }
    userId = data.session.user.id;
    setUserName(data.session.user);
    linkNav(storedTrip());
    return data.session.user;
  }

  async function logout() {
    $('#logout-button').disabled = true;
    await client?.auth.signOut().catch(() => null);
    sessionStorage.clear();
    location.replace(loginPage);
  }

  async function loadTrips(withDeleted = false) {
    let query = client.from('trips').select('*').order('start_date', { ascending: true });
    if (!withDeleted) query = query.is('deleted_at', null);
    const { data, error } = await query;
    if (error) {
      toast(`Couldn't load your trips. ${error.message}`);
      return null;
    }
    setTripCount(data.filter((t) => !t.deleted_at));
    return data;
  }

  function setTripCount(trips) {
    const badge = $('#nav-trip-count');
    if (!badge) return;
    const active = trips.filter((t) => status(t) !== 'completed').length;
    badge.textContent = active;
        badge.hidden = !active;
    renderSideTrips(trips);
    sessionStorage.setItem('ts-side-trips', JSON.stringify({ u: userId, t: trips.map(({ id, title, start_date, end_date }) => ({ id, title, start_date, end_date })) }));
  }

  function renderSideTrips(trips) {
    const nav = $('.top-links');
    const link = $('[data-nav="itinerary"]');
    if (!nav || !link) return;
    let box = $('#side-trips');
    if (!box) {
      box = document.createElement('div');
      box.id = 'side-trips';
            box.className = 'side-trips';
      nav.after(box);
      box.addEventListener('click', (e) => {
        if (e.target.closest('.side-plan') && typeof TripForm !== 'undefined') {
          e.preventDefault();
          TripForm.open();
        }
      });
    }
    const list = trips.filter((t) => status(t) !== 'completed').sort((a, b) => a.start_date.localeCompare(b.start_date)).slice(0, 5);
    const current = new URLSearchParams(location.search).get("trip") || localStorage.getItem(tripKey());
    box.innerHTML = '<p>Your trips</p>' + (list.length
      ? list.map((t) => `<a href="${link.getAttribute('href').split('?')[0]}?trip=${encodeURIComponent(t.id)}" class="${t.id === current ? 'current' : ''}">${status(t) === 'ongoing' ? '<i aria-label="Ongoing"></i>' : ''}${esc(t.title)}<small>${shortDate(t.start_date)} – ${shortDate(t.end_date)}</small></a>`).join('')
            : '<small>No upcoming trips</small>') +
      `<a class="side-plan" href="${$('[data-nav="trips"]').getAttribute('href').split('?')[0]}#new">+ Plan a trip</a>`;
  }

  const tripKey = () => `ts-trip:${userId}`;
  const storedTrip = () => (userId ? localStorage.getItem(tripKey()) : null);

  function linkNav(tripId) {
    document.querySelectorAll('[data-nav]').forEach((link) => {
      const url = new URL(link.getAttribute('href'), location.href);
      if (tripId && link.dataset.nav !== 'saved') url.searchParams.set('trip', tripId);
      else url.searchParams.delete('trip');
      link.href = url.href;
    });
  }

  function rememberTrip(tripId) {
    if (!userId || !tripId) return;
    localStorage.setItem(tripKey(), tripId);
    linkNav(tripId);
    document.querySelectorAll('#side-trips a').forEach((a) => a.classList.toggle('current', a.href.endsWith(`trip=${encodeURIComponent(tripId)}`)));
    const url = new URL(location.href);
    url.searchParams.set('trip', tripId);
    history.replaceState(null, '', url);
  }

  function pickTrip(trips) {
    const wanted = new URLSearchParams(location.search).get('trip');
    return trips.find((t) => t.id === wanted)
      || trips.find((t) => t.id === storedTrip())
      || trips.find((t) => status(t) === 'ongoing')
      || trips.find((t) => status(t) === 'planning')
      || trips[trips.length - 1]
      || null;
  }

  function mapPinIcon(label) {
    return L.divIcon({
      className: 'map-pin-icon',
      html: `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
        <circle cx="13" cy="13" r="11" fill="#2F80ED" stroke="#fff" stroke-width="2"/>
        <text x="13" y="17" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="11" font-weight="800">${esc(label)}</text>
      </svg>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
  }

  function expandableMap(map, box) {
    const Expand = L.Control.extend({
      options: { position: 'topright' },
      onAdd() {
        const button = L.DomUtil.create('button', 'map-expand');
        button.type = 'button';
        L.DomEvent.disableClickPropagation(button);
        const set = (open) => {
          box.classList.toggle('is-expanded', open);
          document.body.classList.toggle('map-open', open);
          button.textContent = open ? '✕' : '⤢';
          button.setAttribute('aria-label', open ? 'Exit full screen map' : 'Expand map');
          button.title = open ? 'Exit full screen (Esc)' : 'Expand map';
          map.scrollWheelZoom[open ? 'enable' : 'disable']();
          requestAnimationFrame(() => map.invalidateSize());
        };
        button.addEventListener('click', () => set(!box.classList.contains('is-expanded')));
        document.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && box.classList.contains('is-expanded')) set(false);
        });
        set(false);
        return button;
      }
    });
    map.addControl(new Expand());
  }

  function bindModal(modal, close) {
    modal.addEventListener('click', (event) => event.target === modal && close());
    document.addEventListener('keydown', (event) => event.key === 'Escape' && !modal.hidden && close());
  }

  function openModal(modal) {
    modal.hidden = false;
    document.body.classList.add('modal-open');
  }

  function closeModal(modal) {
    modal.hidden = true;
    document.body.classList.remove('modal-open');
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('#theme-toggle')?.addEventListener('click', () => {
      const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = theme;
      localStorage.setItem('theme', theme);
    });
    $('#logout-button')?.addEventListener('click', logout);
    if ($('#footer-year')) $('#footer-year').textContent = new Date().getFullYear();
    if (sessionStorage.getItem('ts-now') !== null) testClock();
  });

  function testClock() {
    const bar = document.createElement('div');
    bar.className = 'test-clock';
    bar.innerHTML = '<span>🕒 Test time</span><input type="datetime-local" aria-label="Test time" /><button type="button">Real time</button>';
    document.body.append(bar);
    const input = bar.querySelector('input');
    const show = () => {
      const d = now();
      input.value = `${toStr(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    };
    show();
    const reload = () => {
      const url = new URL(location.href);
      url.searchParams.delete('now');
      location.replace(url);
    };
    setInterval(() => document.activeElement !== input && show(), 30000);
    input.addEventListener('change', () => {
      if (!input.value) return;
      sessionStorage.setItem('ts-now', new Date(input.value) - Date.now());
      reload();
    });
    bar.querySelector('button').addEventListener('click', () => {
      sessionStorage.removeItem('ts-now');
      reload();
    });
  }

  client?.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && !preview) location.replace(loginPage);
  });
  window.addEventListener('pageshow', (event) => event.persisted && location.reload());

    try {
    const cached = JSON.parse(sessionStorage.getItem('ts-side-trips'));
    if (cached) {
      userId = cached.u;
      setTripCount(cached.t);
    }
  } catch {}
  return {
    $, client, now, preview, esc, safeUrl, bgStyle, pad2, plural, toStr, today, parseDate, addDays, dayDiff, tripDays, tripDates,
    nice, shortDate, fmtTime, overlapWith, timeRange, dateTime, status, rememberTrip, STATUS, cents, sumCents, peso, toast, requireUser, loadTrips, setTripCount, pickTrip,
    mapPinIcon, expandableMap, bindModal, openModal, closeModal
  };
})();