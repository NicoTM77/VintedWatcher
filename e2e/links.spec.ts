import type { Page } from '@playwright/test'
import { expect, expectNoSidewaysScrolling, signInQuickly, test } from './app.ts'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true, settings: { REQUIRE_2FA: 'false' } })

const open = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true }).click()
async function buy(page: Page, title: string) {
  await open(page, 'Einkäufe')
  await page.getByRole('link', { name: 'Einkauf erfassen' }).click()
  await page.getByLabel('Titel').fill(title)
  await page.getByText('Zum Verkaufen vormerken').click()
  await page.getByText('Erhalten', { exact: true }).click()
  await page.getByLabel('Preis', { exact: true }).fill('12,50')
  await page.getByLabel('Versand', { exact: true }).fill('3')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await expect(page.getByText('Einzustellen', { exact: true })).toBeVisible()
}
async function sellUnrecorded(page: Page, title: string, purchase = '') {
  await open(page, 'Verkäufe')
  await page.getByRole('link', { name: 'Verkauf erfassen' }).click()
  await page.getByLabel('Oder ein Artikel, der noch nicht erfasst ist').fill(title)
  await page.getByRole('button', { name: 'Hinzufügen' }).click()
  await page.getByLabel('Einkauf', { exact: true }).selectOption(purchase)
  await page.getByLabel('Status').selectOption('send_pending')
  await page.getByLabel('Verkaufspreis').fill('28')
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/sale-unrecorded-phone.png', fullPage: true })
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}

test('connect bought and sold items and compare the prices', async ({ page, server }) => {
  await signInQuickly(page, server)
  const dialog = page.getByRole('dialog')
  const missing = page.getByText('Einkauf fehlt', { exact: true })

  // The reminder created with the purchase leads straight to the offer.
  await buy(page, 'Lampe rot')
  await open(page, 'Übersicht')
  await page.getByRole('link', { name: 'Artikel einzustellen 1' }).click()
  await page.getByRole('button', { name: 'Lampe rot: Anbieten' }).click()
  await dialog.getByLabel('Angebotspreis').fill('30')
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(dialog).toHaveCount(0)
  await open(page, 'Verkäufe')
  await expect(page.getByRole('button', { name: 'Lampe rot: Verkauft' })).toBeVisible()

  // Linked from the sale.
  await buy(page, 'Vase blau')
  await sellUnrecorded(page, 'Blaue Vase')
  await expect(missing).toBeVisible()
  await page.screenshot({ path: 'test-results/sale-unlinked-phone.png', fullPage: true })
  await page.getByRole('button', { name: 'Mit Einkauf verknüpfen' }).click()
  await dialog.getByRole('button', { name: /Vase blau/ }).click()
  await page.screenshot({ path: 'test-results/link-dialog-phone.png' })
  await dialog.getByRole('button', { name: 'Verknüpfen', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(missing).toHaveCount(0)
  await expect(page.getByText('15,50 €').first()).toBeVisible()
  await expect(
    page.getByText('Mit Versand und Gebühren hast du 15,50 € bezahlt, dann bleiben 12,50 €.'),
  ).toBeVisible()
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/sale-linked-phone.png', fullPage: true })

  // Linked from the bought item.
  await sellUnrecorded(page, 'Rundes Testbild')
  await buy(page, 'Testbild')
  await page.getByRole('link', { name: /Testbild/ }).click()
  await page.getByRole('button', { name: 'Mit Verkauf verknüpfen' }).click()
  await dialog.getByRole('button', { name: /Rundes Testbild/ }).click()
  await dialog.getByRole('button', { name: 'Verknüpfen', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Verkauft', { exact: true })).toBeVisible()
  await expect(page.getByText('Differenz')).toBeVisible()

  // Things that were never bought, set while adding the sale or afterwards.
  await sellUnrecorded(page, 'Geschenkte Uhr', 'gift')
  await expect(page.getByText('Kein Einkauf vorhanden: Geschenk')).toBeVisible()
  await expect(missing).toHaveCount(0)
  await sellUnrecorded(page, 'Alter Stuhl')
  await expect(missing).toBeVisible()
  await open(page, 'Übersicht')
  await page.getByRole('link', { name: 'Verkäufe ohne Einkauf 1' }).click()
  await page.getByRole('link', { name: /Alter Stuhl/ }).click()
  await page.getByRole('button', { name: 'Kein Einkauf vorhanden' }).click()
  await dialog.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByText('Kein Einkauf vorhanden: Eigener Privatbesitz')).toBeVisible()
  await expect(missing).toHaveCount(0)

  await open(page, 'Verkäufe')
  await expect(page.getByText('Differenz 15,50 €')).toHaveCount(2)
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/sales-trade-phone.png', fullPage: true })
})
