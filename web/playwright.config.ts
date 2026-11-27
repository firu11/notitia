import { defineConfig } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

export default defineConfig({
  testDir: './tests',
  use: { baseURL: 'http://localhost:18080', browserName: 'chromium' },
  webServer: {
    command: 'go run ./cmd/notes',
    cwd: '..',
    url: 'http://localhost:18080',
    env: {
      NOTES_ADDR: ':18080',
      NOTES_DATA_DIR: resolve('..', '.test-data', randomUUID()),
      NOTES_USERNAME: 'test',
      NOTES_PASSWORD: 'a-long-test-password',
      NOTES_SECURE_COOKIE: 'false',
    },
  },
})
