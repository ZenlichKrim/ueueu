const { defineConfig } = require('@playwright/test');
const chromium = require('@sparticuz/chromium').default;
module.exports = defineConfig({
  testDir: './tests', timeout: 45000, workers: 1,
  use: { baseURL: 'http://127.0.0.1:3000', viewport: { width: 390, height: 844 },
    launchOptions: { env: { ...process.env, LD_LIBRARY_PATH: '/tmp/al2023/lib:'+(process.env.LD_LIBRARY_PATH||'') }, executablePath: process.env.CHROMIUM_PATH || '/tmp/chromium', args: [...chromium.args, '--autoplay-policy=no-user-gesture-required'] } },
  globalSetup: require.resolve('./tests/setup.js'),
  webServer: { command: 'python3 -m http.server 3000 --bind 0.0.0.0 --directory www', port: 3000, reuseExistingServer: !process.env.CI },
});
