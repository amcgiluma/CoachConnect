import { expect, test } from '@playwright/test'

test('cambia la apariencia con el teclado y recuerda la elección al recargar', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => localStorage.setItem('coachconnect-language', 'es'))
  await page.goto('/')

  const root = page.locator('html')
  const appearance = page.getByRole('combobox', { name: 'Apariencia' })
  await expect(appearance).toHaveValue('system')
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(root).toHaveCSS('color-scheme', 'dark')

  await page.getByRole('link', { name: 'Volver a CoachConnect' }).focus()
  await page.keyboard.press('Tab')
  await expect(appearance).toBeFocused()
  await appearance.press('ArrowDown')
  await expect(appearance).toHaveValue('light')
  await expect(root).toHaveCSS('color-scheme', 'light')

  await page.reload()
  await expect(appearance).toHaveValue('light')
  await expect(root).toHaveAttribute('data-theme', 'light')

  await appearance.selectOption('dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(root).toHaveAttribute('data-theme', 'dark')

  await appearance.selectOption('system')
  await expect(root).toHaveAttribute('data-theme', 'light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(root).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('button', { name: 'Entrar', exact: true })).toBeInViewport()
  await page.getByRole('radio', { name: 'Fitness & fuerza' }).click()
  await page.getByRole('button', { name: 'Buscar entrenadores' }).click()
  await expect(page.getByRole('heading', { name: '¿Qué tipo de entrenamiento buscas?' })).toHaveCSS('color', 'rgb(242, 243, 236)')
})
