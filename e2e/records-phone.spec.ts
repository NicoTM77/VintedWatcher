import { expect, expectNoSidewaysScrolling, signInQuickly, test } from './app.ts'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, settings: { REQUIRE_2FA: 'false' } })

test('buy an item, add the receipt, sell it and follow the parcel', async ({ page, server }) => {
  await signInQuickly(page, server)
  const png = await page.screenshot()
  await expect(page.getByText('Im Moment ist nichts zu tun.')).toBeVisible()
  await page.getByRole('link', { name: 'Einkauf erfassen' }).click()

  await page.getByLabel('Titel').fill('Testjacke blau')
  await page.getByText('Erhalten', { exact: true }).click()
  await page.getByLabel('Preis', { exact: true }).fill('12,5x')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByLabel('Preis', { exact: true })).toBeFocused()
  await page.getByLabel('Preis', { exact: true }).fill('12,50')
  await page.getByLabel('Versand', { exact: true }).fill('3')
  await page.getByLabel('Käuferschutz oder andere Gebühr').fill('1,33')
  await expect(page.getByRole('status').filter({ hasText: '16,83' })).toBeVisible()
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/purchase-form-phone.png', fullPage: true })
  await page.getByRole('button', { name: 'Speichern' }).click()

  await expect(page.getByRole('heading', { name: 'Testjacke blau' })).toBeVisible()
  await expect(page.getByText('Beleg fehlt')).toBeVisible()
  await expect(page.getByText('Foto aufnehmen')).toBeVisible()
  await page
    .getByLabel('Datei auswählen')
    .setInputFiles({ name: 'beleg.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByText('beleg.png')).toBeVisible()
  await expect(page.getByText('Beleg fehlt')).toHaveCount(0)
  await page.getByText('Änderungsverlauf').click()
  await expect(page.getByText('Datei hinzugefügt')).toBeVisible()
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/purchase-phone.png', fullPage: true })

  await page.getByRole('link', { name: /Testjacke blau/ }).click()
  await page.getByRole('link', { name: 'Verkaufen' }).click()
  await page.getByLabel('Angebotspreis').fill('30')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Angeboten', { exact: true }).first()).toBeVisible()

  // The next steps work directly from the list.
  const nav = page.getByRole('navigation')
  await nav.getByRole('link', { name: 'Verkäufe' }).click()
  await page.getByRole('button', { name: 'Testjacke blau: Verkauft' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Verkaufspreis')).toHaveValue('30,00')
  await dialog.getByLabel('Verkaufspreis').fill('28')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(dialog).toHaveCount(0)
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/sales-phone.png' })

  await page.getByRole('link', { name: /Testjacke blau/ }).click()
  await page
    .getByLabel('Datei auswählen')
    .setInputFiles({ name: 'etikett.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByText('Dieselbe Datei ist schon an anderer Stelle abgelegt')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Versandetikett: Öffnen' })).toBeVisible()
  await nav.getByRole('link', { name: 'Übersicht' }).click()
  await expect(page.getByRole('link', { name: 'Pakete zu versenden 1' })).toBeVisible()
  await page.screenshot({ path: 'test-results/overview-filled-phone.png' })
  await page.getByRole('link', { name: 'Pakete zu versenden 1' }).click()

  for (const step of ['Versendet', 'Angekommen', 'Geld erhalten']) {
    await nav.getByRole('link', { name: 'Verkäufe' }).click()
    await page.getByRole('button', { name: `Testjacke blau: ${step}` }).click()
  }
  await expect(page.getByText('Abgeschlossen', { exact: true }).last()).toBeVisible()
  await page.getByRole('link', { name: /Testjacke blau/ }).click()
  await expect(page.getByText('Gutgeschriebener Betrag')).toBeVisible()
  await page.screenshot({ path: 'test-results/sale-phone.png', fullPage: true })
})
