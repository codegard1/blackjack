import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LazyBoundary, createLazy } from './LazyBoundary';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('LazyBoundary and createLazy', () => {
  it('renders a resolved lazy component and keeps it cached across close/reopen', async () => {
    const Loaded: React.FC<{ text: string }> = ({ text }) => <div>{text}</div>;
    const loader = vi.fn(() => Promise.resolve({ default: Loaded }));
    const Lazy = createLazy(loader);

    const { rerender } = render(
      <LazyBoundary label="sample dialog" open>
        <Lazy text="Ready" />
      </LazyBoundary>,
    );

    expect(await screen.findByText('Ready')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(1);

    rerender(
      <LazyBoundary label="sample dialog" open={false}>
        <Lazy text="Ready" />
      </LazyBoundary>,
    );
    rerender(
      <LazyBoundary label="sample dialog" open>
        <Lazy text="Ready" />
      </LazyBoundary>,
    );

    expect(screen.getByText('Ready')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it('shows a retryable alert when a chunk fails and clears cache so Retry re-invokes loader', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Loaded: React.FC = () => <div>Recovered content</div>;
    const loader = vi.fn<() => Promise<{ default: React.ComponentType<object> }>>()
      .mockRejectedValueOnce(new Error('Chunk fetch failed'))
      .mockResolvedValueOnce({ default: Loaded });
    const Lazy = createLazy(loader);

    render(
      <LazyBoundary label="Settings" open>
        <Lazy />
      </LazyBoundary>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not load Settings.');
    expect(loader).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Recovered content')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it('calls onDismiss on Close, hides fallback while closed, and auto-retries when re-opened', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Loaded: React.FC = () => <div>Loaded on reopen</div>;
    const loader = vi.fn<() => Promise<{ default: React.ComponentType<object> }>>()
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ default: Loaded });
    const Lazy = createLazy(loader);
    const onDismiss = vi.fn();

    const Harness: React.FC = () => {
      const [open, setOpen] = React.useState(true);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>Reopen</button>
          <LazyBoundary label="Players" open={open} onDismiss={() => { onDismiss(); setOpen(false); }}>
            <Lazy />
          </LazyBoundary>
        </div>
      );
    };

    render(<Harness />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Players.');
    expect(loader).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(loader).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Reopen' }));
    expect(await screen.findByText('Loaded on reopen')).toBeInTheDocument();
    expect(loader).toHaveBeenCalledTimes(2);
  });
});
