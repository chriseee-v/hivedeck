// @ts-nocheck
// Boundary shim for the vendored Nerve tree.
// Upstream useServerEvents opens an EventSource to the Nerve server's
// /api/events push stream. This host has no push server (state refreshes by
// polling through the gateway shim), so the hook stays inert instead of
// retrying a dead endpoint forever.

interface UseServerEventsOptions {
  enabled?: boolean;
  reconnectBaseDelay?: number;
  reconnectMaxDelay?: number;
  onReconnect?: () => void;
}

interface UseServerEventsReturn {
  connected: boolean;
  reconnectAttempts: number;
}

type EventHandler = (event: { event: string; data: unknown }) => void;

export function useServerEvents(
  _onEvent: EventHandler,
  _options: UseServerEventsOptions = {},
): UseServerEventsReturn {
  return { connected: false, reconnectAttempts: 0 };
}

export type { UseServerEventsOptions, UseServerEventsReturn, EventHandler };
