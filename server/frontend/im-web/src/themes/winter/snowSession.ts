let resetSnowHandler: (() => void) | null = null;

export function registerWinterSnowReset(handler: () => void) {
  resetSnowHandler = handler;
}

export function resetWinterSnow() {
  resetSnowHandler?.();
}
