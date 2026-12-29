export type Discipline = 'bouldering' | 'lead' | 'speed'

export type ExperienceId = 'lt1m' | 'm1to3' | 'm3to6' | 'm6to12' | 'gt1y' | 'm1to6' | 'y1to2' | 'y3to5' | 'gt5y'

export type GradeBandId = 'novice' | 'amateur' | 'advanced' | 'expert'

export type GenderId = 'male' | 'female'

export interface AthleteProfile {
  nickname: string
  heightCm: number | null
  weightKg: number | null
  ageYears: number | null
  experience: ExperienceId | null
  disciplines: Discipline[]
  maxGrade: GradeBandId | null
  gender: GenderId | null
  consentAccepted: boolean
}

export type AttemptResult = 'sent' | 'failed' | 'unknown'

export type AnalysisStatus = 'processing' | 'ready' | 'limited' | 'rejected' | 'failed'

export type AnalysisStage = 'holds' | 'movement' | 'rules' | 'done'

export interface RouteHold {
  id: string
  x: number
  y: number
  polygon?: [number, number][]
  color?: string
}

export interface AttemptRoute {
  status: 'unknown' | 'hypothesis' | 'confirmed'
  color?: string | null
  holdIds?: string[]
}

export type MomentCategory = 'feet' | 'body' | 'sequence' | 'balance' | 'setup'

export interface AnalysisMoment {
  id: string
  category: MomentCategory
  title: string
  timeSec: number
  startSec: number
  endSec: number
  problem: string
  happened: string
  action: string
  primary: boolean
  holdIds?: string[]
  sources?: { title: string; url: string }[]
}

export interface Attempt {
  id: string
  createdAt: string
  fileName: string
  routeName?: string
  gradeLabel?: string | null
  discipline: Discipline
  result: AttemptResult
  durationSec: number
  trimStartSec?: number
  trimEndSec?: number
  status: AnalysisStatus
  stage: AnalysisStage
  rejectReason?: string
  mediaUrl?: string
  thumbnailUrl?: string
  limitations?: string[]
  holds: RouteHold[]
  route?: AttemptRoute
  moments: AnalysisMoment[]
  primaryAction: string
  previousAttemptId?: string
  change?: MovementChange
}

export interface MovementChange {
  title: string
  before: string
  after: string
  improved: boolean
  note: string
}

export interface ReviewHold {
  polygon: [number, number][]
  id: string
  bbox: [number, number, number, number]
  color: string
}

export interface ConfirmedRoute {
  name: string
  grade: string
  frameSec: number
  holds: ReviewHold[]
}

export type CreateAttemptInput = ({ file: File; draftId?: never } | { draftId: string; file?: never }) & {
  idempotencyKey: string
  onUploadProgress?: (percent: number) => void
  frame?: Blob
  durationSec?: number
  trim?: { start: number; end: number }
  confirmedRoute?: ConfirmedRoute
}

export interface ClimbApi {
  getProfile(): Promise<AthleteProfile | null>
  rememberProfile(id: string): void
  saveProfile(profile: AthleteProfile): Promise<void>
  listAttempts(): Promise<Attempt[]>
  getAttempt(id: string): Promise<Attempt | null>
  createAttempt(input: CreateAttemptInput): Promise<Attempt>
  reset(): Promise<void>
}
