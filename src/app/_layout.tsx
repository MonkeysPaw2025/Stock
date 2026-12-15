import { Stack } from 'expo-router/stack';

// Placeholder shell. Replaced by the real root layout (theme, hydration gate, onboarding redirect).
export default function RootLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}
