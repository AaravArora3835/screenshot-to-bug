const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 10_000,
  expect: { timeout: 2_000 },
  // The page is a static file, so no server is needed.
  use: { baseURL: pathToFileURL(path.join(__dirname, 'index.html')).href },
});
