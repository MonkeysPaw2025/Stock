import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';

import { analyzeColorQuiz, dayKey, formatDaysAgo, paletteFor } from '@/engine';
import {
  AiConsentSheet,
  AiNotice,
  FeatureLead,
  PhotoSlot,
  pressOpacity,
  ServerFailureNotice,
  useAddPiece,
  useAiGate,
  useApiCall,
  useGoBack,
  usePhotoUpload,
  useToday,
} from '@/features/common';
import type { ColorAnalysisMode, PressState } from '@/features/common';
import { routes } from '@/routes';
import { api, haptic } from '@/services';
import type { ColorAnalysis, ColorProfile, Garment } from '@/shared/domain';
import { COLOR_SEASON_LABELS } from '@/shared/taxonomy';
import { isStoreValidationError, useProfileStore, useWardrobeStore } from '@/state';
import { createThemedStyles, HIT_TARGET } from '@/theme';
import {
  Button,
  Divider,
  Icon,
  ListRow,
  Row,
  Screen,
  ScreenHeader,
  Sheet,
  Text,
  useConfirm,
  useToast,
} from '@/ui';
import type { IconName } from '@/ui';

import {
  answerCurrent,
  currentAnswer,
  currentQuestion,
  EMPTY_QUIZ,
  isLastQuestion,
  isQuizComplete,
  nextQuestion,
  previousQuestion,
  quizProgress,
  toColorProfile,
} from './colorLogic';
import type { QuizState } from './colorLogic';
import { QuizView } from './QuizView';
import { ResultView } from './ResultView';
import { PaletteBand } from './Swatches';

/** Props for {@link ColorAnalysisScreen}. */
export interface ColorAnalysisScreenProps {
  /** Opens straight into the quiz or the photo path. `null` starts at the overview. */
  initialMode: ColorAnalysisMode | null;
}

/** What is on screen: the overview (or the saved result), the quiz, the photo path, or a fresh result. */
type ColorView = 'home' | 'quiz' | 'photo' | 'result';

interface Draft {
  analysis: ColorAnalysis;
  source: ColorProfile['source'];
}

/** One palette per family, to show what the analysis ends in. */
const INTRO_BANDS = (['light_spring', 'true_summer', 'true_autumn', 'deep_winter'] as const).map((season) =>
  paletteFor(season).palette.slice(2, 10),
);

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xl, paddingTop: theme.spacing.xs },
    intro: { gap: theme.spacing.xxl },
    bands: { gap: theme.spacing.sm },
    ways: { gap: theme.spacing.md },
    way: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
      minHeight: HIT_TARGET + 28,
      padding: theme.spacing.lg,
      borderRadius: theme.radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: theme.colors.border,
      backgroundColor: theme.colors.surface,
    },
    medallion: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    wayText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    wayStatus: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.xs,
      paddingTop: theme.spacing.xxs,
    },
    photo: { gap: theme.spacing.lg },
    privacy: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: theme.spacing.md,
      padding: theme.spacing.md + 2,
      borderRadius: theme.radius.md,
      backgroundColor: theme.colors.surfaceAlt,
    },
    privacyText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    footer: { gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
    remove: { alignItems: 'center' },
  }),
);

/** When a stored analysis was done, as "3 days ago". `null` when its timestamp cannot be read. */
function analyzedAgo(colorProfile: ColorProfile, today: string): string | null {
  const when = new Date(colorProfile.analyzedAt);
  if (Number.isNaN(when.getTime())) return null;
  try {
    return formatDaysAgo(dayKey(when), today);
  } catch {
    return null;
  }
}

function Way({
  icon,
  title,
  body,
  status,
  onPress,
  testID,
}: {
  icon: IconName;
  title: string;
  body: string;
  /** A quiet line under the text: why this way is not ready right now. */
  status?: string | null;
  onPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, body, status].filter(Boolean).join('. ')}
      onPress={onPress}
      style={(state: PressState) => [styles.way, { opacity: pressOpacity(state) }]}
      testID={testID}
    >
      <View style={styles.medallion}>
        <Icon name={icon} size={22} />
      </View>
      <View style={styles.wayText}>
        <Text variant="subheading">{title}</Text>
        <Text variant="caption" tone="muted">
          {body}
        </Text>
        {status ? (
          <View style={styles.wayStatus}>
            <Icon name="information-circle-outline" size={14} tone="muted" />
            <Text variant="caption" tone="muted" testID={`${testID}-status`}>
              {status}
            </Text>
          </View>
        ) : null}
      </View>
      <Icon name="chevron-forward" size={18} tone="faint" />
    </Pressable>
  );
}

