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
          className="m-4 rounded border border-red-200 bg-red-50 p-4 text-sm text-red-900"
        >
          <p className="font-semibold">A visualization panel encountered an unexpected error.</p>
          <p className="mt-1 font-mono text-xs">{this.state.error.message}</p>
          <button
            type="button"
            className="mt-3 rounded border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-800 hover:bg-red-100"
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
