import { expect, expectNoSidewaysScrolling, signInQuickly, test } from './app.ts'

test.use({ viewport: { width: 1440, height: 800 }, settings: { REQUIRE_2FA: 'false' } })

/** A small but valid PDF with one line of text. */
function pdf(text: string) {
  const content = `BT /F1 24 Tf 40 100 Td (${text}) Tj ET`
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${content.length}>>stream\n${content}\nendstream`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
  ]
  let out = '%PDF-1.4\n'
  const offsets = objects.map((body, i) => {
    const at = out.length
    out += `${i + 1} 0 obj${body}endobj\n`
    return String(at).padStart(10, '0')
  })
  const xref = out.length
  out += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${o} 00000 n \n`).join('')}`
  return Buffer.from(`${out}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
}

test('the table shows purchase, sale and receipts of every item', async ({ page, server }) => {
  await signInQuickly(page, server)
  const nav = page.getByRole('navigation')
  const png = await page.screenshot()
  await page.getByRole('link', { name: 'Einkauf erfassen' }).click()
  await page.getByLabel('Titel').fill('Lampe rot')
  await page.getByLabel('Gekauft über').selectOption('ebay')
  await page.getByText('Erhalten', { exact: true }).click()
  await page.getByLabel('Preis', { exact: true }).fill('12,50')
  await page.getByLabel('Versand', { exact: true }).fill('3')
  await page.getByLabel('Zahlungsart').selectOption('paypal')
  await page.getByLabel('Art des Verkäufers').selectOption('private')
  await page.getByLabel('Benutzername').fill('erika_test')
  await page.getByLabel('Name', { exact: true }).fill('Erika Beispiel')
  await page.getByLabel('Adresse').fill('Musterweg 1\n12345 Musterstadt')
  await page.getByText('Weitere Angaben').click()
  await page.getByLabel('Bestell- oder Artikelnummer').fill('T-4711')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.getByLabel('Art der Datei').selectOption('self_issued_receipt')
  // An own document can still be added instead of creating one.
  await page.getByRole('dialog').getByRole('button', { name: 'Abbrechen' }).click()
  await page
    .getByLabel('Datei auswählen')
    .setInputFiles({ name: 'eigenbeleg.pdf', mimeType: 'application/pdf', buffer: pdf('Eigenbeleg') })
  await expect(page.getByText('eigenbeleg.pdf')).toBeVisible()

  await page.getByRole('link', { name: /Lampe rot/ }).click()
  await page.getByRole('link', { name: 'Verkaufen' }).click()
  await page.getByLabel('Status').selectOption('send_pending')
  await page.getByLabel('Verkaufspreis').fill('28')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await page.getByLabel('Art der Datei').selectOption('receipt')
  await page
    .getByLabel('Datei auswählen')
    .setInputFiles({ name: 'verkauf.png', mimeType: 'image/png', buffer: png })
  await expect(page.getByText('verkauf.png')).toBeVisible()

  // A second purchase that lacks nearly everything.
  await nav.getByRole('link', { name: 'Einkäufe' }).click()
  await page.getByRole('link', { name: 'Einkauf erfassen' }).click()
  await page.getByLabel('Titel').fill('Vase')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: 'Vase' })).toBeVisible()

  await nav.getByRole('link', { name: 'Tabelle' }).click()
  const row = page.getByRole('row', { name: /Lampe rot/ })
  for (const text of ['eBay', 'Erika Beispiel', 'erika_test', 'Privatperson', 'T-4711', 'PayPal', '28,00 €'])
    await expect(row.getByRole('cell', { name: text, exact: true })).toBeVisible()
  await expect(page.getByRole('row', { name: /Vase/ }).getByText('Beleg fehlt')).toBeVisible()
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/table-desktop.png' })
  const area = page.getByRole('region', { name: 'Tabelle' })
  await area.evaluate((el) => el.scrollTo(el.scrollWidth, 0))
  await page.screenshot({ path: 'test-results/table-desktop-right.png' })

  await page.getByRole('button', { name: 'Exportieren' }).click()
  const dialog = page.getByRole('dialog')
  for (const [name, ending] of [
    ['Excel', 'xlsx'],
    ['CSV', 'csv'],
    ['PDF', 'pdf'],
  ] as const) {
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: new RegExp(`^${name}`) }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(new RegExp(`^VintedWatcher Tabelle [\\d-]+\\.${ending}$`))
    await file.saveAs(`test-results/export.${ending}`)
    await expect(dialog.getByText(`Erstellt: ${file.suggestedFilename()}`)).toBeVisible()
  }
  await page.screenshot({ path: 'test-results/export-dialog.png' })

  // A large export takes a while. The page shows that it is working, and it can be stopped.
  await page.route('**/table/export?*', () => {})
  await dialog.getByRole('button', { name: /^PDF/ }).click()
  await expect(dialog.getByText('Die Datei mit 2 Artikeln wird erstellt.')).toBeVisible()
  await page.screenshot({ path: 'test-results/export-working.png' })
  await dialog.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(dialog).toHaveCount(0)
  await page.unroute('**/table/export?*')
  await page.getByRole('button', { name: 'Exportieren' }).click()
  await expect(dialog.getByRole('button', { name: /^PDF/ })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Schließen' }).click()

  // The browser of the pipeline cannot show PDFs, so only the delivery is checked here.
  const own = row.getByRole('link', { name: 'Eigenbeleg' })
  await expect(own).toHaveAttribute('target', '_blank')
  const delivery = await own.evaluate(async (a: HTMLAnchorElement) => {
    const { headers } = await fetch(a.href)
    return [headers.get('content-type'), headers.get('content-disposition')?.split(';')[0]]
  })
  expect(delivery).toEqual(['application/pdf', 'inline'])

  const opened = page.waitForEvent('popup')
  await row.getByRole('link', { name: 'Beleg oder Screenshot' }).click()
  const tab = await opened
  await expect
    .poll(() => tab.evaluate(() => document.querySelector('img')?.naturalWidth ?? 0))
    .toBeGreaterThan(0)
  await tab.close()

  await page.setViewportSize({ width: 360, height: 740 })
  await area.evaluate((el) => el.scrollTo(300, 0))
  await expectNoSidewaysScrolling(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: 'test-results/table-phone.png' })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.getByLabel('Suchen').fill('erika')
  await expect(page.getByRole('row', { name: /Vase/ })).toHaveCount(0)
  await row.getByRole('link', { name: /^\d{4}-\d{4}$/ }).click()
  await expect(page.getByRole('heading', { name: 'Lampe rot' })).toBeVisible()
})
