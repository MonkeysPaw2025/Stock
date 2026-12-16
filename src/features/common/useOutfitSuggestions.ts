/**
 * Outfit suggestions for a day and an occasion: picked on the device straight away, and from the
 * AI server only when the user asks for that.
 *
 *   const context = useOutfitContext(date, occasion);
 *   const picks = useOutfitSuggestions({ context, mustIncludeIds });
 *   picks.suggestions.map((s) => <SuggestionCard key={s.key} suggestion={s} context={context} />)
 *   <Button label="Show different ones" onPress={() => picks.showDifferent()} />
 *   <Button label="Ask the AI stylist" onPress={() => ai.request(picks.server.ask)} />
 */
import { useMemo, useState } from 'react';

import { DAILY_OUTFIT_COUNT } from '@/config';
import { diagnoseWardrobe } from '@/engine';
import type { WardrobeDiagnosis } from '@/engine';
import { api } from '@/services';
import type { GenerateOutfitsRequest, GenerateOutfitsResponse } from '@/shared/api';
import type { OutfitContext, WearLog } from '@/shared/domain';
import { useProfileStore, useWardrobeStore } from '@/state';

import { apiFailure } from './aiAvailability';
import type { ApiFailure } from './aiAvailability';
import {
  buildGenerateRequest,
  engineSuggestionPage,
  nextSuggestionPage,
  toSuggestions,
  unavailableMustIncludeIds,
} from './suggestions';
import type {
  OutfitSuggestion,
  ShowDifferentResult,
  SuggestionPageInput,
  SuggestionSource,
} from './suggestions';
import { getAiAvailability } from './useAi';
import { useApiCall } from './useApiCall';
import { getToday } from './useDayContext';

/** Options for {@link useOutfitSuggestions}. */
export interface UseOutfitSuggestionsOptions {
  /** The day, occasion and weather to dress for: `useOutfitContext(date, occasion)`. */
  context: OutfitContext;
  /** Outfits per page. Defaults to `DAILY_OUTFIT_COUNT`. The server is asked for at most 6. */
  count?: number;
  /** Pieces every outfit must contain ("style this piece"). */
  mustIncludeIds?: readonly string[];
  /** Turn generation off while the screen is not ready for it. Defaults to `true`. */
  enabled?: boolean;
}

/** Why the server cannot be asked for this particular request, apart from AI availability. */
export type ServerAskBlock =
  /** Fewer than two pieces are available to send. */
  | 'too_few_pieces'
  /** A required piece is in the laundry or archived, and the server only styles available pieces. */
  | 'piece_unavailable';

/** The server half of {@link OutfitSuggestions}. */
export interface ServerSuggestions {
  /** `idle` until the user asks; `done` only when at least one outfit survived validation. */
  status: 'idle' | 'running' | 'failed' | 'done';
  /** Set when `status` is `failed`. `error.retryable` says whether "try again" makes sense. */
  error: ApiFailure | null;
  /** Why this request cannot be sent, or `null` when it can. Check before offering the button. */
  blocked: ServerAskBlock | null;
  /**
   * The explicit opt-in: sends the wardrobe summary and the context to the server. Does nothing
   * (and returns `false`) when AI is not available or the request is blocked, so wrap it in
   * `gate.request(...)` to lead the user through what is missing.
   */
  ask: () => boolean;
  /** Sends the same request again after a failure. */
  retry: () => void;
  /** Stops waiting for the server. */
  cancel: () => void;
  /** Leaves the server's outfits (or its error) and goes back to the ones picked on the device. */
  dismiss: () => void;
  /** How many of the server's outfits were left out because they did not match the wardrobe. */
  droppedCount: number;
}

