import type { Page } from '@playwright/test'
import type { ListingResult } from '../packages/shared/src/index.ts'
import { expect, expectNoSidewaysScrolling, signInQuickly, test } from './app.ts'

test.use({ viewport: { width: 1280, height: 900 }, settings: { REQUIRE_2FA: 'false' } })

const URL_ = 'https://www.vinted.de/items/1234567-blaue-kanne'
const PHOTO =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
// The server answers of the test are invented, because tests must not contact Vinted or eBay.
const found: ListingResult = {
  source: 'vinted',
  sourceUrl: URL_,
  externalId: '1234567',
  existing: null,
  problem: null,
  photo: PHOTO,
  listing: {
    title: 'Blaue Kanne',
    description: 'Schöne Kanne aus Ton',
    brand: 'Muster',
    category: 'Home / Kannen',
    size: null,
    color: 'Blau',
    condition: 'Gut',
    goodsCents: 1600,
    shippingCents: 299,
    feeCents: 150,
    listed: { from: '2026-02-01', to: '2026-02-08' },
    original: null,
    supplierVatType: 'private',
    supplierUsername: 'erika_test',
    supplierName: null,
    supplierAddress: null,
  },
}

test('a link fills in the purchase and always gives an answer', async ({ page, server }) => {
  await signInQuickly(page, server)
  let answer: ListingResult = { ...found, problem: 'refused', listing: null, photo: null }
  let respond = () => {}
  await page.route('**/api/v1/listing', async (route) => {
    await new Promise<void>((resolve) => {
      respond = resolve
    })
    await route.fulfill({ json: answer })
  })

  await page.getByRole('navigation').getByRole('link', { name: 'Einkäufe' }).click()
  await page.getByRole('link', { name: 'Per Link erfassen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Einkauf per Link erfassen' })
  const link = dialog.getByLabel('Link von Vinted oder eBay')
  await expect(link).toBeFocused()

  // While reading there is always something to see, also when it takes long.
  await link.fill(URL_)
  await link.press('Enter')
  await expect(dialog.getByRole('status')).toContainText('Die Anzeige wird gelesen')
  await expect(dialog.getByRole('button', { name: 'Wird gelesen' })).toBeDisabled()
  await page.screenshot({ path: 'test-results/link-reading.png' })
  await expect(dialog.getByRole('status')).toContainText('länger als üblich')

  respond()
  await expect(dialog.getByRole('alert')).toContainText('hat die Anfrage abgelehnt')
  await expect(dialog.getByRole('status')).toHaveCount(0)
  await page.screenshot({ path: 'test-results/link-refused.png' })

  answer = found
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click()
  await expect(dialog.getByRole('status')).toBeVisible()
  respond()
  await expect(dialog).toHaveCount(0)

  const summary = page.getByRole('region', { name: 'Aus der Anzeige' })
  await expect(summary.getByRole('status')).toHaveText('Angaben von Vinted übernommen')
  await expect(summary).toContainText('Nicht in der Anzeige: Name des Verkäufers, Adresse des Verkäufers.')
  await expect(summary.getByRole('img')).toBeVisible()
  await expect(page.getByLabel('Titel')).toHaveValue('Blaue Kanne')
  await expect(page.getByLabel('Preis', { exact: true })).toHaveValue('16,00')
  await expect(page.getByLabel('Versand', { exact: true })).toHaveValue('2,99')
  await expect(page.getByLabel('Käuferschutz')).toHaveValue('1,50')
  await expect(page.getByText('20,49 €')).toBeVisible()
  await expect(page.getByLabel('Benutzername')).toHaveValue('erika_test')
  await expect(page.getByLabel('Art des Verkäufers')).toHaveValue('private')
  await page.screenshot({ path: 'test-results/link-form-desktop.png' })
  await page.setViewportSize({ width: 360, height: 740 })
  await expectNoSidewaysScrolling(page)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: 'test-results/link-form-phone.png' })

  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: 'Blaue Kanne' })).toBeVisible()
  await expect(page.getByRole('link', { name: /vinted\.de/ })).toHaveAttribute('href', URL_)
  await page
    .getByRole('main')
    .getByRole('link', { name: /Blaue Kanne/ })
    .click()
  await expect(page.getByText('Schöne Kanne aus Ton')).toBeVisible()
  await expect(page.getByText('Anzeige 1234567.png')).toBeVisible()
})

/** The tests share a server, so the account can exist already. */
async function openSignedIn(page: Page, server: { url: string; setupCode: string }) {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto(server.url)
  if (await page.getByLabel('Einrichtungscode').isVisible()) await signInQuickly(page, server)
  else {
    const headers = { origin: server.url }
    const data = { email: 'owner@example.test', password: 'correct horse battery' }
    await page.request.post(`${server.url}/api/auth/sign-in/email`, { headers, data })
    await page.goto(server.url)
  }
}

