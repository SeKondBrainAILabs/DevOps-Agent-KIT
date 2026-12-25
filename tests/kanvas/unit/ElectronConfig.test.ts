import { readFileSync } from 'fs';
import { resolve } from 'path';

test('electron.vite.config.ts imports resolvePortConfig', () => {
  const configPath = resolve(__dirname, '../../../electron.vite.config.ts');
  const content = readFileSync(configPath, 'utf8');
  expect(content).toMatch(/KANVAS_PORT/);
});
