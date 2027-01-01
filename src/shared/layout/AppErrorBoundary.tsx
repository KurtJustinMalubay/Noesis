import { Component, type ErrorInfo, type ReactNode } from "react";
import type { AppTheme } from "../../ai/keyStore";

interface AppErrorBoundaryProps {
  children: ReactNode;
  title?: string;
  description?: string;
  theme?: AppTheme;
  onExit?: () => void;
}

interface AppErrorBoundaryState {
  error: Error | null;
}

export class AppErrorBoundary extends Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  state: AppErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Noesis view crashed:", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <main
        role="alert"
        data-theme={this.props.theme}
        className="pointer-events-auto fixed inset-0 z-[100] grid place-items-center p-6"
        style={{
          backgroundColor: "var(--color-app-bg, #f7f8fa)",
          color: "var(--color-ink, #202124)",
        }}
      >
        <section
          className="w-full max-w-lg rounded-modal border p-6 shadow-overlay"
          style={{
            borderColor: "var(--color-border, #d9dfe4)",
            backgroundColor: "var(--color-panel, #ffffff)",
          }}
        >
          <h1 className="text-lg font-bold">
            {this.props.title ?? "Noesis couldn't display this view"}
          </h1>
          <p
            className="mt-2 text-sm leading-6"
            style={{ color: "var(--color-muted, #58636c)" }}
          >
            {this.props.description ??
              "The app is still running, but this screen encountered an error."}
          </p>
          <details
            className="mt-3 text-xs"
            style={{ color: "var(--color-muted, #58636c)" }}
          >
            <summary className="cursor-pointer rounded font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-focus-ring)]">
              Error details
            </summary>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap">
              {this.state.error.message.slice(0, 600)}
            </pre>
          </details>
          <button
            type="button"
            onClick={() =>
              this.props.onExit
                ? this.props.onExit()
                : window.location.reload()
            }
            className="mt-5 min-h-10 rounded-xl px-4 py-2 text-xs font-bold hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
            style={{
              backgroundColor: "var(--color-accent-button, #315e6b)",
              color: "var(--color-accent-foreground, #ffffff)",
            }}
          >
            {this.props.onExit ? "Return to lesson" : "Reload app"}
          </button>
        </section>
      </main>
    );
  }
}


