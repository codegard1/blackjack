import React from 'react';
import { Button, Text, tokens } from '@fluentui/react-components';

const LazyAttemptContext = React.createContext(0);

/**
 * Wrap a dynamic import in React.lazy so a recoverable LazyBoundary retry or
 * reopen creates a fresh lazy wrapper and re-invokes `loader()` cleanly.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createLazy<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>,
): React.FC<React.ComponentProps<T>> {
  let Lazy: React.LazyExoticComponent<T> | null = null;
  let lazyAttempt = -1;
  const LazyComponent: React.FC<React.ComponentProps<T>> = (props) => {
    const attempt = React.useContext(LazyAttemptContext);
    if (!Lazy || lazyAttempt !== attempt) {
      lazyAttempt = attempt;
      Lazy = React.lazy(loader);
    }
    const Component = Lazy as unknown as React.FC<React.ComponentProps<T>>;
    return <Component {...props} />;
  };
  return LazyComponent;
}

export interface ILazyBoundaryProps {
  /** Human-readable name shown in the load-failure message */
  label: string;
  /** Controlled visibility of the wrapped dialog/drawer; resetting from closed to open clears errors */
  open?: boolean;
  /** Optional dismiss handler used to render a Close button in the fallback */
  onDismiss?: () => void;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

interface ILazyBoundaryState {
  hasError: boolean;
  prevOpen: boolean;
  attempt: number;
}

/**
 * Combines an ErrorBoundary with React.Suspense around a lazy UI chunk so a
 * failed network chunk load shows a recoverable alert with Retry/Close instead
 * of crashing the entire application.
 */
export class LazyBoundary extends React.Component<ILazyBoundaryProps, ILazyBoundaryState> {
  constructor(props: ILazyBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      prevOpen: props.open ?? true,
      attempt: 0,
    };
  }

  static getDerivedStateFromError(): Partial<ILazyBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: ILazyBoundaryProps,
    state: ILazyBoundaryState,
  ): Partial<ILazyBoundaryState> | null {
    const isOpen = props.open ?? true;
    if (!state.prevOpen && isOpen) {
      return state.hasError
        ? { hasError: false, prevOpen: true, attempt: state.attempt + 1 }
        : { prevOpen: true };
    }
    if (state.prevOpen !== isOpen) {
      return { prevOpen: isOpen };
    }
    return null;
  }

  private handleRetry = (): void => {
    this.setState((prev) => ({ hasError: false, attempt: prev.attempt + 1 }));
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      if (this.props.open === false) return null;
      return (
        <div
          role="alert"
          style={{
            position: 'fixed',
            bottom: tokens.spacingVerticalL,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000000,
            display: 'flex',
            alignItems: 'center',
            gap: tokens.spacingHorizontalS,
            padding: `${tokens.spacingVerticalS} ${tokens.spacingHorizontalM}`,
            backgroundColor: tokens.colorNeutralBackground1,
            color: tokens.colorNeutralForeground1,
            border: `1px solid ${tokens.colorPaletteRedBorder2}`,
            borderRadius: tokens.borderRadiusMedium,
            boxShadow: tokens.shadow16,
          }}
        >
          <Text size={300}>{`Could not load ${this.props.label}.`}</Text>
          <Button size="small" appearance="primary" onClick={this.handleRetry}>Retry</Button>
          {this.props.onDismiss && (
            <Button size="small" appearance="subtle" onClick={this.props.onDismiss}>Close</Button>
          )}
        </div>
      );
    }

    return (
      <LazyAttemptContext.Provider value={this.state.attempt}>
        <React.Suspense fallback={this.props.fallback ?? null}>{this.props.children}</React.Suspense>
      </LazyAttemptContext.Provider>
    );
  }
}
