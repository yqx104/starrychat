import type { SeasonalBackdropAsset } from '../seasons/sharedBackdrop';
import springSakuraMeadowUrl from './spring-sakura-meadow.webp';

/**
 * Normalized top contour of the sunlit green spring meadow across x = 0..1 (33 samples)
 * extracted directly from `spring-sakura-meadow.webp` (1416x560 RGBA).
 */
export const SPRING_MEADOW_CONTOUR: readonly number[] = [
  0.521, 0.527, 0.525, 0.537, 0.536, 0.6, 0.582, 0.579, 0.589, 0.605, 0.525, 0.498, 0.505, 0.52,
  0.532, 0.529, 0.523, 0.521, 0.518, 0.514, 0.511, 0.507, 0.504, 0.5, 0.496, 0.495, 0.495, 0.495,
  0.493, 0.493, 0.489, 0.487, 0.486,
];

export const SPRING_BACKDROP_ASSET: SeasonalBackdropAsset = {
  imageUrl: springSakuraMeadowUrl,
  expectedAssetFile: 'src/themes/spring/spring-sakura-meadow.webp',
  groundContour: SPRING_MEADOW_CONTOUR,
  warmFocalRange: [0.2, 0.34],
  isPlaceholder: false,
};
