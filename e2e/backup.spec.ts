import { stat } from 'node:fs/promises'
import { enterPassword, expect, expectNoSidewaysScrolling, IMAGE, signInQuickly, test } from './app.ts'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, settings: { REQUIRE_2FA: 'false' } })
test.skip(!IMAGE, 'the tools for backups are only in the image')

test('set up the backup from the notice and back up again', async ({ page, server }) => {
  await signInQuickly(page, server)
  const notice = page.getByRole('region', { name: 'Datensicherung' })
  await expect(notice).toContainText('noch nicht gesichert')
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/backup-notice-phone.png' })
  await notice.getByRole('link', { name: 'Zu den Einstellungen' }).click()
  await page.getByRole('button', { name: 'Datensicherung einrichten' }).click()
  await page.getByRole('button', { name: 'Sicherung starten' }).click()

  const now = page.getByRole('button', { name: 'Jetzt sichern' })
  await expect(now).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('jede Nacht um 03:00 Uhr')).toBeVisible()
  await now.click()
  await page.getByText('Letzte Sicherungen').click()
  await expect(page.getByText('Erfolgreich · 0 Dateien, davon 0 neu · von Hand gestartet')).toHaveCount(2, {
    timeout: 15_000,
  })
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/backup-phone.png', fullPage: true })

  await page.getByRole('navigation').getByRole('link', { name: 'Übersicht' }).click()
  await expect(page.getByRole('heading', { name: 'Zu erledigen' })).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('download a saved state, then go back to it and watch the progress', async ({ page, server }) => {
  await page.goto(server.url)
  await enterPassword(page)
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()
  const entry = {
    source: 'vinted',
    status: 'ordered',
    orderedOn: '2026-04-01',
    goodsCents: 500,
    items: [{ title: 'Nach der Sicherung' }],
  }
  const headers = { origin: server.url }
  expect((await page.request.post(`${server.url}/api/v1/purchases`, { headers, data: entry })).status()).toBe(
    201,
  )

  await page.goto(`${server.url}/settings`)
  await page.getByText('Gespeicherte Stände').click()
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Herunterladen' }).first().click()
  const file = await downloading
  expect(file.suggestedFilename()).toMatch(/^vintedwatcher-.*\.tar$/)
  expect((await stat(await file.path())).size).toBeGreaterThan(10_000)
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/backup-copies-phone.png' })

  await page.getByRole('button', { name: 'Wiederherstellen' }).first().click()
  const dialog = page.getByRole('dialog')
  const go = dialog.getByRole('button', { name: 'Wiederherstellen' })
  await expect(go).toBeDisabled()
  await dialog.getByLabel('Das habe ich verstanden').check()
  await page.screenshot({ path: 'test-results/restore-dialog-phone.png' })
  await go.click()
  await expect(page.getByText('Die App ist gesperrt, bis das erledigt ist')).toBeVisible()
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/restore-phone.png' })
  await expect(page.getByRole('heading', { name: 'Wiederhergestellt', exact: true })).toBeVisible({
    timeout: 20_000,
  })
  await page.screenshot({ path: 'test-results/restored-phone.png' })
  await page.getByRole('button', { name: 'Weiter' }).click()

  await enterPassword(page)
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()
  await page.getByRole('navigation').getByRole('link', { name: 'Einkäufe' }).click()
  await expect(page.getByText('Noch keine Einkäufe').or(page.getByText('Nach der Sicherung'))).toBeVisible()
  await expect(page.getByText('Nach der Sicherung')).toHaveCount(0)
})
