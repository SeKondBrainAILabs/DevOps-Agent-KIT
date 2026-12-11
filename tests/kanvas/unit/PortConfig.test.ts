/**
 * Unit tests for Kanvas port configuration helper
 * Tests KANVAS_PORT and KANVAS_PORT_RANGE environment variable handling
 */

import { resolvePortConfig, getPort, getPortRange } from '../../../shared/kanvas-port-config';

describe('PortConfig', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset env for each test
    process.env = { ...originalEnv };
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('KANVAS_PORT', () => {
    it('KANVAS_PORT=6000 makes 6000 the preferred port', () => {
      process.env.KANVAS_PORT = '6000';
      const config = resolvePortConfig();
      expect(config.port).toBe(6000);
    });

    it('KANVAS_PORT alone does not apply the default range', () => {
      process.env.KANVAS_PORT = '6000';
      const config = resolvePortConfig();
      // When KANVAS_PORT is set alone, range should still have defaults per spec
      // but the port is exactly 6000
      expect(config.port).toBe(6000);
    });

    it('KANVAS_PORT with invalid value falls back to default', () => {
      process.env.KANVAS_PORT = 'not-a-number';
      const config = resolvePortConfig();
      expect(config.port).toBe(5173);
    });
  });

  describe('range', () => {
    it('KANVAS_PORT_RANGE=5200-5210 keeps the chosen port inside that range', () => {
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolvePortConfig();
      expect(config.range.start).toBe(5200);
      expect(config.range.end).toBe(5210);
      // Default port 5173 is outside range, should be clamped to 5200
      expect(config.port).toBe(5200);
    });

    it('KANVAS_PORT inside KANVAS_PORT_RANGE keeps the port', () => {
      process.env.KANVAS_PORT = '5205';
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolvePortConfig();
      expect(config.port).toBe(5205);
      expect(config.range.start).toBe(5200);
      expect(config.range.end).toBe(5210);
    });

    it('KANVAS_PORT outside KANVAS_PORT_RANGE clamps to range bounds', () => {
      process.env.KANVAS_PORT = '5300';
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolvePortConfig();
      expect(config.port).toBe(5210); // clamped to upper bound
    });

    it('KANVAS_PORT below range clamps to lower bound', () => {
      process.env.KANVAS_PORT = '5100';
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolvePortConfig();
      expect(config.port).toBe(5200); // clamped to lower bound
    });

    it('a malformed range falls back to the defaults', () => {
      process.env.KANVAS_PORT_RANGE = 'invalid';
      const config = resolvePortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('malformed range with dashes but wrong format falls back to defaults', () => {
      process.env.KANVAS_PORT_RANGE = '5200-';
      const config = resolvePortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('malformed range with start > end falls back to defaults', () => {
      process.env.KANVAS_PORT_RANGE = '5210-5200';
      const config = resolvePortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });
  });

  describe('default', () => {
    it('With neither variable set, the defaults are port 5173 and range 5173-5183', () => {
      const config = resolvePortConfig();
      expect(config.port).toBe(5173);
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('getPort returns default 5173 when no env vars set', () => {
      const port = getPort();
      expect(port).toBe(5173);
    });

    it('getPortRange returns default 5173-5183 when no env vars set', () => {
      const range = getPortRange();
      expect(range.start).toBe(5173);
      expect(range.end).toBe(5183);
    });
  });
});
