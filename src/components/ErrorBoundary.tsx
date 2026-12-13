import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Dashboard render error:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="m-4 rounded-md border border-[#F43F5E]/40 bg-[#18181C] p-4 text-sm text-[#F4F4F5]"
        >
          <p className="font-semibold text-[#FDA4AF]">
            A visualization panel encountered an unexpected error.
          </p>
          <p className="mt-1 font-mono text-xs text-[#A1A1AA]">{this.state.error.message}</p>
          <button
            type="button"
            className="mt-3 rounded border border-[#3A3A42] bg-[#1B1B1F] px-3 py-1.5 text-xs font-medium text-[#F4F4F5] hover:border-[#52525B]"
            onClick={() => this.setState({ error: null })}
          >
            Retry render
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
