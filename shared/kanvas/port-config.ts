/**
 * Port configuration helper for Kanvas
 *
 * Reads KANVAS_PORT and KANVAS_PORT_RANGE environment variables to determine
 * the port and port range that Kanvas should use.
 *
 * - KANVAS_PORT: The preferred port to bind
 * - KANVAS_PORT_RANGE: A range constraint in format "start-end"
 *
 * Defaults: port 5173, range 5173-5183
 */

export const DEFAULT_PORT = 5173;
export const DEFAULT_RANGE_START = 5173;
export const DEFAULT_RANGE_END = 5183;

export interface PortConfig {
  port: number;
  rangeStart: number;
  rangeEnd: number;
}

/**
 * Parses a range string in format "start-end" and returns the parsed values.
 * Returns null if the format is invalid.
 */
function parseRange(rangeStr: string): { start: number; end: number } | null {
  const trimmed = rangeStr.trim();
  if (!trimmed) {
    return null;
  }

  const parts = trimmed.split('-');
  if (parts.length !== 2) {
    return null;
  }

  const start = parseInt(parts[0], 10);
  const end = parseInt(parts[1], 10);

  if (isNaN(start) || isNaN(end)) {
    return null;
  }

  return { start, end };
}

/**
 * Parses a port string and returns the parsed number.
 * Returns null if the format is invalid.
 */
function parsePort(portStr: string): number | null {
  const trimmed = portStr.trim();
  if (!trimmed) {
    return null;
  }

  const port = parseInt(trimmed, 10);
  if (isNaN(port)) {
    return null;
  }

  return port;
}

/**
 * Resolves the Kanvas port configuration based on environment variables.
 *
 * Behavior:
 * - If neither KANVAS_PORT nor KANVAS_PORT_RANGE is set: returns defaults (5173, 5173-5183)
 * - If only KANVAS_PORT is set: uses that port with default range (5173-5183)
 * - If only KANVAS_PORT_RANGE is set: uses default port (5173) with the parsed range
 * - If both are set: uses KANVAS_PORT with the parsed range
 * - If KANVAS_PORT_RANGE is malformed: falls back to default range
 * - If KANVAS_PORT is malformed: falls back to default port
 */
export function resolveKanvasPort(): PortConfig {
  const portEnv = process.env.KANVAS_PORT;
  const rangeEnv = process.env.KANVAS_PORT_RANGE;

  // Parse port
  let port = DEFAULT_PORT;
  if (portEnv !== undefined && portEnv !== null) {
    const parsed = parsePort(portEnv);
    if (parsed !== null) {
      port = parsed;
    }
  }

  // Parse range
  let rangeStart = DEFAULT_RANGE_START;
  let rangeEnd = DEFAULT_RANGE_END;

  if (rangeEnv !== undefined && rangeEnv !== null) {
    const parsed = parseRange(rangeEnv);
    if (parsed !== null) {
      rangeStart = parsed.start;
      rangeEnd = parsed.end;
    }
    // If parsing fails, we keep the defaults (which is the fallback behavior)
  }

  return {
    port,
    rangeStart,
    rangeEnd,
  };
}
