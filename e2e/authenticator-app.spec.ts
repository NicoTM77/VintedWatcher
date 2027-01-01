import {
  createAccount,
  enterPassword,
  expect,
  expectNoSidewaysScrolling,
  PASSWORD,
  test,
  totp,
} from './app.ts'

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true })

test('set up on a phone with an authenticator app, then sign in with code and recovery code', async ({
  page,
  server,
}) => {
  await createAccount(page, server)
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/enroll-phone.png', fullPage: true })

  await page.getByRole('button', { name: 'Authenticator-App einrichten' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Passwort').fill(PASSWORD)
  await dialog.getByRole('button', { name: 'Weiter' }).click()
  const secret = await dialog.getByTestId('totp-secret').innerText()
  await dialog.getByLabel('Code', { exact: true }).fill('000000')
  await dialog.getByRole('button', { name: 'Weiter' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Der Code ist falsch oder abgelaufen.')
  await dialog.getByLabel('Code', { exact: true }).fill(totp(secret))
  await dialog.getByRole('button', { name: 'Weiter' }).click()

  await expect(dialog.getByText('Mit diesen Codes kommst du in dein Konto')).toBeVisible()
  const recoveryCode = await dialog.getByRole('listitem').first().innerText()
  await dialog.getByRole('button', { name: 'Ich habe sie gesichert' }).click()
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/overview-phone.png' })

  const signOut = async () => {
    await page.getByRole('link', { name: 'Einstellungen', exact: true }).click()
    await page.getByRole('button', { name: 'Abmelden' }).click()
    await expect(page.getByRole('heading', { name: 'Anmelden' })).toBeVisible()
  }
  await signOut()
  await page.screenshot({ path: 'test-results/login-phone.png' })
  await enterPassword(page)
  await page.getByLabel('Code', { exact: true }).fill(totp(secret))
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()

  await signOut()
  await enterPassword(page)
  await page.getByRole('button', { name: 'Wiederherstellungscode verwenden' }).click()
  await page.getByLabel('Wiederherstellungscode').fill(recoveryCode)
  await page.getByRole('button', { name: 'Anmelden' }).click()
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible()

  await page.getByRole('link', { name: 'Einstellungen', exact: true }).click()
  await expect(page.getByText('Anmeldung fehlgeschlagen')).toHaveCount(0)
  await expect(page.getByText('Angemeldet')).toHaveCount(3)
  await expectNoSidewaysScrolling(page)
  await page.screenshot({ path: 'test-results/settings-phone.png', fullPage: true })
})
