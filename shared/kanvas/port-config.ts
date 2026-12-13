/**
 * Kanvas Port Configuration Helper
 * 
 * Resolves the port and port range based on environment variables:
 * - KANVAS_PORT: preferred port (if set)
 * - KANVAS_PORT_RANGE: range constraint (if set)
 * 
 * Defaults to port 5173 with range 5173-5183 when neither variable is set.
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
 * Resolves the Kanvas port configuration based on environment variables
 * @returns PortConfig object with resolved port and range
 */
export function resolveKanvasPort(): PortConfig {
  // Default configuration
  let port = DEFAULT_PORT;
  let rangeStart = DEFAULT_RANGE_START;
  let rangeEnd = DEFAULT_RANGE_END;

  // Parse KANVAS_PORT if set
  const portEnv = process.env.KANVAS_PORT;
  if (portEnv !== undefined && portEnv.trim() !== '') {
    const parsedPort = parseInt(portEnv.trim(), 10);
    if (!isNaN(parsedPort) && parsedPort > 0) {
      port = parsedPort;
      // When KANVAS_PORT is set, override the range to prevent range constraint
      // when KANVAS_PORT_RANGE is not set (to allow the preferred port to be used directly)
      rangeStart = port;
      rangeEnd = port;
    }
  }

  // Parse KANVAS_PORT_RANGE if set
  const rangeEnv = process.env.KANVAS_PORT_RANGE;
  if (rangeEnv !== undefined && rangeEnv.trim() !== '') {
    const rangeParts = rangeEnv.trim().split('-');
    if (rangeParts.length === 2) {
      const start = parseInt(rangeParts[0], 10);
      const end = parseInt(rangeParts[1], 10);
      
      // Validate range values
      if (!isNaN(start) && !isNaN(end) && start <= end && start > 0 && end > 0) {
        rangeStart = start;
        rangeEnd = end;
      }
    }
  }

  return {
    port,
    rangeStart,
    rangeEnd
  };
}