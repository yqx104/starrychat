let resetPetalHandler: (() => void) | null = null;

export function registerSpringPetalReset(handler: () => void) {
  resetPetalHandler = handler;
}

export function resetSpringPetals() {
  resetPetalHandler?.();
}
