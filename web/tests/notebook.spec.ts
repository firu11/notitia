import { expect, test } from '@playwright/test'

test('writes Markdown, preserves heading alignment, and reopens encrypted notes offline', async ({ page, context }) => {
  await page.goto('/')
  await page.getByLabel('Username', { exact: true }).fill('test')
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password')
  await page.getByRole('button', { name: 'Open notebook' }).click()
  await page.getByRole('button', { name: 'Create your first page' }).click()
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.fill('# A private heading\n\nSome **bold** thoughts.\n\n- [ ] A task')
  await expect(page.getByText('All changes synced', { exact: true })).toBeVisible()
  const response = await context.request.get('/api/pages')
  expect(await response.json()).toEqual([expect.objectContaining({
    path: 'Untitled.md', content: '# A private heading\n\nSome **bold** thoughts.\n\n- [ ] A task',
  })])
  const heading = page.locator('.md-h1')
  await editor.press('Control+Home')
  expect(await page.locator('.md-heading-marker').evaluate(el => getComputedStyle(el).fontSize)).toBe(
    await heading.evaluate(el => getComputedStyle(el).fontSize),
  )
  const before = await heading.evaluate(el => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      if (walker.currentNode.textContent?.includes('A private heading')) {
        const range = document.createRange()
        range.selectNodeContents(walker.currentNode)
        return range.getBoundingClientRect().x
      }
    }
    return -1
  })
  await editor.press('Control+End')
  const after = await heading.evaluate(el => {
    const range = document.createRange()
    const text = [...el.childNodes].find(node => node.textContent?.includes('A private heading'))
    if (!text) return -2
    range.selectNodeContents(text)
    return range.getBoundingClientRect().x
  })
  expect(before).toBeGreaterThan(0)
  expect(Math.abs(before - after)).toBeLessThan(1)
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
    }
  })
  const encrypted = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('notes-encrypted-v1')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const values = await new Promise<unknown[]>((resolve, reject) => {
      const request = db.transaction('vault').objectStore('vault').getAll()
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    db.close()
    const key = values.find(value => value instanceof CryptoKey) as CryptoKey
    const envelope = values.find(value => value && typeof value === 'object' && 'data' in value) as { data: ArrayBuffer }
    return { extractable: key.extractable, ciphertext: new TextDecoder().decode(envelope.data) }
  })
  expect(encrypted.extractable).toBe(false)
  expect(encrypted.ciphertext).not.toContain('A private heading')
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toContainText('A private heading')
  const offlineEditor = page.getByRole('textbox', { name: 'Markdown editor' })
  await offlineEditor.click()
  await offlineEditor.press('Meta+a')
  await offlineEditor.press('Backspace')
  await page.keyboard.type('# Edited while offline')
  await offlineEditor.press('Enter')
  await offlineEditor.press('Enter')
  await page.keyboard.type('Still here.')
  await expect(page.getByText('Offline · saved on this device', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toContainText('Edited while offline')
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Sync now', exact: false }).click()
  await expect(page.getByText('All changes synced', { exact: true })).toBeVisible()
  expect(await (await context.request.get('/api/pages')).json()).toEqual([
    expect.objectContaining({ content: '# Edited while offline\n\nStill here.' }),
  ])
  await page.screenshot({ path: test.info().outputPath('notebook.png') })
})

