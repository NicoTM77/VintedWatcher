import { addAuthenticator, createAccount, enterPassword, expect, test } from './app.ts'

test('set up with a passkey, which is then needed for every login', async ({ page, server, browser }) => {
  await addAuthenticator(page)
  await createAccount(page, server)
  await page.getByLabel('Name, zum Beispiel iPhone').fill('Testgerät')
  await page.getByRole('button', { name: 'Passkey hinzufügen' }).click()
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()

  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click()
  await expect(page.getByText('Testgerät')).toBeVisible()
  await page.getByRole('button', { name: 'Abmelden' }).click()

  // The password alone must not be enough.
  await enterPassword(page)
  await expect(page.getByText('Dein Konto ist mit einem Passkey geschützt')).toBeVisible()
  expect((await page.request.get(`${server.url}/api/v1/sessions`)).status()).toBe(403)
  await page.getByRole('button', { name: 'Mit Passkey anmelden' }).click()
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()

  // Three wrong passwords from somewhere else show up as a notice.
  const stranger = await browser.newContext()
  for (let i = 0; i < 3; i++) {
    const res = await stranger.request.post(`${server.url}/api/auth/sign-in/email`, {
      headers: { origin: server.url },
      data: { email: 'owner@example.test', password: `wrong password ${i}` },
    })
    expect(res.status()).toBe(401)
  }
  await stranger.close()
  await page.reload()
  await expect(page.getByText('3 fehlgeschlagene Anmeldungen')).toBeVisible()
  await page.screenshot({ path: 'test-results/notice-desktop.png' })
  await page.getByRole('button', { name: 'Das war ich' }).click()
  await expect(page.getByText('3 fehlgeschlagene Anmeldungen')).toHaveCount(0)

  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click()
  await page.getByLabel('Sprache').selectOption('en')
  await expect(page.getByRole('heading', { name: 'Login history' })).toBeVisible()
  await expect(page.getByText('Login failed')).toHaveCount(3)
  await expect(page.getByText('Password correct, second factor requested')).toHaveCount(1)
  await expect(page.getByText('This device')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'End all others' })).toHaveCount(0)
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: 'test-results/settings-desktop-dark.png', fullPage: true })

  await page.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('heading', { name: 'Protect your account' })).toBeVisible()
})
