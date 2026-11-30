const TripData = (() => {
  const STAY_KINDS = { hotel: 'Hotel', hostel: 'Hostel', resort: 'Resort', apartment: 'Apartment', airbnb: 'Airbnb', other: 'Other' };

  async function load(tripId) {
    const c = TS.client;
    const [stays, items] = await Promise.all([
      c.from('accommodations').select('*').eq('trip_id', tripId).order('check_in', { ascending: true }),
      c.from('itinerary_items').select('*').eq('trip_id', tripId)
    ]);
    return {
      error: stays.error || items.error || null,
      stays: stays.data || [],
      items: (items.data || []).sort(byDay)
    };
  }

  const byDay = (a, b) => a.item_date.localeCompare(b.item_date) || (a.position || 0) - (b.position || 0) || (a.item_time || '99').localeCompare(b.item_time || '99');

  const nightsOf = (trip) => TS.tripDates(trip).slice(0, -1);
  const stayOn = (stays, date) => stays.find((s) => s.check_in <= date && date < s.check_out) || null;
  const checkingOut = (stays, date) => stays.find((s) => s.check_out === date) || null;
  const checkingIn = (stays, date) => stays.find((s) => s.check_in === date) || null;
  const uncovered = (trip, stays) => nightsOf(trip).filter((d) => !stayOn(stays, d));
  const stayNights = (s) => TS.dayDiff(s.check_in, s.check_out);

  function stayProblem(trip, stays, stay) {
    if (!stay.name) return 'Please enter the name of the place.';
    if (!stay.check_in || !stay.check_out) return 'Please pick both the check-in and check-out dates.';
    if (stay.check_out <= stay.check_in) return 'Check-out has to be at least one day after check-in.';
    if (stay.check_in < trip.start_date || stay.check_out > TS.addDays(trip.end_date, 1)) {
      return `The stay has to fit inside the trip (check-in from ${TS.shortDate(trip.start_date)}, check-out by ${TS.shortDate(TS.addDays(trip.end_date, 1))}).`;
    }
    const clash = stays.find((s) => s.id !== stay.id && s.check_in < stay.check_out && stay.check_in < s.check_out);
    if (clash) return `These nights overlap your stay at ${clash.name} (${TS.shortDate(clash.check_in)} – ${TS.shortDate(clash.check_out)}). Change one of them first.`;
    return '';
  }

  return {
    STAY_KINDS, load, byDay, nightsOf, stayOn, checkingIn, checkingOut, uncovered, stayNights, stayProblem
  };
})();
