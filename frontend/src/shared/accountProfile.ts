import type { AthleteProfile, GenderId } from './api'

export function ageFromParts(year?: number, month?: number, day?: number, now = new Date()): number | null {
  if (!year || year < 1900 || year > now.getFullYear()) return null
  let age = now.getFullYear() - year
  if (month && day) {
    const birthMonth = month - 1
    if (now.getMonth() < birthMonth || (now.getMonth() === birthMonth && now.getDate() < day)) age -= 1
  }
  if (age < 4 || age > 101) return null
  return age
}

export function ageFromIso(value: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '')
  if (!match) return null
  return ageFromParts(Number(match[1]), Number(match[2]), Number(match[3]))
}

function genderOf(value: string | null | undefined): GenderId | null {
  if (value === 'male' || value === 'female') return value
  return null
}

/** Имя, возраст и пол — если сервис их отдал. Рост, вес и опыт остаются пустыми. */
export function profileFromAccount(input: {
  name?: string
  email?: string
  ageYears?: number | null
  gender?: string | null
}): AthleteProfile {
  const fromEmail = input.email?.split('@')[0]?.trim() ?? ''
  const nickname = (input.name?.trim() || fromEmail).replace(/\s+/g, ' ').slice(0, 24)
  const age = input.ageYears
  return {
    nickname,
    heightCm: null,
    weightKg: null,
    ageYears: age != null && age >= 4 && age <= 101 ? Math.round(age) : null,
    experience: null,
    disciplines: [],
    maxGrade: null,
    gender: genderOf(input.gender),
    consentAccepted: true,
  }
}
