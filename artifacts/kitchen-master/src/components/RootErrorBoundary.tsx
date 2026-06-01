import React from "react";

interface RootErrorBoundaryProps {
  children: React.ReactNode;
}

interface RootErrorBoundaryState {
  hasError: boolean;
}

// Top-level safety net. If a render-time exception bubbles all the way up
// (e.g. an unexpected error when the app resumes from background on iOS), this
// shows a recoverable screen with a reload button instead of a blank white void.
export class RootErrorBoundary extends React.Component<
  RootErrorBoundaryProps,
  RootErrorBoundaryState
> {
  constructor(props: RootErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): RootErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("RootErrorBoundary caught an error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: "100dvh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: "16px",
            padding: "24px",
            textAlign: "center",
            fontFamily:
              "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
            background: "#ffffff",
            color: "#1f2937",
          }}
        >
          <div style={{ fontSize: "18px", fontWeight: 700 }}>
            Something went wrong
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              border: "none",
              borderRadius: "12px",
              padding: "12px 20px",
              fontSize: "15px",
              fontWeight: 600,
              color: "#ffffff",
              background: "#3a4a3a",
              cursor: "pointer",
            }}
          >
            Tap to reload
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default RootErrorBoundary;
