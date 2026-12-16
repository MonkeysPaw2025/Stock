import { StyleSheet, View } from 'react-native';

import { createThemedStyles } from '@/theme';
import { Text } from '@/ui';

/** Props for {@link StepIntro}. */
export interface StepIntroProps {
  title: string;
  /** One or two short sentences: why this is asked and that it can change later. */
  body: string;
  testID?: string;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    root: { gap: theme.spacing.sm, paddingTop: theme.spacing.sm, paddingBottom: theme.spacing.xs },
  }),
);

/**
 * The question at the top of a step. A live region, so a screen reader hears the new question
 * when the step changes without the focus having to move.
 */
export function StepIntro({ title, body, testID }: StepIntroProps) {
  const styles = useStyles();
  return (
    <View accessibilityLiveRegion="polite" aria-live="polite" style={styles.root}>
      <Text variant="title" accessibilityRole="header" testID={testID}>
        {title}
      </Text>
      <Text variant="body" tone="muted">
        {body}
      </Text>
    </View>
  );
}
