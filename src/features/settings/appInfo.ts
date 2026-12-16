/**
 * Facts about this copy of the app, for the About section and the foot of the profile.
 */
import Constants from 'expo-constants';

/** The version from the app config (`app.json`), for example `"1.0.0"`. */
export const APP_VERSION: string = Constants.expoConfig?.version ?? '1.0.0';
