/**
 * Search for a place by name, as you type: waits for a pause, drops answers that arrive out of
 * order, and keeps the query when a search fails so it can be tried again.
 */
import { useEffect, useRef, useState } from 'react';

import { isWeatherError, searchPlaces } from '@/services';
import type { Place } from '@/services';

/** The shortest query that is sent. Shorter ones show a hint instead. */
export const MIN_PLACE_QUERY = 2;
const DEBOUNCE_MS = 300;

/** What {@link usePlaceSearch} returns. */
export interface PlaceSearch {
  query: string;
  setQuery: (text: string) => void;
  /**
   * - `idle`: nothing worth searching for yet.
   * - `searching`: waiting for the pause, or for the answer.
   * - `done`: `places` is the answer to `query`. It may be empty.
   * - `failed`: the search did not go through; `error` says why.
   */
  status: 'idle' | 'searching' | 'done' | 'failed';
  places: readonly Place[];
  error: string | null;
  /** Searches for the current query again, straight away. */
  retry: () => void;
  /** Empties the query and the results. */
  clear: () => void;
}

interface Result {
  /** The query this result answers. A result for another query is stale and not shown. */
  query: string;
  places: readonly Place[];
  error: string | null;
}

const NO_PLACES: readonly Place[] = Object.freeze([]);

/** Place search as you type. */
export function usePlaceSearch(): PlaceSearch {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** A retry skips the typing pause. */
  const immediate = useRef(false);

  const wanted = query.trim();
  const searchable = wanted.length >= MIN_PLACE_QUERY;

  useEffect(() => {
    if (!searchable) return undefined;
    const controller = new AbortController();
    const delay = immediate.current ? 0 : DEBOUNCE_MS;
    immediate.current = false;
    const timer = setTimeout(() => {
      searchPlaces(wanted, { signal: controller.signal })
        .then((places) => {
          if (!controller.signal.aborted) setResult({ query: wanted, places, error: null });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (isWeatherError(error) && error.code === 'aborted') return;
          setResult({
            query: wanted,
            places: NO_PLACES,
            error: 'Place search is not available right now. Check your connection and try again.',
          });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, searchable, attempt]);

  const current = searchable && result !== null && result.query === wanted ? result : null;

  return {
    query,
    setQuery,
    status: !searchable
      ? 'idle'
      : current === null
        ? 'searching'
        : current.error !== null
          ? 'failed'
          : 'done',
    places: current?.places ?? NO_PLACES,
    error: current?.error ?? null,
    retry: () => {
      immediate.current = true;
      setResult(null);
      setAttempt((count) => count + 1);
    },
    clear: () => {
      setQuery('');
      setResult(null);
    },
  };
}
