import { Component, type ReactNode } from 'react';
import { ErrorBox } from './Status';

/** Catches render/chart errors so one broken chart cannot blank the whole page. */
export class ChartErrorBoundary extends Component<{ children: ReactNode; label?: string }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(err: unknown) {
    return { error: err instanceof Error ? err.message : 'Something went wrong loading this chart.' };
  }

  render() {
    if (this.state.error) {
      return (
        <ErrorBox
          message={this.state.error}
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return this.props.children;
  }
}
