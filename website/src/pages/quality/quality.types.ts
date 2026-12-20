import type { PromptQualityRow } from '../../shared/types/benchmark'

export interface QualityFilters {
  metric: string
  level: string
  language: string
  project: string
  judge: string
}

export const promptQualityJudges = {
  sonnetScore: 'Claude Sonnet 4.6',
  deepSeekScore: 'DeepSeek-V4-Pro',
  gptScore: 'GPT-5.4',
} as const

export type PromptQualityTaskRow = Pick<
  PromptQualityRow,
  'taskId' | 'level' | 'language' | 'project'
> &
  Record<keyof typeof promptQualityJudges, number | null> & { averageScore: number | null }

export interface CoverageProject {
  level: string
  language: string
  project: string
  metric: string
  value: number
}

export interface CoverageDistribution {
  groups: string[]
  values: number[][]
}

export interface PromptQualitySummary {
  groups: string[]
  averages: number[]
}

export interface QualityPageData {
  qualityRows: PromptQualityTaskRow[]
  coverageDistribution: CoverageDistribution
  promptQualitySummary: PromptQualitySummary
}

export interface CommunityQualityRow {
  submissionId: string
  submitter: string
  level: string
  method: string
  model: string
  coverageRate: number
  correctness: number | null
  faithfulness: number | null
  architecture: number | null
  health: number | null
  overall: number | null
}
