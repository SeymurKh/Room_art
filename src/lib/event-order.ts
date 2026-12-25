import type { Event } from "@/lib/types";

/**
 * Порядок событий для витрин: сначала по статусу (Current → Upcoming → Past),
 * внутри группы — по дате start (dateStart, YYYY-MM-DD):
 *   - Current и Past: по убыванию (свежие первыми);
 *   - Upcoming: по возрастанию (ближайшие первыми);
 *   - события без даты — в конце своей группы, в исходном порядке.
 */
const STATUS_ORDER: Record<Event["status"], number> = { Current: 0, Upcoming: 1, Past: 2 };

function startTime(event: Event): number | null {
  if (!event.dateStart) return null;
  const parsed = Date.parse(event.dateStart);
  return Number.isNaN(parsed) ? null : parsed;
}

function compareEvents(a: Event, b: Event): number {
  const statusDelta = (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3);
  if (statusDelta !== 0) return statusDelta;

  const ta = startTime(a);
  const tb = startTime(b);
  if (ta === null && tb === null) return 0;
  if (ta === null) return 1;
  if (tb === null) return -1;
  return a.status === "Upcoming" ? ta - tb : tb - ta;
}

/** Стабильная сортировка (не мутирует исходный массив). */
export function sortEvents(events: Event[]): Event[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => compareEvents(a.event, b.event) || a.index - b.index)
    .map((item) => item.event);
}
