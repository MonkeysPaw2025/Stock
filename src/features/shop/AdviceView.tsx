import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';

import { formatPieceCount, garmentSubtitle, PieceStrip, SourceNote } from '@/features/common';
import type { Garment } from '@/shared/domain';
import { createThemedStyles } from '@/theme';
import { Button, Card, Divider, GarmentImage, Icon, Section, Text } from '@/ui';

import { newOutfitsCaption, newOutfitsLabel, SHOP_VERDICTS } from './shopLogic';
import type { ShopAdvice } from './shopLogic';

/** Props for {@link AdviceView}. */
export interface AdviceViewProps {
  advice: ShopAdvice;
  /** The photo of the piece, when the advice started from one. */
  photoUri: string | null;
  /** Pieces in the wardrobe, for the words around the outfit count. */
  wardrobeSize: number;
  /** Opens the form with this piece's details, to correct them. */
  onCorrect: () => void;
  onOpenPiece: (garment: Garment) => void;
  testID?: string;
}

const THUMBNAIL = 64;

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.xl },
    hero: { gap: theme.spacing.lg },
    piece: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    photo: {
      width: THUMBNAIL,
      height: THUMBNAIL,
      borderRadius: theme.radius.md,
      overflow: 'hidden',
      backgroundColor: theme.colors.surfaceAlt,
    },
    photoImage: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
    pieceText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs },
    verdict: { gap: theme.spacing.sm },
    verdictRow: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm },
    reasons: { gap: theme.spacing.sm },
    reason: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm },
    bullet: {
      width: 5,
      height: 5,
      borderRadius: 2.5,
      // Centres the dot on the first line of body text (23 pt line).
      marginTop: 9,
      backgroundColor: theme.colors.textFaint,
    },
    reasonText: { flex: 1, minWidth: 0 },
    count: { gap: theme.spacing.xxs },
  }),
);

/**
 * Advice on a piece the user is thinking of buying: who judged it, what the piece is taken to
 * be (with a way to correct that), the verdict in two words, the headline and the reasons, how
 * many new outfits it would make (the device's count only), and the pieces from the wardrobe it
 * pairs with or would duplicate.
 */
export function AdviceView({
  advice,
  photoUri,
  wardrobeSize,
  onCorrect,
  onOpenPiece,
  testID = 'shop-advice',
}: AdviceViewProps) {
  const styles = useStyles();
  const verdict = SHOP_VERDICTS[advice.verdict];
  const { candidate } = advice;
  const fromAi = advice.source === 'ai';

  return (
    <View style={styles.root} testID={testID}>
      <Card padding="lg">
        <View style={styles.hero}>
          <SourceNote
            source={advice.source}
            label={fromAi ? 'From the AI stylist' : 'Judged on this device'}
            testID={`${testID}-source`}
          />
          <View style={styles.piece}>
            {photoUri ? (
              <View style={styles.photo}>
                <Image
                  source={{ uri: photoUri }}
                  contentFit="cover"
                  accessibilityLabel="The piece in your photo"
                  style={styles.photoImage}
                />
              </View>
            ) : (
              <GarmentImage
                garment={{
                  imageRef: null,
                  subcategory: candidate.subcategory,
                  colors: candidate.colors,
                  pattern: candidate.pattern,
                }}
                size={THUMBNAIL}
              />
            )}
            <View style={styles.pieceText}>
              <Text variant="caption" tone="muted">
                {fromAi ? 'It looks like' : 'The piece'}
              </Text>
              <Text variant="bodyStrong" numberOfLines={2} testID={`${testID}-candidate`}>
                {candidate.name}
              </Text>
              <Text variant="caption" tone="muted" numberOfLines={1}>
                {garmentSubtitle(candidate)}
              </Text>
            </View>
            <Button
              label={fromAi ? 'Correct' : 'Edit'}
              size="sm"
              variant="secondary"
              accessibilityLabel={
                fromAi ? 'Correct the details of the piece' : 'Edit the details of the piece'
              }
              onPress={onCorrect}
              testID={`${testID}-correct`}
            />
          </View>
          <Divider />
          <View style={styles.verdict}>
            <View style={styles.verdictRow}>
              <Icon
                name={verdict.icon}
                size={30}
                tone={verdict.tone === 'neutral' ? 'muted' : verdict.tone}
              />
              <Text variant="display" accessibilityRole="header" aria-level={2} testID={`${testID}-verdict`}>
                {verdict.label}
              </Text>
            </View>
            <Text variant="subheading" testID={`${testID}-headline`}>
              {advice.headline}
            </Text>
          </View>
          <View style={styles.reasons} testID={`${testID}-reasons`}>
            {advice.reasons.map((reason) => (
              <View key={reason} style={styles.reason}>
                <View style={styles.bullet} />
                <Text variant="body" tone="muted" style={styles.reasonText}>
                  {reason}
                </Text>
              </View>
            ))}
          </View>
          {advice.newOutfitCount !== null ? (
            <>
              <Divider />
              <View style={styles.count}>
                <Text variant="heading" testID={`${testID}-outfits`}>
                  {newOutfitsLabel(advice.newOutfitCount)}
                </Text>
                <Text variant="caption" tone="muted">
                  {newOutfitsCaption(advice.newOutfitCount, wardrobeSize)}
                </Text>
              </View>
            </>
          ) : null}
        </View>
      </Card>

      {advice.pairsWith.length > 0 ? (
        <Section
          title="Goes with"
          description={`${formatPieceCount(advice.pairsWith.length)} you already own`}
          testID={`${testID}-pairs`}
        >
          <PieceStrip garments={advice.pairsWith} onOpen={onOpenPiece} bleed="lg" testID={`${testID}-pair`} />
        </Section>
      ) : null}

      {advice.duplicates.length > 0 ? (
        <Section
          title="You already own"
          description={
            advice.duplicates.length === 1
              ? 'One piece that does much the same job'
              : 'Pieces that do much the same job'
          }
          testID={`${testID}-duplicates`}
        >
          <PieceStrip
            garments={advice.duplicates}
            onOpen={onOpenPiece}
            bleed="lg"
            testID={`${testID}-duplicate`}
          />
        </Section>
      ) : null}
    </View>
  );
}
