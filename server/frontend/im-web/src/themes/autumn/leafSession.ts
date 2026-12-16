let resetLeafHandler: (() => void) | null = null;

export function registerAutumnLeafReset(handler: () => void) {
  resetLeafHandler = handler;
}

export function resetAutumnLeaves() {
  resetLeafHandler?.();
}
