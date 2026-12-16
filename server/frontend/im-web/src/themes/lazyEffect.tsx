import {
  Component,
  lazy,
  Suspense,
  type ComponentType,
  type ErrorInfo,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';

/**
 * Caches a theme effect chunk import while allowing a later retry after failure.
 */
export function createEffectLoader<M>(load: () => Promise<M>): () => Promise<M> {
  let pending: Promise<M> | null = null;
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}

function EmptyEffect() {
  return null;
}

/**
 * Lazily loads a purely decorative theme layer. A failed chunk degrades to an
 * empty layer instead of reaching the app root and blanking the whole page.
 */
export function lazyEffect<P>(
  load: () => Promise<ComponentType<P>>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(() =>
    load().then(
      (Effect) => ({ default: Effect }),
      (error: unknown) => {
        console.warn('主题装饰层加载失败，已跳过。', error);
        return { default: EmptyEffect as ComponentType<P> };
      },
    ),
  );
}

class EffectErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.warn('主题装饰层渲染失败，已跳过。', error, info.componentStack);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Isolates decorative effects so loading or runtime failures never affect the app. */
export function EffectBoundary({ children }: { children: ReactNode }) {
  return (
    <EffectErrorBoundary>
      <Suspense fallback={null}>{children}</Suspense>
    </EffectErrorBoundary>
  );
}
