import { expect, test } from '@playwright/test'

test('benchmark routes load under the GitHub Pages base path', async ({ page }) => {
  for (const [route, heading] of [
    ['#/', 'PolyCodeEval at a glance'],
    ['#/dataset', 'Dataset Explorer'],
    ['#/results', 'Results Explorer'],
    ['#/tasks', 'Task Explorer'],
    ['#/quality', 'Quality & Coverage'],
    ['#/statistics', 'Statistical Analysis'],
    ['#/tokens', 'Token & Cost'],
    ['#/prompts', 'Prompts & Reproduction'],
  ]) {
    await page.goto(route)
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible()
  }
})

test('paginated tables expose 20, 50, and 100 row sizes', async ({ page }) => {
  await page.goto('#/tasks')
  const pageSize = page.getByLabel('Rows per page')
  await expect(pageSize).toBeVisible()
  await expect(pageSize.locator('option')).toHaveText(['20', '50', '100'])
})

test('coverage separates measured values from unavailable tasks', async ({ page }) => {
  await page.goto('#/quality?level=L3')
  await expect(page.getByText('2250 of 2324 tasks measured · 74 unavailable')).toBeVisible()
  await page.getByRole('combobox', { name: 'Coverage metric' }).selectOption({
    label: 'Branch coverage',
  })
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption({ label: 'Go' })
  await expect(page.getByText('0 of 464 tasks measured · 464 unavailable')).toBeVisible()
  await expect(page.getByText('Go branch coverage is unavailable.', { exact: false })).toBeVisible()
})

test('prompt quality shows one row per task with three scores and a sortable average', async ({
  page,
}) => {
  await page.goto('#/quality?level=L2&project=graph-cpp')
  const first = page.getByRole('row').filter({ hasText: 'cpp/graph-cpp/L2_am_graph' })
  await expect(first).toHaveCount(1)
  const table = page.getByRole('table').filter({ has: first })
  await expect(table.getByRole('columnheader')).toHaveText([
    'Task',
    'Level',
    'Language',
    'Project',
    'Claude Sonnet 4.6',
    'DeepSeek-V4-Pro',
    'GPT-5.4',
    'Average score',
  ])
  const scoreCells = first.getByRole('cell')
  await expect(scoreCells.nth(7)).toBeVisible()
  const displayed = (await scoreCells.allTextContents()).slice(-4).map(Number)
  expect(displayed[3]).toBeCloseTo((displayed[0] + displayed[1] + displayed[2]) / 3, 2)

  await page.getByRole('combobox', { name: 'Chart judge' }).selectOption({ label: 'GPT-5.4' })
  await expect(first.getByRole('cell')).toHaveCount(8)
  await table.getByRole('columnheader', { name: 'Average score' }).click()
  const ordered = await table.locator('tbody tr td:last-child').allTextContents()
  expect(ordered.map(Number)).toEqual(ordered.map(Number).sort((a, b) => a - b))
})
