import React, { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  label?: string;
}

interface State {
  hasError: boolean;
  error?: Error;
  info?: ErrorInfo;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[ErrorBoundary: ${this.props.label}]`, error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="h-full w-full flex flex-col items-center justify-center bg-zinc-900 text-zinc-400 p-4 gap-3">
          <div className="text-red-400 text-sm font-mono font-semibold">
            {this.props.label ?? 'Panel'} crashed
          </div>
          <div className="text-xs text-zinc-500 font-mono max-w-sm text-center break-all select-text">
            {this.state.error?.message}
          </div>
          <button
            className="px-3 py-1 bg-zinc-800 hover:bg-zinc-700 active:bg-zinc-650 rounded border border-zinc-700 text-zinc-300 text-xs transition-colors cursor-pointer"
            onClick={() => this.setState({ hasError: false })}
          >
            Retry
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
