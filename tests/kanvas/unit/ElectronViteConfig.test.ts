// Auto-generated test for AC4: Ensure electron.vite.config.ts references KANVAS_PORT and project builds
import { execSync } from 'child_process';

describe('Electron Vite Config Port Integration', () => {
  test('electron.vite.config.ts contains KANVAS_PORT and npm run build succeeds', () => {
    // Check that the config file references KANVAS_PORT
    expect(() => {
      execSync('grep -q "KANVAS_PORT" electron.vite.config.ts', { stdio: 'ignore' });
    }).not.toThrow();
    // Attempt to run the build script (may be slow, but should succeed)
    // We only check exit code; any error will cause the test to fail
    expect(() => {
      execSync('npm run build', { stdio: 'ignore' });
    }).not.toThrow();
  }, 300000); // allow up to 5 minutes for build
});
