/**
 * Helper functions to resolve Kanvas port configuration from environment variables
 * 
 * KANVAS_PORT: The preferred port Kanvas binds to
 * KANVAS_PORT_RANGE: Defines a valid range for the port (start-end format)
 * 
 * When KANVAS_PORT is set, it's used as-is (AC1)
 * When KANVAS_PORT_RANGE is set, it clamps the port within that range (AC2)
 * When neither are set, defaults to port 5173 with range 5173-5183 (AC3)
 */

export interface PortConfig {
  port: number;
  range: {
    start: number;
    end: number;
  };
}

/**
 * Parse a port range string like "5200-5210" into start and end numbers
 * Returns null if parsing fails
 */
function parsePortRange(rangeStr: string): { start: number; end: number } | null {
  if (!rangeStr || typeof rangeStr !== 'string') {
    return null;
  }

  const parts = rangeStr.split('-');
  
  // Must have exactly 2 parts
  if (parts.length !== 2) {
    return null;
  }

  const [startStr, endStr] = parts;
  
  // Both parts must be non-empty
  if (!startStr || !endStr) {
    return null;
  }

  const start = Number(startStr);
  const end = Number(endStr);

  // Must be valid numbers
  if (isNaN(start) || isNaN(end)) {
    return null;
  }

  // Start must be less than or equal to end
  if (start > end) {
    return null;
  }

  return { start, end };
}

/**
 * Gets the configured port number from environment variables
 * @returns The resolved port number
 */
export function getPort(): number {
  // Check if KANVAS_PORT is set and valid
  if (process.env.KANVAS_PORT) {
    const port = Number(process.env.KANVAS_PORT);
    if (!isNaN(port) && port > 0 && port <= 65535) {
      return port;
    }
  }
  
  // Default case
  return 5173;
}

/**
 * Gets the configured port range from environment variables
 * @returns The resolved port range object
 */
export function getPortRange(): { start: number; end: number } {
  // Check if KANVAS_PORT_RANGE is set and valid
  if (process.env.KANVAS_PORT_RANGE) {
    const range = parsePortRange(process.env.KANVAS_PORT_RANGE);
    if (range) {
      return range;
    }
  }
  
  // Default range
  return { start: 5173, end: 5183 };
}

/**
 * Resolves the final port configuration based on environment variables
 * @returns The complete port configuration with port and range
 */
export function resolvePortConfig(): PortConfig {
  // Get range first (will have defaults if none set)
  const range = getPortRange();
  
  // If KANVAS_PORT is explicitly set, return it as-is (AC1)
  // But in case both KANVAS_PORT and KANVAS_PORT_RANGE are set, clamp it to range
  if (process.env.KANVAS_PORT) {
    const port = getPort();
    
    // If also KANVAS_PORT_RANGE is set, clamp the port to the range
    if (process.env.KANVAS_PORT_RANGE) {
      const clampedPort = Math.max(range.start, Math.min(range.end, port));
      return {
        port: clampedPort,
        range: range
      };
    }
    
    // If only KANVAS_PORT is set, return as-is
    return {
      port: port,
      range: range
    };
  }
  
  // If only KANVAS_PORT_RANGE is set (and KANVAS_PORT not set)
  // Use default port (5173) and clamp to range
  if (process.env.KANVAS_PORT_RANGE && !process.env.KANVAS_PORT) {
    const defaultPort = 5173;
    const clampedPort = Math.max(range.start, Math.min(range.end, defaultPort));
    return {
      port: clampedPort,
      range: range
    };
  }
  
  // Neither set, return defaults
  return {
    port: 5173,
    range: { start: 5173, end: 5183 }
  };
}