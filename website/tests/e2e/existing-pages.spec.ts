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

test('coverage distributions work without publishing the task-level snapshot', async ({ page }) => {
  const legacyAsset = await page.request.get('data/quality/coverage.json', {
    headers: { Accept: 'application/json' },
  })
  expect(legacyAsset.status()).toBe(404)
  await page.goto('#/quality?level=L3')
  const chart = page.getByRole('img', { name: 'coverage-distributions visualization' })
  await expect(chart).toBeVisible()
  await expect(page.getByText(/tasks measured/)).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Coverage metric' }).selectOption({
    label: 'Branch coverage',
  })
  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption({ label: 'Go' })
  const branchPanel = page.locator('section').filter({
    has: page.getByRole('heading', { name: 'Branch coverage distributions' }),
  })
  await expect(
    branchPanel.getByText('Go branch coverage is unavailable.', { exact: false }),
  ).toBeVisible()
  await expect(branchPanel.getByText('No data available')).toBeVisible()
  await expect(branchPanel.getByText(/tasks measured/)).toHaveCount(0)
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
