import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#D3D9E2] text-slate-900 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#EAEEF4] border border-rose-500/50 rounded-lg p-6 space-y-3">
            <h1 className="text-lg font-semibold text-rose-700">Error de Aplicación</h1>
            <p className="text-xs font-mono text-slate-700 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 text-xs font-medium bg-slate-800 text-slate-100 rounded hover:bg-slate-700"
            >
              Reintentar
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
