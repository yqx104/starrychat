import type { SeasonalBackdropAsset } from '../seasons/sharedBackdrop';
import summerTwilightCoveUrl from './summer-twilight-cove.webp';

/**
 * Normalized top contour of the twilight cove water surface across x = 0..1 (33 samples)
 * extracted directly from `summer-twilight-cove.webp` (1416x560 RGBA).
 * Left grassy bank (u = 0..0.25) borders the water around v = 0.58..0.61;
 * open lake shoreline stretches cleanly across v = 0.514 from pier to right edge.
 */
export const SUMMER_WATER_CONTOUR: readonly number[] = [
  0.586, 0.598, 0.582, 0.584, 0.588, 0.585, 0.592, 0.605, 0.602, 0.562, 0.548, 0.514, 0.514, 0.514,
  0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514, 0.514,
  0.514, 0.514, 0.514, 0.514, 0.514,
];

export const SUMMER_BACKDROP_ASSET: SeasonalBackdropAsset = {
  imageUrl: summerTwilightCoveUrl,
  expectedAssetFile: 'src/themes/summer/summer-twilight-cove.webp',
  groundContour: SUMMER_WATER_CONTOUR,
  warmFocalRange: [0.22, 0.34],
  isPlaceholder: false,
};
