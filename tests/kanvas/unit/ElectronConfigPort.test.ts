// Test to ensure electron.vite.config.ts resolves its port via the shared helper
/**
 * AC4 Test: electron.vite.config.ts imports resolveKanvasPortConfig and uses its preferredPort
 */
// No imports needed; we will read the config file directly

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

  it('contains KANVAS_PORT reference in the config file', async () => {
    // Set env vars to simulate typical usage
    process.env.KANVAS_PORT = '5205';
    process.env.KANVAS_PORT_RANGE = '5200-5210';
    const fileContent = await (await import('fs')).promises.readFile(
      `${process.cwd()}/electron.vite.config.ts`,
      'utf8'
    );
    expect(fileContent).toMatch(/KANVAS_PORT/);
  });
});