/**
 * Colour analysis: find the user's colour season, see what it means, and keep it on the profile.
 *
 * Two ways in. The quiz is six questions answered on the device and is always available. The
 * photo path sends one selfie to the AI server; it needs a server, Pro where Pro gates AI, and
 * the user's agreement, and the screen says which of those is missing and how to fix it. Either
 * way the result is the same view: the season, the palette and the colours to avoid by name,
 * and the user's own wardrobe set against it. Nothing is stored until "Save to my profile"; a
 * saved result can be redone or removed.
 */
export function ColorAnalysisScreen({ initialMode }: ColorAnalysisScreenProps) {
  const styles = useStyles();
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const goBack = useGoBack('colorAnalysis');
  const addPiece = useAddPiece();
  const today = useToday();
  const ai = useAiGate();
  const saved = useProfileStore((state) => state.profile.colorProfile);
  const garments = useWardrobeStore((state) => state.garments);
  const scrollRef = useRef<ScrollViewInstance>(null);

  const initialView: ColorView = initialMode ?? 'home';
  const [view, setView] = useState<ColorView>(initialView);
  const [quiz, setQuiz] = useState<QuizState>(EMPTY_QUIZ);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [redoOpen, setRedoOpen] = useState(false);

  const upload = usePhotoUpload();
  const analyze = useApiCall(api.colorAnalysis);

  const toTop = (): void => scrollRef.current?.scrollTo({ y: 0, animated: false });
  const show = (next: ColorView): void => {
    setView(next);
    toTop();
  };

  const startQuiz = (): void => {
    setQuiz(EMPTY_QUIZ);
    show('quiz');
  };
  const startPhoto = (): void => show('photo');

  const finishQuiz = (): void => {
    if (!isQuizComplete(quiz)) return;
    setDraft({ analysis: analyzeColorQuiz(quiz.answers), source: 'quiz' });
    show('result');
  };

  const takeResult = (analysis: ColorAnalysis | null): void => {
    if (analysis === null) return;
    setDraft({ analysis, source: 'ai' });
    show('result');
  };

  const readPhoto = (): void => {
    const photo = upload.photo;
    if (photo === null) return;
    ai.request(() => void analyze.run({ image: photo.payload }).then(takeResult));
  };
  const readPhotoAgain = (): void => {
    ai.request(() => void analyze.retry().then(takeResult));
  };

  const save = (): void => {
    if (draft === null) return;
    try {
      useProfileStore
        .getState()
        .setColorProfile(toColorProfile(draft.analysis, draft.source, new Date().toISOString()));
    } catch (error) {
      toast.show({
        message: isStoreValidationError(error) ? error.message : 'That could not be saved.',
        tone: 'danger',
      });
      return;
    }
    haptic('success', useProfileStore.getState().settings.haptics);
    toast.show({
      message: `${COLOR_SEASON_LABELS[draft.analysis.season]} saved to your profile`,
      tone: 'success',
    });
    setDraft(null);
    // The selfie has done its job: it is not kept past the result it produced.
    upload.clear();
    analyze.reset();
    show('home');
  };

  const remove = async (): Promise<void> => {
    if (saved === null) return;
    const confirmed = await confirm({
      title: 'Remove your colour season?',
      message:
        'Your palette comes off your profile, and outfit picks stop leaning towards it. You can do the analysis again at any time.',
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!confirmed) return;
    const previous = saved;
    useProfileStore.getState().setColorProfile(null);
    toTop();
    toast.show({
      message: 'Colour season removed',
      action: { label: 'Undo', onPress: () => useProfileStore.getState().setColorProfile(previous) },
    });
  };

  const back = (): void => {
    // A fresh result leads back to what produced it, with the answers or the photo still there.
    if (view === 'result' && draft !== null) {
      show(draft.source === 'quiz' ? 'quiz' : 'photo');
      return;
    }
    if (view !== 'home' && view !== initialView) {
      show('home');
      return;
    }
    goBack();
  };

  const openPiece = (garment: Garment): void => router.push(routes.garment(garment.id));

  // --- What is on screen ------------------------------------------------------------------------

  let title: string;
  let subtitle: string | undefined;
  let body: ReactNode;
  let footer: ReactNode = undefined;

  if (view === 'quiz') {
    const question = currentQuestion(quiz);
    const answer = currentAnswer(quiz);
    const last = isLastQuestion(quiz);
    title = 'Colour quiz';
    subtitle = 'Six questions, answered on this device.';
    body = question ? (
      <QuizView
        question={question}
        answer={answer}
        progress={quizProgress(quiz)}
        onAnswer={(optionId) => setQuiz((current) => answerCurrent(current, optionId))}
      />
    ) : null;
    footer = (
      <Row gap="sm">
        {quiz.index > 0 ? (
          <Button
            label="Back"
            variant="secondary"
            onPress={() => {
              setQuiz((current) => previousQuestion(current));
              toTop();
            }}
            style={styles.grow}
            accessibilityLabel="Back to the previous question"
            testID="color-quiz-back"
          />
        ) : null}
        <Button
          label={last ? 'See my colours' : 'Next'}
          trailingIcon={last ? undefined : 'arrow-forward'}
          disabled={answer === null}
          onPress={() => {
            if (last) finishQuiz();
            else {
              setQuiz((current) => nextQuestion(current));
              toTop();
            }
          }}
          style={styles.grow}
          testID="color-quiz-next"
        />
      </Row>
    );
  } else if (view === 'photo') {
    title = 'Colours from a photo';
    subtitle = 'The AI stylist reads your colouring from one selfie.';
    const blocked = !ai.ready && upload.photo === null;
    body = (
      <View style={styles.photo} testID="color-photo-view">
        {blocked ? (
          <FeatureLead
            icon="camera-outline"
            title="What you get"
            body="Your undertone, depth and contrast read from the photo, the season they point to, and its palette."
            testID="color-photo-lead"
          />
        ) : null}
        <AiNotice
          gate={ai}
          hostConsentSheet={false}
          fallback="The quiz gives you a season on this device, with nothing sent."
          testID="color-ai-notice"
        />
        {blocked ? null : (
          <>
            <View style={styles.privacy} testID="color-photo-privacy">
              <Icon name="lock-closed-outline" size={18} tone="muted" />
              <View style={styles.privacyText}>
                <Text variant="bodyStrong">Where your photo goes</Text>
                <Text variant="caption" tone="muted">
                  It is sent to the AI server for this one reading. Stock does not store it: not on this
                  device, not in your wardrobe, not in a backup.
                </Text>
              </View>
            </View>
            <PhotoSlot
              upload={upload}
              title="A photo of your face"
              hint="Daylight, no filter, hair and eyes showing."
              photoLabel="your selfie"
              height={340}
              icon="happy-outline"
              workingLabel={analyze.isRunning ? 'Reading your colouring' : null}
              locked={analyze.isRunning}
              sheetTitle="A selfie for your colours"
              sheetDescription="Sent to the AI server for this reading only. The app does not store it."
              onChanged={() => {
                analyze.reset();
                toTop();
              }}
              testID="color-photo"
            />
            {analyze.status === 'failed' ? (
              <ServerFailureNotice
                failure={analyze.error}
                onRetry={readPhotoAgain}
                onNewPhoto={upload.ask}
                testID="color-failure"
              />
            ) : null}
          </>
        )}
      </View>
    );
    if (blocked) {
      footer = (
        <Button
          label="Take the quiz instead"
          icon="list-outline"
          fullWidth
          onPress={startQuiz}
          testID="color-use-quiz"
        />
      );
    } else if (upload.photo !== null) {
      footer = analyze.isRunning ? (
        <Button
          label="Cancel"
          variant="secondary"
          fullWidth
          onPress={analyze.cancel}
          testID="color-photo-cancel"
        />
      ) : analyze.status === 'failed' && analyze.error.needsNewInput ? (
        <Button
          label="Choose another photo"
          icon="camera-outline"
          fullWidth
          onPress={upload.ask}
          testID="color-rephoto"
        />
      ) : (
        <Button
          label="Find my colours"
          icon="sparkles-outline"
          fullWidth
          disabled={upload.busy}
          onPress={readPhoto}
          testID="color-photo-send"
        />
      );
    }
  } else if (view === 'result' && draft !== null) {
    title = 'Your colours';
    subtitle = undefined;
    body = (
      <ResultView
        analysis={draft.analysis}
        source={draft.source}
        saved={null}
        garments={garments}
        onOpenPiece={openPiece}
        onAddPiece={addPiece}
      />
    );
    footer = (
      <View style={styles.footer}>
        {saved ? (
          <Text variant="caption" tone="muted" align="center" testID="color-replace-note">
            {`Saving replaces ${COLOR_SEASON_LABELS[saved.season]} on your profile.`}
          </Text>
        ) : null}
        <Button label="Save to my profile" fullWidth onPress={save} testID="color-save" />
        <Button
          label={draft.source === 'quiz' ? 'Change my answers' : 'Use another photo'}
          variant="ghost"
          size="sm"
          fullWidth
          onPress={back}
          testID="color-result-redo"
        />
      </View>
    );
  } else if (saved !== null) {
    title = 'Your colours';
    subtitle = undefined;
    body = (
      <>
        <ResultView
          analysis={saved}
          source={saved.source}
          saved={{ when: analyzedAgo(saved, today) }}
          garments={garments}
          onOpenPiece={openPiece}
          onAddPiece={addPiece}
        />
        <View style={styles.remove}>
          <Button
            label="Remove from my profile"
            variant="ghost"
            size="sm"
            onPress={() => void remove()}
            testID="color-remove"
          />
        </View>
      </>
    );
    footer = (
      <Button
        label="Do the analysis again"
        variant="secondary"
        icon="refresh"
        fullWidth
        onPress={() => setRedoOpen(true)}
        testID="color-redo"
      />
    );
  } else {
    title = 'Find your colours';
    subtitle = undefined;
    body = (
      <View style={styles.intro} testID="color-intro">
        <View style={styles.bands}>
          {INTRO_BANDS.map((band, index) => (
            <PaletteBand key={index} colors={band} height={18} />
          ))}
        </View>
        <Text variant="body" tone="muted">
          Your colour season is the family of colours that sits well with your skin, hair and eyes. You get a
          palette to wear near your face, the colours to keep away from it, and a look at how your own pieces
          measure up.
        </Text>
        <View style={styles.ways}>
          <Way
            icon="list-outline"
            title="Answer six questions"
            body="About two minutes. Worked out on this device, nothing is sent."
            onPress={startQuiz}
            testID="color-start-quiz"
          />
          <Way
            icon="camera-outline"
            title="Use a selfie"
            body="The AI stylist reads your colouring from one photo."
            status={ai.notice?.title ?? null}
            onPress={startPhoto}
            testID="color-start-photo"
          />
        </View>
      </View>
    );
  }

  return (
    <>
      <Screen
        scroll
        scrollRef={scrollRef}
        contentStyle={styles.content}
        header={
          <ScreenHeader
            title={title}
            subtitle={subtitle}
            size="compact"
            onBack={back}
            // Inside the quiz or the photo path this steps back to the overview; from there it closes.
            closes={!(view === 'result' && draft !== null) && (view === 'home' || view === initialView)}
            testID="color-header"
          />
        }
        footer={footer}
        testID="color-screen"
      >
        {body}
      </Screen>
      <Sheet
        visible={redoOpen}
        onClose={() => setRedoOpen(false)}
        title="Do it again"
        description="Your saved season stays until you save a new one."
        testID="color-redo-sheet"
      >
        <ListRow
          title="Answer the six questions"
          subtitle="On this device, nothing is sent"
          icon="list-outline"
          onPress={() => {
            setRedoOpen(false);
            startQuiz();
          }}
          testID="color-redo-quiz"
        />
        <Divider inset={50} />
        <ListRow
          title="Use a selfie"
          subtitle={ai.notice?.title ?? 'Read by the AI stylist'}
          icon="camera-outline"
          onPress={() => {
            setRedoOpen(false);
            startPhoto();
          }}
          testID="color-redo-photo"
        />
      </Sheet>
      <AiConsentSheet {...ai.consentSheet} />
    </>
  );
}
