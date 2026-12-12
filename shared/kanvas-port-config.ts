/**
 * Resolves KANVAS_PORT and KANVAS_PORT_RANGE environment variables for Kanvas.
 * 
 * The configuration follows these rules:
 * - KANVAS_PORT is the preferred port to use (if set)
 * - KANVAS_PORT_RANGE defines the acceptable range for port selection (if set)
 * - If neither is set, the default is port 5173 with range 5173-5183
 * - If only KANVAS_PORT is set, the default range is still applied (5173-5183) but preferred port is used
 * - If only KANVAS_PORT_RANGE is set, the preferred port defaults to 5173 but range is enforced
 * - If both are set, the preferred port is constrained to be within the range
 * 
 * @returns {Object} Port configuration with preferredPort and range
 */
export function resolveKanvasPortConfig() {
  // Default values
  const DEFAULT_PORT = 5173;
  const DEFAULT_RANGE_START = 5173;
  const DEFAULT_RANGE_END = 5183;

  // Parse KANVAS_PORT_RANGE if set
  let rangeStart = DEFAULT_RANGE_START;
  let rangeEnd = DEFAULT_RANGE_END;
  let rangeIsValid = false;
  
  if (process.env.KANVAS_PORT_RANGE) {
    const rangeMatch = process.env.KANVAS_PORT_RANGE.match(/^(\d+)-(\d+)$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      
      // Validate range (start must be less than or equal to end)
      if (!isNaN(start) && !isNaN(end) && start <= end) {
        rangeStart = start;
        rangeEnd = end;
        rangeIsValid = true;
      }
      // Otherwise fall back to defaults
    }
    // Otherwise fall back to defaults
  }

  // Parse KANVAS_PORT if set
  let preferredPort = DEFAULT_PORT;
  if (process.env.KANVAS_PORT) {
    const port = parseInt(process.env.KANVAS_PORT, 10);
    if (!isNaN(port)) {
      preferredPort = port;
      
      // If KANVAS_PORT_RANGE is valid, constrain the preferred port to the range
      if (rangeIsValid) {
        if (preferredPort < rangeStart) {
          preferredPort = rangeStart;
        } else if (preferredPort > rangeEnd) {
          preferredPort = rangeEnd;
        }
      }
    }
  }

  return {
    preferredPort,
    range: {
      start: rangeStart,
      end: rangeEnd
    }
  };
}