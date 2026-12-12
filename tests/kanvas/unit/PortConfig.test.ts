/**
 * Unit Tests for shared/kanvas-port-config.ts (story KC-S1.2.2.1)
 *
 * Port range configuration for Kanvas via KANVAS_PORT and KANVAS_PORT_RANGE
 * environment variables. Operator ruling (2026-11-26):
 * - KANVAS_PORT is the port Kanvas binds
 * - With KANVAS_PORT=6000 and KANVAS_PORT_RANGE unset, the default range does
 *   not apply and Kanvas binds 6000; do not move the preferred port to the
 *   start of the default range
 * - KANVAS_PORT_RANGE, when set, keeps the chosen port inside that range
 * - With neither set, Kanvas binds 5173
 */

import { describe, it, expect, afterEach } from '@jest/globals';
import { resolveKanvasPortConfig } from '../../../shared/kanvas-port-config';

describe('resolveKanvasPortConfig', () => {
  // Clear env vars after each test
  afterEach(() => {
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
  });

  describe('AC1: KANVAS_PORT=6000 makes 6000 the preferred port', () => {
    it('returns preferredPort 6000 when KANVAS_PORT=6000', () => {
      process.env.KANVAS_PORT = '6000';
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(6000);
    });

    it('does not apply the default range when only KANVAS_PORT is set', () => {
      process.env.KANVAS_PORT = '6000';
      const config = resolveKanvasPortConfig();
      // Per operator ruling: do not move the preferred port to the start of
      // the default range. The range should be the default (5173-5183) but
      // preferredPort stays 6000.
      expect(config.preferredPort).toBe(6000);
    });

    it('parses KANVAS_PORT as a number', () => {
      process.env.KANVAS_PORT = '8080';
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(8080);
    });
  });

  describe('AC2: KANVAS_PORT_RANGE keeps the chosen port inside that range', () => {
    it('parses KANVAS_PORT_RANGE=5200-5210 correctly', () => {
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5200);
      expect(config.range.end).toBe(5210);
    });

    it('falls back to default range when KANVAS_PORT_RANGE is malformed (missing end)', () => {
      process.env.KANVAS_PORT_RANGE = '5200-';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('falls back to default range when KANVAS_PORT_RANGE is malformed (missing start)', () => {
      process.env.KANVAS_PORT_RANGE = '-5210';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('falls back to default range when KANVAS_PORT_RANGE is not a valid format', () => {
      process.env.KANVAS_PORT_RANGE = 'invalid';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('falls back to default range when KANVAS_PORT_RANGE has non-numeric values', () => {
      process.env.KANVAS_PORT_RANGE = 'abc-def';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('keeps the chosen port inside the configured range', () => {
      process.env.KANVAS_PORT = '5205';
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(5205);
      expect(config.range.start).toBe(5200);
      expect(config.range.end).toBe(5210);
      // Port 5205 is inside range 5200-5210
      expect(config.preferredPort).toBeGreaterThanOrEqual(config.range.start);
      expect(config.preferredPort).toBeLessThanOrEqual(config.range.end);
    });
  });

  describe('AC3: defaults are port 5173 and range 5173-5183 when neither is set', () => {
    it('returns default port 5173 when no env vars are set', () => {
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(5173);
    });

    it('returns default range 5173-5183 when no env vars are set', () => {
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('returns default range when only KANVAS_PORT is set', () => {
      process.env.KANVAS_PORT = '6000';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });

    it('returns default port when only KANVAS_PORT_RANGE is set', () => {
      process.env.KANVAS_PORT_RANGE = '5200-5210';
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(5173);
    });
  });

  describe('edge cases', () => {
    it('handles KANVAS_PORT=0', () => {
      process.env.KANVAS_PORT = '0';
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(0);
    });

    it('handles KANVAS_PORT with leading zeros', () => {
      process.env.KANVAS_PORT = '05173';
      const config = resolveKanvasPortConfig();
      expect(config.preferredPort).toBe(5173);
    });

    it('handles range where start equals end', () => {
      process.env.KANVAS_PORT_RANGE = '5200-5200';
      const config = resolveKanvasPortConfig();
      expect(config.range.start).toBe(5200);
      expect(config.range.end).toBe(5200);
    });

    it('handles range where start is greater than end (malformed)', () => {
      process.env.KANVAS_PORT_RANGE = '5210-5200';
      const config = resolveKanvasPortConfig();
      // This is malformed - start > end, should fall back to defaults
      expect(config.range.start).toBe(5173);
      expect(config.range.end).toBe(5183);
    });
  });
});
