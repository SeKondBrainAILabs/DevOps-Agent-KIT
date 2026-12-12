/**
 * Kanvas Port Configuration Resolver (story KC-S1.2.2.1)
 *
 * Resolves KANVAS_PORT and KANVAS_PORT_RANGE environment variables.
 * Operator ruling (2026-11-26):
 * - KANVAS_PORT is the port Kanvas binds
 * - With KANVAS_PORT=6000 and KANVAS_PORT_RANGE unset, the default range does
 *   not apply and Kanvas binds 6000; do not move the preferred port to the
 *   start of the default range
 * - KANVAS_PORT_RANGE, when set, keeps the chosen port inside that range
 * - With neither set, Kanvas binds 5173
 */

export interface PortConfig {
  preferredPort: number;
  range: {
    start: number;
    end: number;
  };
}

const DEFAULT_PORT = 5173;
const DEFAULT_RANGE_START = 5173;
const DEFAULT_RANGE_END = 5183;

/**
 * Parses a port range string in the format "start-end"
 * Returns null if the format is invalid
 */
function parsePortRange(rangeStr: string): { start: number; end: number } | null {
  const match = rangeStr.match(/^(\d+)-(\d+)$/);
  if (!match) {
    return null;
  }

  const start = parseInt(match[1], 10);
  const end = parseInt(match[2], 10);

  // Validate that start <= end
  if (start > end) {
    return null;
  }

  return { start, end };
}

/**
 * Resolves KANVAS_PORT and KANVAS_PORT_RANGE environment variables.
 *
 * @returns PortConfig with preferredPort and range
 */
export function resolveKanvasPortConfig(): PortConfig {
  const kanvasPort = process.env.KANVAS_PORT;
  const kanvasPortRange = process.env.KANVAS_PORT_RANGE;

  // Parse preferred port
  let preferredPort = DEFAULT_PORT;
  if (kanvasPort !== undefined) {
    const parsed = parseInt(kanvasPort, 10);
    if (!isNaN(parsed)) {
      preferredPort = parsed;
    }
  }

  // Parse range
  let range = { start: DEFAULT_RANGE_START, end: DEFAULT_RANGE_END };
  if (kanvasPortRange !== undefined) {
    const parsedRange = parsePortRange(kanvasPortRange);
    if (parsedRange) {
      range = parsedRange;
    }
    // If malformed, keep default range
  }

  // When both KANVAS_PORT and KANVAS_PORT_RANGE are set,
  // enforce that the preferredPort lies within the specified range
  if (kanvasPort !== undefined && kanvasPortRange !== undefined) {
    const parsedRange = parsePortRange(kanvasPortRange);
    if (parsedRange) {
      // Clamp the preferred port to the range
      preferredPort = Math.max(parsedRange.start, Math.min(preferredPort, parsedRange.end));
    }
  }

  return {
    preferredPort,
    range,
  };
}
