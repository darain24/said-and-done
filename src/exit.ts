/** Exit codes (ARCHITECTURE §11). */
export const EXIT = { ok: 0, usage: 1, noSessions: 2, git: 3, template: 4, checks: 5 } as const;

/** Stable error codes for CLI diagnostics and scripts (ROADMAP §5.3). */
export const ERROR_CODE = {
  usage: "E_USAGE",
  config: "E_CONFIG",
  noSessions: "E_NO_SESSIONS",
  git: "E_GIT",
  template: "E_TEMPLATE",
  unknownCommand: "E_UNKNOWN_COMMAND",
  internal: "E_INTERNAL",
} as const;
