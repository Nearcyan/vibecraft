/**
 * Vibecraft - Central Configuration Defaults
 *
 * Single source of truth for default values.
 * Environment variables override these defaults.
 */

export const DEFAULTS = {
  /** WebSocket/API server host (127.0.0.1 = localhost only, 0.0.0.0 = all interfaces) */
  SERVER_HOST: '127.0.0.1',

  /** WebSocket/API server port */
  SERVER_PORT: 4003,

  /** Vite dev server port */
  CLIENT_PORT: 4002,

  /**
   * Events file path.
   * Uses ~/.vibecraft/ to ensure consistent location regardless of
   * how vibecraft was installed (npx, global npm, local dev).
   * The ~ is expanded by the server at runtime.
   */
  EVENTS_FILE: '~/.vibecraft/data/events.jsonl',

  /**
   * Sessions file path.
   * Uses ~/.vibecraft/ for consistency across installations.
   */
  SESSIONS_FILE: '~/.vibecraft/data/sessions.json',

  /** Max events to keep in memory */
  MAX_EVENTS: 1000,

  /** tmux session name */
  TMUX_SESSION: 'claude',
} as const

export type Defaults = typeof DEFAULTS
