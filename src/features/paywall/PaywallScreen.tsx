import { StyleSheet, View } from 'react-native';

import { FREE_ITEM_LIMIT, PRO_GATES_AI } from '@/config';
import { BILLING_NOTE, ChoiceCard, useEntitlements, useGoBack, useRouteParams } from '@/features/common';
import { api } from '@/services';
import type { PurchaseProvider } from '@/services';
import { useProfileStore } from '@/state';
import { createThemedStyles } from '@/theme';
import { Banner, Button, Card, Icon, Screen, ScreenHeader, Section, Skeleton, Text, useToast } from '@/ui';

import { FREE_KEEPS, paywallHeadline, proActiveHeadline, proBenefits } from './paywallCopy';
import type { PaywallFacts, ProBenefit } from './paywallCopy';
import { usePaywall } from './usePaywall';

/** Props for {@link PaywallScreen}. */
export interface PaywallScreenProps {
  /** The build's purchase provider. Passed in so the screen never decides how billing works. */
  provider: PurchaseProvider;
}

const useStyles = createThemedStyles((theme) =>
  StyleSheet.create({
    content: { gap: theme.spacing.xxl, paddingTop: theme.spacing.sm },
    benefits: { gap: theme.spacing.lg },
    benefitsActive: { gap: theme.spacing.md },
    benefit: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    benefitActive: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
    medallion: {
      width: 40,
      height: 40,
      borderRadius: theme.radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.surfaceAlt,
    },
    medallionOn: { backgroundColor: theme.colors.successSoft },
    benefitText: { flex: 1, minWidth: 0, gap: theme.spacing.xxs, paddingTop: 1 },
    free: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
    freeText: { flex: 1, minWidth: 0 },
    plans: { gap: theme.spacing.md },
    footer: { gap: theme.spacing.sm },
    footerNote: { paddingHorizontal: theme.spacing.sm },
    testing: { gap: theme.spacing.md, alignItems: 'flex-start' },
    testingText: { gap: theme.spacing.xxs },
  }),
);

