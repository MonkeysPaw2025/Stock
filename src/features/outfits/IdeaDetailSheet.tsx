import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { formatDayShort, sortBySlot } from '@/engine';
import {
  canSaveOutfit,
  occasionLabel,
  ScoreBreakdown,
  useOutfitActions,
  useSavedOutfit,
  useToday,
  useWornOn,
} from '@/features/common';
import { routes } from '@/routes';
import type { OutfitContext } from '@/shared/domain';
import { useOutfitGarments } from '@/state';
import { createThemedStyles } from '@/theme';
import { Button, Card, Divider, ListRow, Sheet, Text } from '@/ui';

import { toActionable } from './IdeaCard';
import { PieceRow } from './PieceRow';
import { sourceLine } from './shownOutfit';
import type { ShownOutfit } from './shownOutfit';

/** Props for {@link IdeaDetailSheet}. */
export interface IdeaDetailSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The outfit to show. Keep passing the last one while the sheet closes. */
  outfit: ShownOutfit | null;
  context: Pick<OutfitContext, 'date' | 'occasion'>;
  /** Swap this piece: the screen closes this sheet and opens the alternatives. */
  onSwapPiece: (pieceId: string) => void;
  onEdit: () => void;
  /** Log it for an earlier day: the screen closes this sheet and asks which. */
  onWearEarlier: () => void;
}

const NO_IDS: readonly string[] = Object.freeze([]);

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xl },
    section: { gap: theme.spacing.md },
    pieces: { gap: theme.spacing.xs },
    piece: { paddingVertical: theme.spacing.xs },
    group: { paddingVertical: theme.spacing.xs },
    footer: { gap: theme.spacing.sm },
    actions: { flexDirection: 'row', gap: theme.spacing.sm },
    grow: { flex: 1, minWidth: 0 },
  }),
);

/**
 * An outfit idea in detail: why it was suggested, how the score is made up, and its pieces, each
 * of which can be swapped or opened. Every action closes the sheet first, because the
 * confirmation is a toast and a toast is drawn under an open sheet.
 */
export function IdeaDetailSheet({
  visible,
  onClose,
  outfit,
  context,
  onSwapPiece,
  onEdit,
  onWearEarlier,
}: IdeaDetailSheetProps) {
  const styles = useStyles();
  const router = useRouter();
  const actions = useOutfitActions();
  const today = useToday();
  const itemIds = outfit?.itemIds ?? NO_IDS;
  const garments = sortBySlot(useOutfitGarments(outfit));
  const saved = useSavedOutfit(itemIds);
  const worn = useWornOn(itemIds, context.date);

  const savable = outfit !== null && canSaveOutfit(outfit.itemIds);
  const isFuture = context.date > today;
  const isPast = context.date < today;

  const lead = (): void => {
    if (outfit === null) return;
    onClose();
    const actionable = toActionable(outfit, context);
    if (isFuture) actions.plan(actionable, context.date, { occasion: context.occasion });
    else if (worn) actions.unwear(worn);
    else actions.wear(actionable, { occasion: context.occasion, date: context.date });
  };

  const save = (): void => {
    if (outfit === null) return;
    onClose();
    if (saved) router.push(routes.outfit(saved.id));
    else actions.save(toActionable(outfit, context), { occasion: context.occasion });
  };

  const leadLabel = isFuture
    ? `Plan for ${formatDayShort(context.date)}`
    : isPast
      ? worn
        ? `Logged for ${formatDayShort(context.date)}`
        : `Log for ${formatDayShort(context.date)}`
      : worn
        ? 'Worn today'
        : 'Wear today';

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={outfit?.name ?? 'Outfit'}
      description={outfit ? `${occasionLabel(context.occasion)} · ${sourceLine(outfit)}` : undefined}
      footer={
        <View style={styles.footer}>
          <View style={styles.actions}>
            <Button
              label={leadLabel}
              variant={worn && !isFuture ? 'secondary' : 'primary'}
              icon={isFuture ? 'calendar-outline' : 'checkmark'}
              disabled={isFuture && !savable}
              accessibilityHint={worn && !isFuture ? 'Removes it from the log' : undefined}
              onPress={lead}
              style={styles.grow}
              testID="generate-detail-lead"
            />
            <Button
              label={saved ? 'Open outfit' : 'Save outfit'}
              variant="secondary"
              icon={saved ? 'bookmark' : 'bookmark-outline'}
              disabled={!saved && !savable}
              onPress={save}
              style={styles.grow}
              testID="generate-detail-save"
            />
          </View>
          {outfit !== null && !savable && !saved ? (
            <Text variant="caption" tone="muted" testID="generate-detail-single">
              A single piece can be logged as worn. Saving and planning need at least two.
            </Text>
          ) : null}
        </View>
      }
      testID="generate-detail-sheet"
    >
      {outfit === null ? null : (
        <View style={styles.root}>
          {outfit.rationale ? (
            <Text variant="body" testID="generate-detail-rationale">
              {outfit.rationale}
            </Text>
          ) : null}
          <ScoreBreakdown score={outfit.score} testID="generate-detail-score" />
          <View style={styles.section}>
            <Text variant="subheading" accessibilityRole="header" aria-level={2}>
              Pieces
            </Text>
            <View style={styles.pieces}>
              {garments.map((garment, index) => (
                <View key={garment.id}>
                  {index > 0 ? <Divider /> : null}
                  <View style={styles.piece}>
                    <PieceRow
                      garment={garment}
                      accessibilityHint="Opens the piece"
                      onPress={() => {
                        onClose();
                        router.push(routes.garment(garment.id));
                      }}
                      trailing={
                        <Button
                          label="Swap"
                          variant="secondary"
                          size="sm"
                          accessibilityLabel={`Swap ${garment.name}`}
                          onPress={() => onSwapPiece(garment.id)}
                          testID={`generate-detail-swap-${garment.id}`}
                        />
                      }
                      testID={`generate-detail-piece-${garment.id}`}
                    />
                  </View>
                </View>
              ))}
            </View>
          </View>
          <Card padding="none" style={styles.group}>
            <ListRow
              title="Edit in the builder"
              subtitle="Add, remove or change any piece"
              icon="create-outline"
              onPress={onEdit}
              testID="generate-detail-edit"
            />
            <Divider inset="lg" />
            <ListRow
              title="Wore it on an earlier day"
              subtitle="Log it for one of the last few days"
              icon="time-outline"
              onPress={onWearEarlier}
              testID="generate-detail-wear-earlier"
            />
          </Card>
        </View>
      )}
    </Sheet>
  );
}
