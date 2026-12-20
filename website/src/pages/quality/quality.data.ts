import { normalizeCoverage, normalizePromptQuality } from '../../shared/lib/benchmark'
import { useJson } from '../../shared/hooks/data'
import { unique } from '../../shared/hooks/query'
import type { CoverageRow, PromptQualityRow } from '../../shared/types/benchmark'
import {
  promptQualityJudges,
  type CommunityQualityRow,
  type CoverageDistribution,
  type PromptQualitySummary,
  type PromptQualityTaskRow,
  type QualityFilters,
  type QualityPageData,
} from './quality.types'

const normalizeCommunityQuality = (raw: unknown): CommunityQualityRow[] => {
  const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const records = Array.isArray(value.records) ? value.records : []
  return records.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    if (row.language || !row.qualityEligible) return []
    const optional = (field: string) => (row[field] == null ? null : Number(row[field]))
    return [
      {
        submissionId: String(row.submissionId ?? ''),
        submitter: String(row.submitter ?? ''),
        level: String(row.level ?? ''),
        method: String(row.method ?? ''),
        model: String(row.model ?? ''),
        coverageRate: Number(row.coverageRate ?? 0),
        correctness: optional('correctness'),
        faithfulness: optional('faithfulness'),
        architecture: optional('architecture'),
        health: optional('health'),
        overall: optional('overall'),
      },
    ]
  })
}

export function useQualityData() {
  const coverage = useJson('quality/coverage.json', normalizeCoverage, [])
  const qualityL0 = useJson('quality/prompt-quality/l0.json', normalizePromptQuality, [])
  const qualityL2 = useJson('quality/prompt-quality/l2.json', normalizePromptQuality, [])
  const qualityL3 = useJson('quality/prompt-quality/l3.json', normalizePromptQuality, [])
  const communityQuality = useJson('community/leaderboard.json', normalizeCommunityQuality, [])

  return {
    coverage,
    quality: {
      data: [...qualityL0.data, ...qualityL2.data, ...qualityL3.data],
      loading: qualityL0.loading || qualityL2.loading || qualityL3.loading,
      error: qualityL0.error || qualityL2.error || qualityL3.error,
    },
    communityQuality,
  }
}

export function deriveQualityPageData(
  coverage: CoverageRow[],
  quality: PromptQualityRow[],
  filters: QualityFilters,
): QualityPageData {
  const coverageRows = coverage.filter(
    (row) =>
      row.metric === (filters.metric || 'Line coverage') &&
      (!filters.level || row.level === filters.level) &&
      (!filters.language || row.language === filters.language) &&
      (!filters.project || row.project === filters.project),
  )
  const qualityRows = quality.filter(
    (row) =>
      (!filters.level || row.level === filters.level) &&
      (!filters.language || row.language === filters.language) &&
      (!filters.project || row.project === filters.project),
  )

  return {
    coverageRows,
    qualityRows: groupPromptQualityByTask(qualityRows),
    coverageDistribution: buildCoverageDistribution(coverageRows),
    promptQualitySummary: buildPromptQualitySummary(
      qualityRows.filter((row) => !filters.judge || row.judge === filters.judge),
    ),
  }
}

function groupPromptQualityByTask(rows: PromptQualityRow[]): PromptQualityTaskRow[] {
  const tasks = new Map<string, PromptQualityRow[]>()
  for (const row of rows) {
    const key = `${row.level}/${row.taskId}`
    const task = tasks.get(key)
    if (task) task.push(row)
    else tasks.set(key, [row])
  }

  return Array.from(tasks.values(), (taskRows) => {
    const { taskId, level, language, project } = taskRows[0]
    const scores = new Map(taskRows.map(({ judge, score }) => [judge, score]))
    const sonnetScore = scores.get(promptQualityJudges.sonnetScore) ?? null
    const deepSeekScore = scores.get(promptQualityJudges.deepSeekScore) ?? null
    const gptScore = scores.get(promptQualityJudges.gptScore) ?? null
    const averageScore =
      sonnetScore === null || deepSeekScore === null || gptScore === null
        ? null
        : (sonnetScore + deepSeekScore + gptScore) / 3
    return { taskId, level, language, project, sonnetScore, deepSeekScore, gptScore, averageScore }
  })
}

function buildCoverageDistribution(rows: CoverageRow[]): CoverageDistribution {
  const byGroup = new Map<string, Map<string, { sum: number; count: number }>>()
  let measured = 0
  for (const row of rows) {
    if (row.value === null) continue
    measured++
    const group = `${row.level} · ${row.language}`
    const projects = byGroup.get(group) ?? new Map()
    const tally = projects.get(row.project) ?? { sum: 0, count: 0 }
    tally.sum += row.value
    tally.count++
    projects.set(row.project, tally)
    byGroup.set(group, projects)
  }
  const groups = unique([...byGroup.keys()])
  const values = groups.map((group) => {
    const sorted = [...byGroup.get(group)!.values()]
      .map(({ sum, count }) => sum / count)
      .sort((a, b) => a - b)

    const quantile = (position: number) =>
      sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * position))] * 100
    return [quantile(0), quantile(0.25), quantile(0.5), quantile(0.75), quantile(1)]
  })

  return { groups, values, measured, total: rows.length }
}

function buildPromptQualitySummary(rows: PromptQualityRow[]): PromptQualitySummary {
  const groups = unique(rows.map((row) => `${row.level} · ${row.judge || 'Judge'}`))
  const averages = groups.map((group) => {
    const matching = rows.filter(
      (row) => `${row.level} · ${row.judge || 'Judge'}` === group && row.score !== null,
    )
    return matching.length
      ? matching.reduce((sum, row) => sum + (row.score ?? 0), 0) / matching.length
      : 0
  })

  return { groups, averages }
}
