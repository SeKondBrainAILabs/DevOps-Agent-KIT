/**
 * Helper to resolve KANVAS_PORT and KANVAS_PORT_RANGE environment variables
 * 
 * Logic:
 * - If KANVAS_PORT is set, use it as the preferred port
 * - If KANVAS_PORT_RANGE is set, validate it and use it as the range
 * - If neither is set, use default port 5173 and range 5173-5183
 * 
 * When KANVAS_PORT is set but KANVAS_PORT_RANGE is not set, 
 * the default range (5173-5183) is returned but the port is not constrained to it.
 * 
 * When KANVAS_PORT_RANGE is set and KANVAS_PORT is outside the range,
 * we should constrain the port to the range start.
 * When KANVAS_PORT is set and KANVAS_PORT_RANGE is set, 
 * the port must be within the range.
 * Malformed ranges fall back to defaults.
 */
export interface PortConfig {
  port: number;
  rangeStart: number;
  rangeEnd: number;
}

export function resolvePortConfig(): PortConfig {
  // Default values
  const DEFAULT_PORT = 5173;
  const DEFAULT_RANGE_START = 5173;
  const DEFAULT_RANGE_END = 5183;
  
  // Parse KANVAS_PORT if set
  let preferredPort = DEFAULT_PORT;
  if (process.env.KANVAS_PORT !== undefined) {
    const portValue = parseInt(process.env.KANVAS_PORT, 10);
    if (!isNaN(portValue) && portValue > 0 && portValue <= 65535) {
      preferredPort = portValue;
    }
  }
  
  // Handle KANVAS_PORT_RANGE if set
  let rangeStart = DEFAULT_RANGE_START;
  let rangeEnd = DEFAULT_RANGE_END;
  
  if (process.env.KANVAS_PORT_RANGE !== undefined && process.env.KANVAS_PORT_RANGE.trim() !== '') {
    // Try to parse the range
    const rangeMatch = process.env.KANVAS_PORT_RANGE.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      
      // Validate range values
      if (!isNaN(start) && !isNaN(end) && start <= end && start > 0 && end <= 65535) {
        rangeStart = start;
        rangeEnd = end;
      }
    }
  }
  
  // Apply range constraints if range is explicitly set
  let finalPort = preferredPort;
  
  // If the range was set explicitly and the port is outside the range, 
  // constrain it to the range start (per AC2)
  if (rangeStart !== DEFAULT_RANGE_START || rangeEnd !== DEFAULT_RANGE_END) {
    if (preferredPort < rangeStart || preferredPort > rangeEnd) {
      finalPort = rangeStart;
    }
  }
  
  return {
    port: finalPort,
    rangeStart,
    rangeEnd
  };
}