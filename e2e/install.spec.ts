import { expect, signInQuickly, test } from './app.ts'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, settings: { REQUIRE_2FA: 'false' } })

test('the app can be installed and tells about a new version', async ({ page, server }) => {
  await signInQuickly(page, server)
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // Test windows are private ones, which never install anything.
  expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([])
  for (const icon of ['/apple-touch-icon.png', '/icon-192.png', '/icon-512.png', '/icon-maskable.png'])
    expect((await page.request.get(server.url + icon)).headers()['content-type']).toBe('image/png')

  await expect(page.getByText('Eine neue Version ist bereit.')).toHaveCount(0)
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')))
  await expect(page.getByText('Eine neue Version ist bereit.')).toBeVisible()
  await page.getByRole('button', { name: 'Neu laden' }).click()
  await expect(page.getByText('Eine neue Version ist bereit.')).toHaveCount(0)

  // What the browser offers is used for the button.
  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click()
  await page.evaluate(() => {
    const offer = Object.assign(new Event('beforeinstallprompt'), {
      prompt: async () => window.dispatchEvent(new Event('appinstalled')),
    })
    window.dispatchEvent(offer)
  })
  await page.getByRole('button', { name: 'App installieren' }).click()
  await expect(page.getByText('Die App ist auf diesem Gerät installiert.')).toBeVisible()
})

test.describe('on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/604.1' })
  test('the settings explain how to add the app', async ({ page, server }) => {
    await signInQuickly(page, server)
    await page.getByRole('link', { name: 'Einstellungen', exact: true }).click()
    await expect(page.getByText('Wähle „Zum Home-Bildschirm“')).toBeVisible()
    await page.screenshot({ path: 'test-results/install-phone.png' })
  })
})
