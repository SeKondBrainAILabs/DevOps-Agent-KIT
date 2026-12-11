// Tests for KANVAS_PORT_RANGE only (KANVAS_PORT unset)
import { resolvePortConfig } from '../../shared/kanvas-port-config';

describe('PortConfig when only KANVAS_PORT_RANGE is set', () => {
  const originalEnv = { ...process.env };

  afterAll(() => {
    process.env = originalEnv;
  });

  test('clamps port inside valid range', () => {
    delete process.env.KANVAS_PORT;
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const { port, range } = resolvePortConfig();
    expect(port).toBeGreaterThanOrEqual(5200);
    expect(port).toBeLessThanOrEqual(5210);
    expect(range).toBe('5200-5210');
  });

  test('malformed range falls back to defaults', () => {
    delete process.env.KANVAS_PORT;
    process.env.KANVAS_PORT_RANGE = 'invalid-range';
    const { port, range } = resolvePortConfig();
    expect(port).toBe(5173);
    expect(range).toBe('5173-5183');
  });
});
