/**
 * Demo wardrobe: a small, coherent capsule used by "Try with a demo wardrobe" and as a test fixture.
 * Items have no photos; the UI draws a tinted glyph for each. Pure data.
 */
import type { GarmentAttributes } from './domain';
import type { Fit, Material, Pattern, Season, Subcategory } from './taxonomy';
import { SUBCATEGORY_INFO } from './taxonomy';

type Level = 1 | 2 | 3 | 4 | 5;

interface DemoSpec {
  name: string;
  subcategory: Subcategory;
  colors: [string, string][];
  pattern?: Pattern;
  material?: Material;
  formality?: Level;
  warmth?: Level;
  seasons?: Season[];
  waterproof?: boolean;
  fit?: Fit;
}

const ALL: Season[] = ['spring', 'summer', 'autumn', 'winter'];
const WARM: Season[] = ['spring', 'summer'];
const COOL: Season[] = ['autumn', 'winter'];
const MILD: Season[] = ['spring', 'autumn'];
const NOT_SUMMER: Season[] = ['spring', 'autumn', 'winter'];

const SPECS: DemoSpec[] = [
  // Tops
  { name: 'White crew tee', subcategory: 'tshirt', colors: [['#FAFAFA', 'White']], seasons: ALL },
  { name: 'Black crew tee', subcategory: 'tshirt', colors: [['#111111', 'Black']], seasons: ALL },
  { name: 'Navy striped long-sleeve', subcategory: 'longsleeve', colors: [['#1B2A49', 'Navy'], ['#FAFAFA', 'White']], pattern: 'striped', seasons: MILD },
  { name: 'Light blue Oxford shirt', subcategory: 'shirt', colors: [['#A9C8E8', 'Light blue']], formality: 3, seasons: ALL },
  { name: 'White dress shirt', subcategory: 'shirt', colors: [['#FAFAFA', 'White']], formality: 5, fit: 'slim', seasons: ALL },
  { name: 'Olive polo', subcategory: 'polo', colors: [['#6B6B2D', 'Olive']], seasons: WARM },
  { name: 'Grey merino sweater', subcategory: 'sweater', colors: [['#8A8D91', 'Grey']], material: 'wool', seasons: COOL },
  { name: 'Cream cable-knit sweater', subcategory: 'sweater', colors: [['#F1E9D8', 'Cream']], material: 'knit', pattern: 'textured', seasons: COOL },
  { name: 'Charcoal hoodie', subcategory: 'hoodie', colors: [['#36383D', 'Charcoal']], fit: 'relaxed', seasons: NOT_SUMMER },
  { name: 'Black turtleneck', subcategory: 'turtleneck', colors: [['#111111', 'Black']], material: 'knit', fit: 'slim', seasons: COOL },

  // Bottoms
  { name: 'Dark indigo jeans', subcategory: 'jeans', colors: [['#1B2A49', 'Navy']], material: 'denim', fit: 'slim', seasons: ALL },
  { name: 'Light wash jeans', subcategory: 'jeans', colors: [['#4A6A8F', 'Denim']], material: 'denim', fit: 'relaxed', seasons: ALL },
  { name: 'Beige chinos', subcategory: 'chinos', colors: [['#D8C3A5', 'Beige']], seasons: ALL },
  { name: 'Charcoal wool trousers', subcategory: 'trousers', colors: [['#36383D', 'Charcoal']], material: 'wool', seasons: NOT_SUMMER },
  { name: 'Navy tailored trousers', subcategory: 'trousers', colors: [['#1B2A49', 'Navy']], formality: 5, fit: 'slim', seasons: ALL },
  { name: 'Khaki shorts', subcategory: 'shorts', colors: [['#B98E62', 'Tan']], seasons: ['summer'] },
  { name: 'Black joggers', subcategory: 'joggers', colors: [['#111111', 'Black']], material: 'synthetic', fit: 'relaxed', seasons: ALL },

  // Outerwear
  { name: 'Navy blazer', subcategory: 'blazer', colors: [['#1B2A49', 'Navy']], material: 'wool', seasons: ALL },
  { name: 'Olive field jacket', subcategory: 'jacket', colors: [['#6B6B2D', 'Olive']], material: 'canvas', seasons: MILD },
  { name: 'Black leather jacket', subcategory: 'jacket', colors: [['#111111', 'Black']], material: 'leather', formality: 3, seasons: MILD },
  { name: 'Camel wool coat', subcategory: 'coat', colors: [['#C19A6B', 'Camel']], material: 'wool', seasons: COOL },
  { name: 'Black puffer', subcategory: 'parka', colors: [['#111111', 'Black']], material: 'synthetic', waterproof: true, seasons: ['winter'] },
  { name: 'Navy rain shell', subcategory: 'raincoat', colors: [['#1B2A49', 'Navy']], material: 'synthetic', waterproof: true, warmth: 2, seasons: NOT_SUMMER },

  // Shoes
  { name: 'White leather sneakers', subcategory: 'sneakers', colors: [['#FAFAFA', 'White']], material: 'leather', seasons: ALL },
  { name: 'Black running shoes', subcategory: 'sneakers', colors: [['#111111', 'Black']], material: 'synthetic', formality: 1, seasons: ALL },
  { name: 'Brown suede chelsea boots', subcategory: 'boots', colors: [['#6B4226', 'Brown']], material: 'suede', seasons: COOL },
  { name: 'Brown penny loafers', subcategory: 'loafers', colors: [['#6B4226', 'Brown']], material: 'leather', seasons: ['spring', 'summer', 'autumn'] },
  { name: 'Black oxfords', subcategory: 'dress_shoes', colors: [['#111111', 'Black']], material: 'leather', seasons: ALL },

  // Accessories
  { name: 'Brown leather belt', subcategory: 'belt', colors: [['#6B4226', 'Brown']], material: 'leather', seasons: ALL },
  { name: 'Grey wool scarf', subcategory: 'scarf', colors: [['#8A8D91', 'Grey']], material: 'wool', seasons: ['winter'] },
  { name: 'Steel watch', subcategory: 'watch', colors: [['#C9CBCE', 'Light grey']], material: 'other', seasons: ALL },
  { name: 'Navy cap', subcategory: 'hat', colors: [['#1B2A49', 'Navy']], seasons: WARM },
];

/** Attribute sets for the demo capsule, in a stable order. Ids and timestamps are added by the store. */
export const DEMO_GARMENTS: readonly GarmentAttributes[] = SPECS.map((spec) => {
  const info = SUBCATEGORY_INFO[spec.subcategory];
  return {
    name: spec.name,
    category: info.category,
    subcategory: spec.subcategory,
    colors: spec.colors.map(([hex, name]) => ({ hex, name })),
    pattern: spec.pattern ?? 'solid',
    material: spec.material ?? 'cotton',
    formality: spec.formality ?? info.defaultFormality,
    warmth: spec.warmth ?? info.defaultWarmth,
    seasons: spec.seasons ?? ALL,
    waterproof: spec.waterproof ?? false,
    fit: spec.fit ?? 'regular',
  };
});