test('going on by hand, and a listing that was recorded before', async ({ page, server }) => {
  await openSignedIn(page, server)
  const { id } = await (
    await page.request.post(`${server.url}/api/v1/purchases`, {
      headers: { origin: server.url },
      data: {
        source: 'ebay',
        status: 'ordered',
        orderedOn: '2026-03-01',
        externalId: '123456789012',
        items: [{ title: 'Alte Kanne' }],
      },
    })
  ).json()

  // These two answers come from the real server, which does not need eBay or Vinted for them.
  await page.getByRole('link', { name: 'Einkauf per Link erfassen' }).click()
  const dialog = page.getByRole('dialog')
  const link = dialog.getByLabel('Link von Vinted oder eBay')
  await link.fill('https://example.test/kanne')
  await dialog.getByRole('button', { name: 'Anzeige auslesen' }).click()
  await expect(dialog.getByRole('alert')).toContainText('kein Link zu einer Anzeige')
  await link.fill('Schau mal https://www.ebay.de/itm/123456789012?hash=1')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await link.press('Enter')
  await expect(dialog.getByRole('alert')).toContainText('noch nicht eingerichtet')
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/link-phone.png' })
  await dialog.getByRole('button', { name: 'Von Hand ausfüllen' }).click()

  const summary = page.getByRole('region', { name: 'Aus der Anzeige' })
  await expect(summary).toContainText('Nur Link und Artikelnummer sind ausgefüllt')
  await expect(page.getByLabel('Gekauft über')).toHaveValue('ebay')
  await summary.getByRole('link', { name: /Alte Kanne/ }).click()
  await expect(page).toHaveURL(new RegExp(id))

  // Closing the dialog leads back to the list.
  await page.goto(`${server.url}/purchases/new?link=true`)
  await page.getByRole('button', { name: 'Abbrechen' }).click()
  await expect(page.getByRole('heading', { name: 'Einkäufe' })).toBeVisible()
})

test('a link fills in the edit form of a sale, and only saving changes it', async ({ page, server }) => {
  await openSignedIn(page, server)
  const headers = { origin: server.url }
  const send = async (path: string, data: object) =>
    (await page.request.post(`${server.url}/api/v1/${path}`, { headers, data })).json()
  const read = async (path: string) => (await page.request.get(`${server.url}/api/v1/${path}`)).json()
  const bought = await send('purchases', {
    source: 'local',
    status: 'received',
    orderedOn: '2026-01-02',
    receivedOn: '2026-01-02',
    goodsCents: 500,
    items: [{ title: 'Kanne vom Flohmarkt', color: 'Grün' }],
  })
  const itemId = bought.itemIds[0]
  const [account] = await read('sales-accounts')
  const { id } = await send('sales', {
    salesAccountId: account.id,
    status: 'offered',
    offeredOn: '2026-03-01',
    askingCents: 1200,
    listingTitle: 'Alter Titel',
    items: [{ itemId }],
  })
  const itemBefore = await read(`items/${itemId}`)
  const saleBefore = await read(`sales/${id}`)
  await page.route('**/api/v1/listing', (route) => route.fulfill({ json: found }))

  await page.goto(`${server.url}/sales/${id}`)
  await expectNoSidewaysScrolling(page)
  await page.getByRole('link', { name: 'Per Link ergänzen' }).click()
  const dialog = page.getByRole('dialog', { name: 'Verkauf per Link ergänzen' })
  const enrich = async () => {
    await dialog.getByLabel('Link von Vinted oder eBay').fill(URL_)
    await dialog.getByRole('button', { name: 'Anzeige auslesen' }).click()
    await expect(dialog).toHaveCount(0)
  }
  await enrich()

  const summary = page.getByRole('region', { name: 'Aus der Anzeige' })
  await expect(summary).toContainText('Noch ist nichts gespeichert')
  await expect(summary.locator('del')).toHaveText(['Alter Titel', '12,00 €', /1\.\s?0?3\.\s?2026/])
  await expect(summary).toContainText('(ungefähr)')
  await expect(page.getByLabel('Titel deiner Anzeige')).toHaveValue('Blaue Kanne')
  await expect(page.getByLabel('Angebotspreis')).toHaveValue('16,00')
  await expect(page.getByLabel('Angeboten am')).toHaveValue('2026-02-08')
  await expect(page.getByLabel('Link zur Anzeige')).toHaveValue(URL_)
  await expect(page.getByLabel('Bestell- oder Artikelnummer')).toHaveValue('1234567')
  await page.screenshot({ path: 'test-results/enrich-phone.png', fullPage: true })
  await expectNoSidewaysScrolling(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.screenshot({ path: 'test-results/enrich-desktop.png' })

  // Leaving without saving changes nothing.
  await page.goto(`${server.url}/sales/${id}`)
  await expect(page.getByRole('heading', { name: 'Alter Titel' })).toBeVisible()
  await page.screenshot({ path: 'test-results/enrich-button.png' })
  expect(await read(`sales/${id}`)).toEqual(saleBefore)

  // What was read can still be changed by hand before saving.
  await page.getByRole('link', { name: 'Per Link ergänzen' }).click()
  await enrich()
  await page.getByLabel('Angebotspreis').fill('15')
  await page.getByRole('button', { name: 'Speichern' }).click()
  await expect(page.getByRole('heading', { name: 'Blaue Kanne' })).toBeVisible()
  await expect(page.getByText('Anzeige 1234567.png')).toBeVisible()
  expect(await read(`sales/${id}`)).toMatchObject({
    listingTitle: 'Blaue Kanne',
    askingCents: 1500,
    offeredOn: '2026-02-08',
    listingUrl: URL_,
    externalId: '1234567',
    status: 'offered',
  })
  expect(await read(`items/${itemId}`)).toEqual(itemBefore)

  // The second time everything fits, and the photo is not attached twice.
  await page.getByRole('link', { name: 'Per Link ergänzen' }).click()
  await enrich()
  await expect(summary.locator('del')).toHaveText(['15,00 €'])
  await expect(summary.getByLabel('Foto der Anzeige anhängen')).not.toBeChecked()
})
