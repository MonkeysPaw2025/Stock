/**
 * The outfit screens: the generator, the builder and a saved outfit's page.
 *
 * Routes import the screens from here. Files next to this one that are not re-exported are
 * internal to the feature.
 */
export { GenerateScreen } from './GenerateScreen';
export { BuilderScreen } from './BuilderScreen';
export { OutfitDetailScreen } from './OutfitDetailScreen';
export type { OutfitDetailScreenProps } from './OutfitDetailScreen';
export { setBuilderDraft } from './builderHandoff';
export type { BuilderDraft } from './builderHandoff';
