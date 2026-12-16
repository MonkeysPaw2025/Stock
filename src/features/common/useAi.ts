/**
 * The app-wide answer to "can this feature use the AI server right now?", and the actions that
 * fix it when it cannot.
 *
 *   const ai = useAiGate();
 *   <AiNotice gate={ai} />                                  // explains and offers the fix; hosts the consent sheet
 *   <Button label="Ask the stylist" onPress={() => ai.request(() => call.run(request))} />
 *
 * `request` is the only thing a button needs: it runs the callback when AI is ready, asks for
 * consent first when that is what is missing (and continues once the user agrees), and otherwise
 * takes the user to whatever fixes the reason.
 */
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';

import { PRO_GATES_AI } from '@/config';
import { routes } from '@/routes';
import { useProfileStore, useSessionStore } from '@/state';
import { useToast } from '@/ui';

import { describeAiAvailability, resolveAiAvailability } from './aiAvailability';
import type { AiAvailability, AiNoticeContent, AiUnavailableReason } from './aiAvailability';

/** Options shared by the availability hooks. */
export interface AiOptions {
  /**
   * Whether the feature needs the model. Defaults to `true`. Pass `false` only for background
   * removal, which the server can do without model credentials.
   */
  needsModel?: boolean;
}

/** The availability right now, outside React (event handlers, guards). */
export function getAiAvailability(options: AiOptions = {}): AiAvailability {
  const { isPro, settings } = useProfileStore.getState();
  return resolveAiAvailability({
    serverStatus: useSessionStore.getState().apiStatus,
    isPro,
    consent: settings.aiConsent,
    proGatesAi: PRO_GATES_AI,
    needsModel: options.needsModel,
  });
}

/**
 * The shared availability state: `{ status: 'ready' }` or `{ status: 'unavailable', reason }`.
 * The object is one of six constants, so it is stable between renders.
 */
export function useAiAvailability(options: AiOptions = {}): AiAvailability {
  const serverStatus = useSessionStore((state) => state.apiStatus);
  const isPro = useProfileStore((state) => state.isPro);
  const consent = useProfileStore((state) => state.settings.aiConsent);
  return resolveAiAvailability({
    serverStatus,
    isPro,
    consent,
    proGatesAi: PRO_GATES_AI,
    needsModel: options.needsModel,
  });
}

/** Props the consent sheet takes from a gate. Spread them: `<AiConsentSheet {...gate.consentSheet} />`. */
export interface AiGateConsentSheet {
  visible: boolean;
  onClose: () => void;
  onAccept: () => void;
}

/** What {@link useAiGate} returns. */
export interface AiGate {
  availability: AiAvailability;
  /** Shorthand for `availability.status === 'ready'`. */
  ready: boolean;
  /** Why it is not ready, or `null`. */
  reason: AiUnavailableReason | null;
  /** The words and the fix for the reason, or `null` when ready. */
  notice: AiNoticeContent | null;
  /** True while "try again" is checking the server. */
  checking: boolean;
  /**
   * Does what fixes the current reason: opens the settings or the paywall, shows the consent
   * sheet, or checks the server again. Does nothing when ready.
   */
  fix: () => void;
  /**
   * Runs `run` if AI is ready. If only consent is missing, shows the consent sheet and runs it
   * once the user agrees. For any other reason, applies the fix and does not run it.
   *
   * @param forFeature Judge this one call by other needs than the gate's own, for a screen whose
   * gate is about the model but which also has a model-free action (background removal):
   * `gate.request(start, { needsModel: false })`. Consent is then asked for even when the
   * server has no model.
   * @returns `true` when `run` was called straight away.
   */
  request: (run: () => void, forFeature?: AiOptions) => boolean;
  /**
   * State of the consent sheet. `AiNotice` renders the sheet for the gate it is given. A screen
   * that shows no notice renders `<AiConsentSheet {...gate.consentSheet} />` itself. Render one
   * or the other, not both.
   */
  consentSheet: AiGateConsentSheet;
}

/**
 * Availability plus the actions around it. One gate per screen is enough; pass it to
 * `AiNotice` and use `request` on every button that calls the server.
 */
export function useAiGate(options: AiOptions = {}): AiGate {
  const router = useRouter();
  const toast = useToast();
  const availability = useAiAvailability(options);
  const notice = describeAiAvailability(availability);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [checking, setChecking] = useState(false);
  /** What to run once the user agrees, and what it needs. Cleared when the sheet closes without an answer. */
  const pending = useRef<{ run: () => void; needs: AiOptions } | null>(null);

  const openConsent = (run: (() => void) | null, needs: AiOptions = options): void => {
    pending.current = run === null ? null : { run, needs };
    setSheetVisible(true);
  };

  const applyFix = (content: AiNoticeContent | null, needs: AiOptions): void => {
    if (content === null) return;
    switch (content.fix) {
      case 'settings':
        router.push(routes.settings('ai'));
        return;
      case 'paywall':
        router.push(routes.paywall('ai'));
        return;
      case 'consent':
        openConsent(null);
        return;
      case 'retry':
        if (checking) return;
        setChecking(true);
        void useSessionStore
          .getState()
          .checkApi()
          .then(() => {
            const after = describeAiAvailability(getAiAvailability(needs));
            // Still down: say so, or the button looks like it did nothing.
            if (after !== null && after.fix === 'retry')
              toast.show({ message: `${after.title}.`, tone: 'danger' });
          })
          .finally(() => setChecking(false));
        return;
    }
  };

  const fix = (): void => applyFix(notice, options);

  const request = (run: () => void, forFeature?: AiOptions): boolean => {
    const needs = forFeature === undefined ? options : { ...options, ...forFeature };
    const current = forFeature === undefined ? availability : getAiAvailability(needs);
    if (current.status === 'ready') {
      run();
      return true;
    }
    if (current.reason === 'no_consent') openConsent(run, needs);
    else applyFix(describeAiAvailability(current), needs);
    return false;
  };

  return {
    availability,
    ready: availability.status === 'ready',
    reason: availability.status === 'ready' ? null : availability.reason,
    notice,
    checking,
    fix,
    request,
    consentSheet: {
      visible: sheetVisible,
      onClose: () => {
        pending.current = null;
        setSheetVisible(false);
      },
      onAccept: () => {
        const waiting = pending.current;
        pending.current = null;
        setSheetVisible(false);
        // The sheet has stored the answer by now. Anything else still missing stops the run.
        if (waiting !== null && getAiAvailability(waiting.needs).status === 'ready') waiting.run();
      },
    },
  };
}
