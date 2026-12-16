let resetFireflyHandler: (() => void) | null = null;

export function registerSummerFireflyReset(handler: () => void) {
  resetFireflyHandler = handler;
}

export function resetSummerFireflies() {
  resetFireflyHandler?.();
}
