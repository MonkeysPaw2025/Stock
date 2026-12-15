import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import type { TabsScreenOptions } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MAX_CONTENT_WIDTH, useTheme } from '@/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

interface TabDefinition {
  /** Route file name inside `(tabs)`. */
  name: string;
  label: string;
  testID: string;
  icon: IconName;
  activeIcon: IconName;
}

const TABS = [
  { name: 'index', label: 'Today', testID: 'tab-today', icon: 'sunny-outline', activeIcon: 'sunny' },
  { name: 'wardrobe', label: 'Wardrobe', testID: 'tab-wardrobe', icon: 'shirt-outline', activeIcon: 'shirt' },
  {
    name: 'stylist',
    label: 'Stylist',
    testID: 'tab-stylist',
    icon: 'sparkles-outline',
    activeIcon: 'sparkles',
  },
  {
    name: 'planner',
    label: 'Planner',
    testID: 'tab-planner',
    icon: 'calendar-outline',
    activeIcon: 'calendar',
  },
  { name: 'profile', label: 'Profile', testID: 'tab-profile', icon: 'person-outline', activeIcon: 'person' },
] as const satisfies readonly TabDefinition[];

/** Height of the bar above the bottom safe area. Leaves each tab a target taller than 44 pt. */
const TAB_BAR_HEIGHT = 58;
const ICON_SIZE = 24;

interface TabTints {
  active: string;
  inactive: string;
}

function tabOptions(tab: TabDefinition, position: number, tints: TabTints): TabsScreenOptions {
  return {
    title: tab.label,
    tabBarButtonTestID: tab.testID,
    // Android and web announce the role and position from `role="tab"` themselves. iOS gets a
    // button role from the navigator, so the position is spelled out there.
    tabBarAccessibilityLabel:
      Platform.OS === 'ios' ? `${tab.label}, tab ${position} of ${TABS.length}` : tab.label,
    // The navigator's `color` argument is a broader type than the icon accepts; the tints it
    // would pass are the two set on the navigator below, so they are used directly.
    tabBarIcon: ({ focused }) => (
      <Ionicons
        name={focused ? tab.activeIcon : tab.icon}
        size={ICON_SIZE}
        color={focused ? tints.active : tints.inactive}
      />
    ),
  };
}

export default function TabsLayout() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // On a wide window the bar's background still spans the window, but the five tabs stay
  // together in a column as wide as the content above them.
  const sidePadding = Math.max(insets.left, insets.right, (width - MAX_CONTENT_WIDTH) / 2, 0);
  const tints: TabTints = { active: theme.colors.accent, inactive: theme.colors.textMuted };

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: theme.colors.bg },
        tabBarActiveTintColor: tints.active,
        tabBarInactiveTintColor: tints.inactive,
        tabBarLabelPosition: 'below-icon',
        tabBarLabelStyle: { fontSize: 11, lineHeight: 14, fontWeight: '600' },
        tabBarHideOnKeyboard: Platform.OS === 'android',
        tabBarStyle: {
          height: TAB_BAR_HEIGHT + insets.bottom,
          paddingTop: theme.spacing.xs,
          paddingHorizontal: sidePadding,
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
        },
      }}
    >
      <Tabs.Screen name={TABS[0].name} options={tabOptions(TABS[0], 1, tints)} />
      <Tabs.Screen name={TABS[1].name} options={tabOptions(TABS[1], 2, tints)} />
      <Tabs.Screen name={TABS[2].name} options={tabOptions(TABS[2], 3, tints)} />
      <Tabs.Screen name={TABS[3].name} options={tabOptions(TABS[3], 4, tints)} />
      <Tabs.Screen name={TABS[4].name} options={tabOptions(TABS[4], 5, tints)} />
    </Tabs>
  );
}
