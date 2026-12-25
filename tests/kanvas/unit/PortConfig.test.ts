import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { resolveKanvasPort, DEFAULT_PORT, DEFAULT_RANGE_START, DEFAULT_RANGE_END } from '../../../shared/kanvas/port-config';

describe('resolveKanvasPort - defaults', () => {
  let originalPort: string | undefined;
  let originalRange: string | undefined;

  beforeEach(() => {
    originalPort = process.env.KANVAS_PORT;
    originalRange = process.env.KANVAS_PORT_RANGE;
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    if (originalPort !== undefined) {
      process.env.KANVAS_PORT = originalPort;
    } else {
      delete process.env.KANVAS_PORT;
    }
    if (originalRange !== undefined) {
      process.env.KANVAS_PORT_RANGE = originalRange;
    } else {
      delete process.env.KANVAS_PORT_RANGE;
    }
  });

  it('returns default port 5173 when neither variable is set', () => {
    const result = resolveKanvasPort();
    expect(result.port).toBe(5173);
  });

  it('returns default range 5173-5183 when neither variable is set', () => {
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('exposes default constants', () => {
    expect(DEFAULT_PORT).toBe(5173);
    expect(DEFAULT_RANGE_START).toBe(5173);
    expect(DEFAULT_RANGE_END).toBe(5183);
  });
});

describe('resolveKanvasPort - KANVAS_PORT', () => {
  let originalPort: string | undefined;
  let originalRange: string | undefined;

  beforeEach(() => {
    originalPort = process.env.KANVAS_PORT;
    originalRange = process.env.KANVAS_PORT_RANGE;
    delete process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    if (originalPort !== undefined) {
      process.env.KANVAS_PORT = originalPort;
    } else {
      delete process.env.KANVAS_PORT;
    }
    if (originalRange !== undefined) {
      process.env.KANVAS_PORT_RANGE = originalRange;
    } else {
      delete process.env.KANVAS_PORT_RANGE;
    }
  });

  it('KANVAS_PORT=6000 makes 6000 the preferred port', () => {
    process.env.KANVAS_PORT = '6000';
    const result = resolveKanvasPort();
    expect(result.port).toBe(6000);
  });

  it('uses default range when KANVAS_PORT is set but KANVAS_PORT_RANGE is not', () => {
    process.env.KANVAS_PORT = '6000';
    const result = resolveKanvasPort();
    expect(result.port).toBe(6000);
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('handles KANVAS_PORT with whitespace', () => {
    process.env.KANVAS_PORT = '  6000  ';
    const result = resolveKanvasPort();
    expect(result.port).toBe(6000);
  });
});

describe('resolveKanvasPort - range', () => {
  let originalPort: string | undefined;
  let originalRange: string | undefined;

  beforeEach(() => {
    originalPort = process.env.KANVAS_PORT;
    originalRange = process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    if (originalPort !== undefined) {
      process.env.KANVAS_PORT = originalPort;
    } else {
      delete process.env.KANVAS_PORT;
    }
    if (originalRange !== undefined) {
      process.env.KANVAS_PORT_RANGE = originalRange;
    } else {
      delete process.env.KANVAS_PORT_RANGE;
    }
  });

  it('KANVAS_PORT_RANGE=5200-5210 keeps the chosen port inside that range', () => {
    process.env.KANVAS_PORT = '6000';
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const result = resolveKanvasPort();
    expect(result.port).toBe(6000);
    expect(result.rangeStart).toBe(5200);
    expect(result.rangeEnd).toBe(5210);
  });

  it('malformed range falls back to the defaults', () => {
    process.env.KANVAS_PORT_RANGE = 'invalid';
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range with non-numeric start falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = 'abc-5210';
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range with non-numeric end falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '5200-xyz';
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range with missing end falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '5200';
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('malformed range with extra dash falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '5200-5210-5220';
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('empty range string falls back to defaults', () => {
    process.env.KANVAS_PORT_RANGE = '';
    const result = resolveKanvasPort();
    expect(result.rangeStart).toBe(5173);
    expect(result.rangeEnd).toBe(5183);
  });

  it('valid range with KANVAS_PORT inside the range', () => {
    process.env.KANVAS_PORT = '5205';
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const result = resolveKanvasPort();
    expect(result.port).toBe(5205);
    expect(result.rangeStart).toBe(5200);
    expect(result.rangeEnd).toBe(5210);
  });
});