/** What {@link useOutfitSuggestions} returns. */
export interface OutfitSuggestions {
  /** The outfits to show: the server's once it has answered, otherwise the device's. May be empty. */
  suggestions: readonly OutfitSuggestion[];
  /** Where `suggestions` came from. Each suggestion also carries its own `source`. */
  source: SuggestionSource;
  /** The device's own outfits for the current page, whatever `suggestions` is showing. */
  engineSuggestions: readonly OutfitSuggestion[];
  /** Why there may be nothing: `missing` says what the wardrobe lacks, `hints` what would improve the day. */
  diagnosis: WardrobeDiagnosis;
  /** 0 for the day's first outfits, one more for each page of different ones. */
  round: number;
  /**
   * Shows outfits that were not shown yet (from the device). Returns what happened, so the
   * caller can say so: see `SHOW_DIFFERENT_MESSAGES`.
   */
  showDifferent: () => ShowDifferentResult;
  /** Back to the day's first outfits, using the wear history as it is now. */
  startOver: () => void;
  server: ServerSuggestions;
}

interface Session {
  /** What the session was started for. A different signature starts a new one. */
  signature: string;
  round: number;
  shownItemSets: string[][];
  /**
   * Wear history as it was when the session started. Logging a wear changes what the engine
   * would pick next; without this, tapping "wear today" on a card would reshuffle the list
   * under the user's finger.
   */
  wearLogs: readonly WearLog[];
  /** Whether the server's answer (or error) is what the user is looking at. */
  serverActive: boolean;
}

const EMPTY_IDS: readonly string[] = Object.freeze([]);

const NO_ANSWER = apiFailure('unusable_answer', 'The AI stylist had no outfits for this.');
const NO_MATCH = apiFailure(
  'unusable_answer',
  'The AI stylist suggested pieces that are not in your wardrobe, so none of it is shown.',
);

/**
 * Suggestions for a context.
 *
 * - **On the device first.** The engine's outfits are there on the first render and work
 *   offline. The seed is the day and the occasion, so every screen shows the same picks for the
 *   same day, and they change the next day.
 * - **Different ones.** `showDifferent()` moves to the next page and never repeats an outfit
 *   until all have been shown.
 * - **The server only on request.** `server.ask()` is the opt-in. Its outfits are checked
 *   against the wardrobe (unknown pieces or fewer than two pieces: dropped, never repaired) and
 *   scored by the engine like any other. If none survive, the state is `failed` and nothing
 *   invented is shown.
 * - Changing the day, the occasion, the required pieces or the count starts over.
 */
