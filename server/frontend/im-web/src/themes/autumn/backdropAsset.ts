import type { SeasonalBackdropAsset } from '../seasons/sharedBackdrop';
import autumnSunsetMapleUrl from './autumn-sunset-maple.webp';

/**
 * Normalized top contour of the sunlit autumn leaf slope across x = 0..1 (33 samples)
 * extracted directly from `autumn-sunset-maple.webp` (1416x560 RGBA).
 */
export const AUTUMN_SLOPE_CONTOUR: readonly number[] = [
  0.506, 0.512, 0.516, 0.522, 0.528, 0.542, 0.556, 0.562, 0.566, 0.56, 0.534, 0.536, 0.54, 0.544,
  0.548, 0.552, 0.552, 0.548, 0.542, 0.534, 0.526, 0.52, 0.516, 0.514, 0.514, 0.516, 0.514, 0.512,
  0.508, 0.506, 0.504, 0.502, 0.5,
];

export const AUTUMN_BACKDROP_ASSET: SeasonalBackdropAsset = {
  imageUrl: autumnSunsetMapleUrl,
  expectedAssetFile: 'src/themes/autumn/autumn-sunset-maple.webp',
  groundContour: AUTUMN_SLOPE_CONTOUR,
  warmFocalRange: [0.22, 0.35],
  isPlaceholder: false,
};