test('categorizes pages and preserves both offline and remote edits', async ({ page, context }) => {
  await page.goto('/')
  await page.getByLabel('Username', { exact: true }).fill('test')
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password')
  await page.getByRole('button', { name: 'Open notebook' }).click()
  await page.getByRole('button', { name: 'New page', exact: false }).click()
  await page.getByRole('textbox', { name: 'New page path' }).fill('Projects/Field notes.md')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Filename' })).toHaveValue('Projects/Field notes')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.fill('Original version')
  await expect(page.getByText('All changes synced', { exact: true })).toBeVisible()
  const disk = await (await context.request.get('/api/pages')).json()
  const original = disk.find((p: { path: string }) => p.path === 'Projects/Field notes.md')
  await context.setOffline(true)
  await editor.fill('Local version')
  await expect(page.getByText('Offline · saved on this device', { exact: true })).toBeVisible()
  const response = await context.request.put('/api/pages', { data: { ...original, content: 'Remote version' } })
  expect(response.ok()).toBe(true)
  await context.setOffline(false)
  await page.getByRole('button', { name: 'Sync now', exact: false }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Both versions kept' })).toBeVisible()
  const synced = await (await context.request.get('/api/pages')).json()
  expect(synced).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: 'Projects/Field notes.md', content: 'Remote version' }),
    expect.objectContaining({ path: expect.stringContaining('Projects/Field notes (conflict '), content: 'Local version' }),
  ]))
  await page.getByRole('textbox', { name: 'Filename' }).fill('Cancelled')
  await page.getByRole('textbox', { name: 'Filename' }).press('Escape')
  await expect(page.getByRole('textbox', { name: 'Filename' })).toHaveValue('Projects/Field notes')
  await page.getByRole('textbox', { name: 'Filename' }).fill('Archive/Field notes')
  await page.getByRole('textbox', { name: 'Filename' }).press('Enter')
  await expect(page.getByText('All changes synced', { exact: true })).toBeVisible()
  const moved = await (await context.request.get('/api/pages')).json()
  expect(moved.some((p: { path: string }) => p.path === 'Projects/Field notes.md')).toBe(false)
  expect(moved).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'Archive/Field notes.md', content: 'Remote version' })]))
  await page.getByRole('textbox', { name: 'Filename' }).fill('Archive/Field notes.txt')
  await page.getByRole('textbox', { name: 'Filename' }).press('Enter')
  await expect(page.getByText('All changes synced', { exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Filename' })).toHaveValue('Archive/Field notes.txt')
  const renamed = await (await context.request.get('/api/pages')).json()
  expect(renamed).toEqual(expect.arrayContaining([expect.objectContaining({ path: 'Archive/Field notes.txt.md', content: 'Remote version' })]))
  page.once('dialog', dialog => dialog.accept())
  await page.getByLabel('Page actions', { exact: true }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('All changes synced', { exact: true })).toBeVisible()
  const deleted = await (await context.request.get('/api/pages')).json()
  expect(deleted.some((p: { path: string }) => p.path === 'Archive/Field notes.txt.md')).toBe(false)
})

test('keeps formatting rendered on the active line in a compact dark workspace', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Username', { exact: true }).fill('test')
  await page.getByLabel('Password', { exact: true }).fill('a-long-test-password')
  await page.getByRole('button', { name: 'Open notebook' }).click()
  await page.getByRole('button', { name: 'New page', exact: true }).click()
  await page.getByRole('textbox', { name: 'New page path' }).fill('Editing.md')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Filename' })).toHaveValue('Editing')
  const editor = page.getByRole('textbox', { name: 'Markdown editor' })
  await editor.click()
  await page.keyboard.type('**bold text*')
  await page.keyboard.type('*')
  await expect(page.locator('.md-strong')).toHaveCSS('font-weight', '700')
  await expect(page.locator('.md-syntax')).toHaveCount(2)
  await expect(page.locator('.md-syntax').first()).toHaveCSS('color', 'rgb(220, 133, 133)')
  await editor.press('Enter')
  await editor.press('Enter')
  await page.keyboard.type('Last line')
  await expect(page.locator('.md-strong')).toHaveText('bold text')
  await expect(page.locator('.cm-line').filter({ hasText: /^Last line$/ })).toHaveCSS('font-weight', '400')
  await expect(page.locator('.md-syntax')).toHaveCount(0)
  await page.locator('.md-strong').click()
  await expect(page.locator('.md-strong')).toHaveText('**bold text**')
  await expect(page.locator('.md-strong')).toHaveCSS('font-weight', '700')
  await expect(page.locator('.md-syntax')).toHaveCount(2)
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe('dark')
  const layout = await page.locator('.markdown-editor').boundingBox()
  expect(layout!.width).toBeLessThanOrEqual(820)
  await page.screenshot({ path: test.info().outputPath('dark-editor.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.getByRole('textbox', { name: 'Filename' })).toBeVisible()
  await page.getByRole('button', { name: 'Toggle pages' }).click()
  await expect(page.getByRole('button', { name: 'New page', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await page.screenshot({ path: test.info().outputPath('mobile-sidebar.png') })
  await page.getByRole('button', { name: 'Close pages', exact: true }).click({ position: { x: 350, y: 400 } })
  await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('mobile-editor.png') })
})
