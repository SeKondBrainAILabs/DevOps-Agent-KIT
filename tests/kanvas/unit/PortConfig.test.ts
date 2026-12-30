import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { resolvePortConfig } from '../../../shared/kanvas-port-config';

describe('KANVAS_PORT', () => {
  const originalEnv = process.env.KANVAS_PORT;
  const originalRangeEnv = process.env.KANVAS_PORT_RANGE;

  beforeEach(() => {
    // Clear any existing env vars
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    // Restore original env
    if (originalEnv !== undefined) process.env.KANVAS_PORT = originalEnv;
    else delete process.env.KANVAS_PORT;
    if (originalRangeEnv !== undefined) process.env.KANVAS_PORT_RANGE = originalRangeEnv;
    else delete process.env.KANVAS_PORT_RANGE;
  });

  it('KANVAS_PORT=6000 makes 6000 the preferred port', () => {
    process.env.KANVAS_PORT = '6000';
    const result = resolvePortConfig();
    expect(result.port).toBe(6000);
  });

  it('KANVAS_PORT=3000 makes 3000 the preferred port', () => {
    process.env.KANVAS_PORT = '3000';
    const result = resolvePortConfig();
    expect(result.port).toBe(3000);
  });

  it('KANVAS_PORT with non-numeric value falls back to default', () => {
    process.env.KANVAS_PORT = 'invalid';
    const result = resolvePortConfig();
    expect(result.port).toBe(5173);
  });
});

describe('range', () => {
  const originalEnv = process.env.KANVAS_PORT;
  const originalRangeEnv = process.env.KANVAS_PORT_RANGE;

  beforeEach(() => {
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    if (originalEnv !== undefined) process.env.KANVAS_PORT = originalEnv;
    else delete process.env.KANVAS_PORT;
    if (originalRangeEnv !== undefined) process.env.KANVAS_PORT_RANGE = originalRangeEnv;
    else delete process.env.KANVAS_PORT_RANGE;
  });

  it('KANVAS_PORT_RANGE=5200-5210 keeps the chosen port inside that range', () => {
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const result = resolvePortConfig();
    expect(result.port).toBeGreaterThanOrEqual(5200);
    expect(result.port).toBeLessThanOrEqual(5210);
    expect(result.rangeStart).toBe(5200);
    expect(result.rangeEnd).toBe(5210);
  });

  it('KANVAS_PORT with KANVAS_PORT_RANGE keeps port inside range', () => {
    process.env.KANVAS_PORT = '5205';
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const result = resolvePortConfig();
    expect(result.port).toBe(5205);
    expect(result.port).toBeGreaterThanOrEqual(5200);
    expect(result.port).toBeLessThanOrEqual(5210);
  });

  it('malformed range (non-numeric) falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = 'abc-def';
    const result = resolvePortConfig();
    expect(result.port).toBe(5173);
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range (missing end) falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '5200';
    const result = resolvePortConfig();
    expect(result.port).toBe(5173);
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range (start > end) falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '5210-5200';
    const result = resolvePortConfig();
    expect(result.port).toBe(5173);
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range (empty string) falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '';
    const result = resolvePortConfig();
    expect(result.port).toBe(5173);
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });
});

describe('default', () => {
  const originalEnv = process.env.KANVAS_PORT;
  const originalRangeEnv = process.env.KANVAS_PORT_RANGE;

  beforeEach(() => {
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    if (originalEnv !== undefined) process.env.KANVAS_PORT = originalEnv;
    else delete process.env.KANVAS_PORT;
    if (originalRangeEnv !== undefined) process.env.KANVAS_PORT_RANGE = originalRangeEnv;
    else delete process.env.KANVAS_PORT_RANGE;
  });

  it('with neither variable set, the defaults are port 5173 and range 5173-5183', () => {
    const result = resolvePortConfig();
    expect(result.port).toBe(5173);
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('default range is used when KANVAS_PORT is set but KANVAS_PORT_RANGE is not', () => {
    // Per operator ruling: when KANVAS_PORT is set and KANVAS_PORT_RANGE is unset,
    // the default range does not apply to constrain the port, but the range values
    // in the result should still be the defaults
    process.env.KANVAS_PORT = '6000';
    const result = resolvePortConfig();
    expect(result.port).toBe(6000);
    // Per the story: "With KANVAS_PORT=6000 and KANVAS_PORT_RANGE unset, the default
    // range does not apply and Kanvas binds 6000" - meaning the port is 6000, not
    // constrained to the default range. The range values returned are still the defaults.
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });
});
