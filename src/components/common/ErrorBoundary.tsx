import React from 'react';
import { AlertTriangle, RotateCcw, RefreshCw } from 'lucide-react';
import { isChunkLoadError } from '../../lib/chunkPrefetch';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  label?: string;
  variant?: 'panel' | 'modal' | 'root';
  resetLabel?: string;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isStaleChunk: boolean;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isStaleChunk: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
      isStaleChunk: isChunkLoadError(error)
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error(`[Legio ErrorBoundary:${this.props.label || 'View'}]`, error, errorInfo);
  }

  handleRetry = () => {
    if (this.state.isStaleChunk && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, errorMessage: '', isStaleChunk: false });
  };

  handleRecoverHome = () => {
    this.setState({ hasError: false, errorMessage: '', isStaleChunk: false });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      const variant = this.props.variant || 'panel';
      const card = (
        <div className="bg-slate-900 border border-rose-500/30 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-4 text-center w-full max-w-xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-extrabold text-slate-100">
              {this.state.isStaleChunk
                ? 'A newer version of LEGIO is live'
                : this.props.label
                ? `${this.props.label} ran into an issue`
                : 'This view ran into an issue'}
            </h2>
            <p className="text-xs text-slate-400">
              {this.state.isStaleChunk
                ? 'Your data is safely saved. Reload once to load the updated app files.'
                : 'Your data is safely saved in local storage and cloud sync. Only this panel was interrupted.'}
            </p>
            {this.state.errorMessage && (
              <p className="mt-2 text-[11px] font-mono text-rose-300 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 break-words">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-colors"
            >
              {this.state.isStaleChunk ? (
                <RefreshCw className="w-3.5 h-3.5" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              <span>{this.state.isStaleChunk ? 'Reload Latest Version' : 'Try Again'}</span>
            </button>
            {this.props.onReset ? (
              <button
                type="button"
                onClick={this.handleRecoverHome}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs transition-colors"
              >
                {this.props.resetLabel || 'Return to Daily Plan'}
              </button>
            ) : variant === 'root' ? (
              <button
                type="button"
                onClick={() => typeof window !== 'undefined' && window.location.reload()}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-bold text-xs transition-colors"
              >
                Reload App
              </button>
            ) : null}
          </div>
        </div>
      );

      if (variant === 'modal') {
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
            onClick={e => {
              if (e.target === e.currentTarget && this.props.onReset) {
                this.handleRecoverHome();
              }
            }}
          >
            {card}
          </div>
        );
      }

      if (variant === 'root') {
        return (
          <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex items-center justify-center p-4">
            {card}
          </div>
        );
      }

      return <div className="max-w-xl mx-auto my-12 px-4">{card}</div>;
    }

    return this.props.children;
  }
}
