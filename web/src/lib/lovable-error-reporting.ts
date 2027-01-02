// Tells the Lovable editor about an error. Does nothing anywhere else.
type Events = { captureException?: (error: unknown, context?: Record<string, unknown>, options?: Record<string, unknown>) => void };
export function reportLovableError(error: unknown, context: Record<string, unknown> = {}) {
  if (typeof window === "undefined") return;
  (window as unknown as { __lovableEvents?: Events }).__lovableEvents?.captureException?.(error, { route: window.location.pathname, ...context }, { mechanism: "react_error_boundary", handled: false, severity: "error" });
}
