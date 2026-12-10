import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
  resetKey?: string;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error.message || 'Unexpected operational view error.',
    };
  }

  override componentDidUpdate(prevProps: Props) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Module render error:', error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="bg-[#111827] border border-red-800/70 rounded-lg p-6 space-y-3">
          <div className="flex items-center gap-2 text-red-400 text-sm font-semibold">
            <AlertTriangle className="w-4 h-4" />
            <span>Operational Module Recovery</span>
          </div>
          <p className="text-xs text-slate-300">{this.state.errorMessage}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-100 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload Module</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
