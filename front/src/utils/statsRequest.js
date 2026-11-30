// The statistics page and the sidebar counter ask for the same numbers at the same moments:
// while a request is on its way, a second one for the same scope shares its answer.
import { createSingleFlight } from './singleFlight.js';

const flights = createSingleFlight();

export function sharedStatsRequest(request, eventId) {
  return flights.run(`stats:${eventId || 'all'}`, () =>
    request('/api/admin/stats/v2', { query: eventId ? { event_id: eventId } : null }),
  );
}