export function useOutfitSuggestions(options: UseOutfitSuggestionsOptions): OutfitSuggestions {
  const { context, enabled = true } = options;
  const count = Math.max(1, Math.round(options.count ?? DAILY_OUTFIT_COUNT));
  const garments = useWardrobeStore((state) => state.garments);
  const liveWearLogs = useWardrobeStore((state) => state.wearLogs);
  const profile = useProfileStore((state) => state.profile);

  // Callers usually pass a fresh array each render; key it by content so memos hold.
  const mustKey = JSON.stringify(options.mustIncludeIds ?? EMPTY_IDS);
  const mustIncludeIds = useMemo((): readonly string[] => JSON.parse(mustKey) as string[], [mustKey]);

  const signature = `${context.date}|${context.occasion}|${count}|${mustKey}`;
  const [stored, setStored] = useState<Session>(() => ({
    signature,
    round: 0,
    shownItemSets: [],
    wearLogs: liveWearLogs,
    serverActive: false,
  }));
  let session = stored;
  if (stored.signature !== signature) {
    session = { signature, round: 0, shownItemSets: [], wearLogs: liveWearLogs, serverActive: false };
    setStored(session);
  }

  const pageInput = useMemo(
    (): SuggestionPageInput => ({
      garments,
      context,
      profile,
      wearLogs: session.wearLogs,
      count,
      mustIncludeIds,
      round: session.round,
      shownItemSets: session.shownItemSets,
    }),
    [
      garments,
      context,
      profile,
      session.wearLogs,
      count,
      mustIncludeIds,
      session.round,
      session.shownItemSets,
    ],
  );
  const engineSuggestions = useMemo(
    (): OutfitSuggestion[] => (enabled ? engineSuggestionPage(pageInput) : []),
    [enabled, pageInput],
  );
  const diagnosis = useMemo(() => diagnoseWardrobe(garments, context), [garments, context]);

  // --- The server, on request -------------------------------------------------------------------

  const call = useApiCall<GenerateOutfitsRequest, GenerateOutfitsResponse>(api.generateOutfits);

  const buildRequest = (shown: readonly OutfitSuggestion[]): GenerateOutfitsRequest | null =>
    buildGenerateRequest({
      garments,
      wearLogs: liveWearLogs,
      profile,
      context,
      today: getToday(),
      count,
      mustIncludeIds,
      shownItemSets: [...session.shownItemSets, ...shown.map((entry) => entry.itemIds)],
    });

  const probe = useMemo(
    () =>
      buildGenerateRequest({
        garments,
        wearLogs: EMPTY_LOGS,
        profile: null,
        context,
        today: context.date,
        count: 1,
        mustIncludeIds,
      }),
    [garments, context, mustIncludeIds],
  );
  const blocked: ServerAskBlock | null =
    probe === null
      ? 'too_few_pieces'
      : unavailableMustIncludeIds(mustIncludeIds, probe).length > 0
        ? 'piece_unavailable'
        : null;

  const answer = session.serverActive && call.status === 'done' ? call.data : null;
  const validated = useMemo(
    () =>
      answer === null ? null : toSuggestions(answer.outfits, { garments, context, profile, source: 'ai' }),
    [answer, garments, context, profile],
  );

  let serverStatus: ServerSuggestions['status'] = 'idle';
  let serverError: ApiFailure | null = null;
  if (session.serverActive) {
    if (call.status === 'running') serverStatus = 'running';
    else if (call.status === 'failed') {
      serverStatus = 'failed';
      serverError = call.error;
    } else if (validated !== null) {
      if (validated.suggestions.length > 0) serverStatus = 'done';
      else {
        serverStatus = 'failed';
        serverError = answer !== null && answer.outfits.length === 0 ? NO_ANSWER : NO_MATCH;
      }
    }
  }

  const showingServer = serverStatus === 'done' && validated !== null;
  const suggestions = showingServer ? validated.suggestions : engineSuggestions;

  const send = (): boolean => {
    if (!enabled || blocked !== null) return false;
    if (getAiAvailability().status !== 'ready') return false;
    const request = buildRequest(suggestions);
    if (request === null) return false;
    setStored({ ...session, serverActive: true });
    void call.run(request);
    return true;
  };

  return {
    suggestions,
    source: showingServer ? 'ai' : 'engine',
    engineSuggestions,
    diagnosis,
    round: session.round,
    showDifferent: () => {
      if (!enabled) return 'nothing_else';
      const next = nextSuggestionPage(pageInput, suggestions);
      if (call.status === 'running') call.cancel();
      setStored({
        ...session,
        round: next.round,
        shownItemSets: next.shownItemSets,
        serverActive: false,
      });
      return next.result;
    },
    startOver: () => {
      if (call.status === 'running') call.cancel();
      setStored({ signature, round: 0, shownItemSets: [], wearLogs: liveWearLogs, serverActive: false });
    },
    server: {
      status: serverStatus,
      error: serverError,
      blocked,
      ask: send,
      retry: () => {
        send();
      },
      cancel: () => {
        call.cancel();
        setStored({ ...session, serverActive: false });
      },
      dismiss: () => {
        if (call.status === 'running') call.cancel();
        setStored({ ...session, serverActive: false });
      },
      droppedCount: validated?.dropped.length ?? 0,
    },
  };
}

const EMPTY_LOGS: readonly WearLog[] = Object.freeze([]);

/** Words for a {@link ServerAskBlock}, to show instead of the "ask" button. */
export const SERVER_ASK_BLOCK_MESSAGES: Record<ServerAskBlock, string> = {
  too_few_pieces: 'The AI stylist needs at least two pieces that are not in the laundry.',
  piece_unavailable: 'The AI stylist only works with pieces that are not in the laundry or archived.',
};