function BenefitList({ benefits, active }: { benefits: readonly ProBenefit[]; active: boolean }) {
  const styles = useStyles();
  return (
    <View style={active ? styles.benefitsActive : styles.benefits} testID="paywall-benefits">
      {benefits.map((benefit) => (
        <View
          key={benefit.id}
          style={active ? styles.benefitActive : styles.benefit}
          testID={`paywall-benefit-${benefit.id}`}
        >
          <View style={[styles.medallion, active && styles.medallionOn]}>
            <Icon
              name={active ? 'checkmark' : benefit.icon}
              size={20}
              tone={active ? 'success' : 'default'}
            />
          </View>
          <View style={styles.benefitText}>
            <Text variant="bodyStrong">{benefit.title}</Text>
            {/* Once it is on, the name is enough: the pitch underneath has done its job. */}
            {active ? null : (
              <Text variant="caption" tone="muted">
                {benefit.body}
              </Text>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * The paywall: what Pro adds in this build, in concrete terms, under a headline that answers
 * why the user is here (the piece limit, an AI feature, or just looking).
 *
 * Billing is a stub and the screen says so wherever a purchase is offered: in a `mock` build
 * the button unlocks Pro on this device without charging and is labelled that way; in a `none`
 * build purchasing is disabled and explained. Prices are placeholders and are marked as such.
 * A user who already has Pro sees that instead, and in a `mock` build can switch back to the
 * free plan to test it.
 */
export function PaywallScreen({ provider }: PaywallScreenProps) {
  const styles = useStyles();
  const toast = useToast();
  const goBack = useGoBack('paywall');
  const { reason } = useRouteParams('paywall');
  const entitlements = useEntitlements();

  const facts: PaywallFacts = {
    reason: reason ?? 'general',
    freeLimit: FREE_ITEM_LIMIT,
    used: entitlements.items.used,
    aiConfigured: api.configured,
    proGatesAi: PRO_GATES_AI,
  };
  const benefits = proBenefits(facts);

  const paywall = usePaywall(provider, (how) => {
    toast.show({
      message: how === 'restored' ? 'Pro is back on for this device' : 'Pro is on for this device',
      tone: 'success',
    });
    goBack();
  });

  // --- Already Pro ------------------------------------------------------------------------------
  if (entitlements.isPro) {
    const headline = proActiveHeadline(facts);
    const switchToFree = (): void => {
      useProfileStore.getState().setPro(false);
      toast.show('Back on the free plan');
    };
    return (
      <Screen
        scroll
        header={
          <ScreenHeader
            size="compact"
            title={headline.title}
            subtitle={headline.body}
            onBack={goBack}
            closes
            testID="paywall-header"
          />
        }
        footer={<Button label="Done" size="lg" fullWidth onPress={goBack} testID="paywall-done" />}
        contentStyle={styles.content}
        testID="paywall-pro"
      >
        {benefits.length > 0 ? <BenefitList benefits={benefits} active /> : null}
        {provider.mode === 'mock' ? (
          <Card variant="recessed" testID="paywall-testing">
            <View style={styles.testing}>
              <View style={styles.testingText}>
                <Text variant="bodyStrong">Testing the free plan</Text>
                <Text variant="caption" tone="muted">
                  This build switched Pro on without a purchase. Switch it off to see the app as a free user
                  does. Nothing in your wardrobe is removed.
                </Text>
              </View>
              <Button
                label="Switch back to free"
                variant="secondary"
                size="sm"
                onPress={switchToFree}
                testID="paywall-switch-free"
              />
            </View>
          </Card>
        ) : null}
      </Screen>
    );
  }

  // --- The offer --------------------------------------------------------------------------------
  const headline = paywallHeadline(facts);
  const { offerings, activity } = paywall;
  const ready = offerings.status === 'ready' && paywall.selectedId !== null;

  // What the last purchase or restore came to, right above the buttons that started it.
  const outcome =
    activity.status === 'failed' ? (
      <Banner
        tone="danger"
        title={activity.action === 'purchase' ? 'Pro was not unlocked' : 'Nothing was restored'}
        message={activity.message}
        action={{ label: 'Try again', onPress: paywall.retry, testID: 'paywall-retry' }}
        onDismiss={paywall.dismiss}
        testID="paywall-error"
      />
    ) : activity.status === 'nothing_to_restore' ? (
      <Banner
        title="No earlier purchase found"
        message={
          provider.mode === 'mock'
            ? 'This build keeps a purchase only until the app restarts, so there is nothing to restore yet.'
            : 'There is no purchase to restore for this account.'
        }
        onDismiss={paywall.dismiss}
        testID="paywall-nothing-to-restore"
      />
    ) : null;

  const footer =
    benefits.length === 0 ? (
      <Button label="Done" size="lg" fullWidth onPress={goBack} testID="paywall-done" />
    ) : provider.canPurchase ? (
      <View style={styles.footer}>
        {outcome}
        <Text
          variant="caption"
          tone="muted"
          align="center"
          style={styles.footerNote}
          testID="paywall-billing-note"
        >
          {BILLING_NOTE[provider.mode]}
        </Text>
        <Button
          label="Unlock Pro on this device"
          size="lg"
          fullWidth
          loading={activity.status === 'purchasing'}
          disabled={!ready || activity.status === 'restoring'}
          onPress={paywall.purchase}
          testID="paywall-purchase"
        />
        <Button
          label="Restore a purchase"
          variant="ghost"
          fullWidth
          loading={activity.status === 'restoring'}
          disabled={activity.status === 'purchasing'}
          onPress={paywall.restore}
          testID="paywall-restore"
        />
      </View>
    ) : (
      <View style={styles.footer}>
        <Text
          variant="caption"
          tone="muted"
          align="center"
          style={styles.footerNote}
          testID="paywall-billing-note"
        >
          {`${BILLING_NOTE[provider.mode]} Everything on the free plan keeps working.`}
        </Text>
        <Button label="Unlock Pro" size="lg" fullWidth disabled testID="paywall-purchase" />
      </View>
    );

  return (
    <Screen
      scroll
      header={
        <ScreenHeader
          size="compact"
          title={headline.title}
          subtitle={headline.body}
          onBack={goBack}
          closes
          testID="paywall-header"
        />
      }
      footer={footer}
      contentStyle={styles.content}
      testID="paywall-screen"
    >
      {benefits.length > 0 ? <BenefitList benefits={benefits} active={false} /> : null}

      {benefits.length === 0 ? null : (
        <Section title="Plans" testID="paywall-plans">
          {offerings.status === 'loading' ? (
            <View
              accessible
              accessibilityLabel="Loading plans"
              role="status"
              style={styles.plans}
              testID="paywall-plans-loading"
            >
              <Skeleton height={72} radius="lg" />
              <Skeleton height={72} radius="lg" />
            </View>
          ) : null}
          {offerings.status === 'failed' ? (
            <Banner
              tone="danger"
              title="Plans did not load"
              message={offerings.message}
              action={{ label: 'Try again', onPress: paywall.reloadOfferings, testID: 'paywall-plans-retry' }}
              testID="paywall-plans-error"
            />
          ) : null}
          {offerings.status === 'ready' ? (
            <View accessibilityRole="radiogroup" accessibilityLabel="Plan" style={styles.plans}>
              {offerings.offerings.map((offering) => (
                <ChoiceCard
                  key={offering.id}
                  title={offering.title}
                  badge={offering.isPlaceholder ? 'Placeholder' : undefined}
                  description={offering.detail ?? undefined}
                  detail={offering.priceLabel}
                  selected={provider.canPurchase && paywall.selectedId === offering.id}
                  disabled={!provider.canPurchase || paywall.busy}
                  onPress={() => paywall.select(offering.id)}
                  testID={`paywall-plan-${offering.id}`}
                />
              ))}
            </View>
          ) : null}
        </Section>
      )}

      <Card variant="recessed" testID="paywall-free">
        <View style={styles.free}>
          <Icon name="checkmark-circle-outline" size={20} tone="muted" />
          <Text variant="caption" tone="muted" style={styles.freeText}>
            {FREE_KEEPS}
          </Text>
        </View>
      </Card>
    </Screen>
  );
}
