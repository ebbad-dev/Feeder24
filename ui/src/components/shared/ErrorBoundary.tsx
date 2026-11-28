import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  public state: State = { hasError: false, errorMessage: '' };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected interface error occurred.',
    };
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F3F5F6] dark:bg-[#0B121D] p-6">
          <div className="max-w-lg w-full rounded-md border border-[#D85A57]/40 bg-white dark:bg-[#121D2D] p-6">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#D85A57] shrink-0 mt-0.5" />
              <div>
                <h1 className="text-base font-semibold text-[#101B2A] dark:text-[#E9EFF5]">
                  FEEDER-24 Interface Recovery
                </h1>
                <p className="mt-1 text-sm text-[#435468] dark:text-[#A9BACD]">
                  A workspace component encountered a rendering error. Your run state has not been lost.
                </p>
                <pre className="mt-3 p-2.5 rounded bg-[#F3F5F6] dark:bg-[#0B121D] text-xs font-mono text-[#B43C39] dark:text-[#E67976] overflow-x-auto">
                  {this.state.errorMessage}
                </pre>
                <button
                  type="button"
                  onClick={() => this.setState({ hasError: false, errorMessage: '' })}
                  className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded bg-[#101B2A] text-white dark:bg-[#29B8C5] dark:text-[#0B121D] text-xs font-medium"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reload workspace
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
