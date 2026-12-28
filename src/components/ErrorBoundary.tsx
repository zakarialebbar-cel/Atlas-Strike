import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected application error' };
  }

  componentDidCatch(error: Error) {
    console.error('Atlas Strike ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{ backgroundColor: '#090B10', color: '#f1f5f9' }}
          className="w-full h-full flex items-center justify-center bg-[#090B10] p-6 text-slate-100"
        >
          <div className="max-w-md w-full bg-[#121622] border border-amber-500/40 rounded-xl p-6 text-center space-y-4">
            <h1 className="font-display text-3xl font-extrabold tracking-wide text-amber-400">
              ARENA INTERRUPTED
            </h1>
            <p className="text-sm text-slate-300 break-words">{this.state.message}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  window.location.reload();
                }}
                className="px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg transition-colors"
              >
                إعادة التحميل / Reload
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('atlas_strike_controls_v2');
                    localStorage.removeItem('atlas_strike_combos_v1');
                  } catch {
                    // ignore storage errors
                  }
                  window.location.reload();
                }}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-lg text-xs transition-colors"
              >
                إعادة ضبط الإعدادات / Reset Cache
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
