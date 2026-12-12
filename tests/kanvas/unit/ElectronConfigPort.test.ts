// Test to ensure electron.vite.config.ts resolves its port via the shared helper
/**
 * AC4 Test: electron.vite.config.ts imports resolveKanvasPortConfig and uses its preferredPort
 */
import { resolveKanvasPortConfig } from '../../../shared/kanvas-port-config';

describe('electron.vite.config.ts port resolution', () => {
  const configPath = '../../../electron.vite.config.ts'; // relative to this test file
  afterEach(() => {
    delete process.env.KANVAS_PORT;
    delete process.env.KANVAS_PORT_RANGE;
    jest.resetModules(); // clear module cache for fresh import
  });

  it('imports resolveKanvasPortConfig from the helper', async () => {
    const fileContent = await (await import('fs')).promises.readFile(
      `${process.cwd()}/electron.vite.config.ts`,
      'utf8'
    );
    expect(fileContent).toMatch(/resolveKanvasPortConfig/);
  });

  it('uses the helper\'s preferredPort in the exported Vite config', async () => {
    process.env.KANVAS_PORT = '5205';
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const { default: defineConfig } = await import(configPath);
    // defineConfig returns a Promise of config
    const viteConfig = await defineConfig();
    const helperConfig = resolveKanvasPortConfig();
    expect(viteConfig.renderer.server.port).toBe(helperConfig.preferredPort);
  });
});
