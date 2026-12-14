import { execSync } from 'child_process';

test('electron.vite.config.ts resolves port via helper and builds', () => {
  // This will throw if grep fails or npm run build exits with non-zero
  expect(() => {
    execSync('grep -q "KANVAS_PORT" electron.vite.config.ts && npm run build', { stdio: 'ignore' });
  }).not.toThrow();
});
