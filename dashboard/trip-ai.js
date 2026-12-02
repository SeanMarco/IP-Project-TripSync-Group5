document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);
  const title = $('#trip-title');
  const destination = $('#trip-destination');
  const country = $('#trip-country');
  const tagline = $('#trip-tagline');
  const cover = $('#trip-cover');
  const hint = $('#dest-hint');
  const button = $('#ai-suggest');
  const chips = $('#ai-chips');
  const client = typeof supabaseClient !== 'undefined' ? supabaseClient : null;

  let aiTag = '';
  let seen = [];
  const resetSeen = () => (seen = []);

  country.addEventListener('input', () => (country.dataset.auto = ''));
  destination.addEventListener('input', resetSeen);

  destination.addEventListener('change', async () => {
    const name = destination.value.trim();
    if (!name) return;
    if (!country.value || country.dataset.auto) {
      const place = await TravelAPI.geocode(name);
      if (place?.country && destination.value.trim() === name && (!country.value || country.dataset.auto)) {
        country.value = place.country;
        country.dataset.auto = '1';
        if (hint) hint.textContent = `📍 ${place.name} is in ${place.country}${place.admin1 ? ` (${place.admin1})` : ''}. Change it if that's not the one.`;
      }
    }
  });

  const wikiButton = $('#wiki-photo');
  const preview = $('#cover-preview');

  function showPreview() {
    const url = cover.value.trim();
    preview.hidden = !/^https?:\/\//i.test(url);
    if (!preview.hidden) preview.src = url;
  }

  cover.addEventListener('input', showPreview);
  preview.addEventListener('error', () => (preview.hidden = true));
  new MutationObserver(showPreview).observe($('#trip-modal'), { attributes: true, attributeFilter: ['hidden'] });

  wikiButton.addEventListener('click', async () => {
    const place = destination.value.trim();
    if (!place) {
      destination.focus();
      if (hint) hint.textContent = 'Type a destination first, then press 📷 Wikipedia.';
      return;
    }
    wikiButton.disabled = true;
    wikiButton.textContent = '📷 Finding…';
    const page = await TravelAPI.wiki(place, country.value.trim());
    wikiButton.disabled = false;
    wikiButton.textContent = '📷 Wikipedia';
    if (!page?.photo) {
      if (hint) hint.textContent = `Wikipedia has no photo for ${place}. You can paste your own link instead.`;
      return;
    }
    cover.value = page.photo;
    showPreview();
  });

  function tripDays() {
    const start = $('#trip-start').value;
    const end = $('#trip-end').value;
    return start && end ? Math.round((new Date(end) - new Date(start)) / 86400000) + 1 : null;
  }

  function basicNames(place, days, round) {
    const all = [
      { name: `${place} Getaway`, tagline: 'Time to explore somewhere new' },
      { name: days ? `${days} Days in ${place}` : `Hello, ${place}`, tagline: 'Every day a new adventure' },
      { name: `Escape to ${place}`, tagline: 'Pack light, stay curious' },
      { name: `${place} Unpacked`, tagline: 'Every corner worth a story' },
      { name: `Wandering ${place}`, tagline: 'No rush, just good views' },
      { name: `${place} Calling`, tagline: 'The trip we kept talking about' }
    ];
    return [0, 1, 2].map((i) => all[(round * 3 + i) % all.length]);
  }

  function showChips(suggestions, note) {
    chips.innerHTML = suggestions
      .map(() => '<button type="button" class="ai-chip"><b></b><small></small></button>')
      .join('') + (note ? `<p class="ai-note">${note}</p>` : '') +
      '<button type="button" class="ai-again">↻ Make another trip name</button>';
    chips.querySelector('.ai-again').addEventListener('click', suggest);
    chips.querySelectorAll('.ai-chip').forEach((chip, i) => {
      const s = suggestions[i];
      chip.querySelector('b').textContent = s.name;
      chip.querySelector('small').textContent = s.tagline;
      chip.addEventListener('click', () => {
        title.value = s.name;
        if (!tagline.value.trim() || tagline.value === aiTag) {
          tagline.value = aiTag = s.tagline;
          TS.toast('✨ Tagline added for you. You can edit it.');
        } else TS.toast('Kept your own tagline.');
        chips.hidden = true;
      });
    });
    chips.hidden = false;
  }

  async function suggest() {
    const place = destination.value.trim();
    if (!place) {
      destination.focus();
      if (hint) hint.textContent = 'Type a destination first, then press ✨ Suggest.';
      return;
    }

    button.disabled = true;
    button.textContent = '✨ Thinking…';
    chips.querySelector('.ai-again')?.setAttribute('disabled', '');
    try {
      const { data, error } = await client.functions.invoke('suggest-trip-name', {
        body: {
          destination: place,
          country: country.value.trim(),
          days: tripDays(),
          travelers: Number($('#trip-travelers').value) || 1,
          tagline: tagline.value === aiTag ? '' : tagline.value.trim(),
          avoid: seen.slice(-30)
        }
      });
      if (error || !data?.suggestions?.length) throw error || new Error('No suggestions');
      seen.push(...data.suggestions.map((s) => s.name));
      showChips(data.suggestions, '');
    } catch (error) {
      console.error('AI suggestion failed:', (await error?.context?.json?.().catch(() => null))?.error || error);
      const round = Math.floor(seen.length / 3);
      seen.push('', '', '');
      showChips(basicNames(place, tripDays(), round), 'AI is unavailable right now, so here are some basic ideas.');
    } finally {
      button.disabled = false;
      button.textContent = '✨ Suggest';
    }
  }

  button.addEventListener('click', suggest);
  $('#trip-form').addEventListener('submit', () => (chips.hidden = true));
});