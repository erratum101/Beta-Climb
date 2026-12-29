import { useEffect, useRef, useState } from 'react'
import type { FormEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react'
import type { AthleteProfile } from '../../shared/api'
import { ConsentField, FieldError, GenderField, MultiSelectField, NumberField, SelectField } from '../../shared/ui/Fields'
import { ActionWithError } from '../../shared/ui/ActionWithError'
import { DISCIPLINE_OPTIONS, EXPERIENCE_OPTIONS, GRADE_OPTIONS } from '../../entities/profile'

const EMPTY: AthleteProfile = {
  nickname: '',
  heightCm: null,
  weightKg: null,
  ageYears: null,
  experience: null,
  disciplines: [],
  maxGrade: null,
  gender: null,
  consentAccepted: false,
}

const FIELD_ERRORS = {
  nickname: 'Введи имя или ник',
  heightCm: 'Рост',
  weightKg: 'Вес',
  ageYears: 'Лет',
  experience: 'Выбери опыт',
  disciplines: 'Выбери тип трасс',
  maxGrade: 'Выбери категорию',
  gender: 'Укажи пол',
  consent: 'Нужно согласие на обработку персональных данных',
} as const

type FieldKey = keyof typeof FIELD_ERRORS

function keepKeyboard(event: ReactPointerEvent<HTMLInputElement>) {
  const input = event.currentTarget
  if (document.activeElement === input) return
  event.preventDefault()
  input.focus()
}

function collectErrors(profile: AthleteProfile, partial: boolean, hideConsent = false): Partial<Record<FieldKey, string>> {
  if (partial) {
    if (!profile.nickname.trim()) return { nickname: FIELD_ERRORS.nickname }
    if (hideConsent || profile.consentAccepted) return {}
    return { consent: FIELD_ERRORS.consent }
  }
  const errors: Partial<Record<FieldKey, string>> = {}
  if (!profile.nickname.trim()) errors.nickname = FIELD_ERRORS.nickname
  if (profile.heightCm == null) errors.heightCm = FIELD_ERRORS.heightCm
  if (profile.weightKg == null) errors.weightKg = FIELD_ERRORS.weightKg
  if (profile.ageYears == null) errors.ageYears = FIELD_ERRORS.ageYears
  if (!profile.experience) errors.experience = FIELD_ERRORS.experience
  if (profile.disciplines.length === 0) errors.disciplines = FIELD_ERRORS.disciplines
  if (!profile.maxGrade) errors.maxGrade = FIELD_ERRORS.maxGrade
  if (!profile.gender) errors.gender = FIELD_ERRORS.gender
  if (!hideConsent && !profile.consentAccepted) errors.consent = FIELD_ERRORS.consent
  return errors
}

function isComplete(profile: AthleteProfile, partial: boolean, hideConsent = false): boolean {
  return Object.keys(collectErrors(profile, partial, hideConsent)).length === 0
}

function currentTranslateY(node: HTMLElement) {
  const value = getComputedStyle(node).transform
  if (!value || value === 'none') return 0
  return new DOMMatrix(value).m42
}

function useLiftFocusedField(formRef: RefObject<HTMLFormElement | null>, enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const form = formRef.current
    if (!form) return
    const scroller = form.closest('.profile-settings')
    if (!(scroller instanceof HTMLElement)) return

    let armed = false
    let token = 0

    const fieldOf = (node: EventTarget | null) => {
      if (!(node instanceof HTMLElement)) return null
      const control = node.closest('input.field-control, button.field-control')
      if (!control || !form.contains(control)) return null
      const field = control.closest('.field')
      return field instanceof HTMLElement ? field : null
    }

    const pin = (field: HTMLElement) => {
      token += 1
      const delta = field.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      const next = currentTranslateY(form) - delta
      form.style.transform = `translateY(${next}px)`
    }

    const releaseSoon = () => {
      const mine = ++token
      window.setTimeout(() => {
        if (mine !== token) return
        if (form.querySelector('.field.is-open')) return
        if (document.activeElement instanceof HTMLInputElement && fieldOf(document.activeElement)) return
        form.style.transform = ''
      }, 80)
    }

    const onPointerDown = (event: PointerEvent) => {
      armed = true
      const field = fieldOf(event.target)
      if (field) pin(field)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return
      armed = true
    }

    const onFocusIn = (event: FocusEvent) => {
      if (!armed) return
      const field = fieldOf(event.target)
      if (field) pin(field)
    }

    const onFocusOut = () => {
      releaseSoon()
    }

    form.addEventListener('pointerdown', onPointerDown)
    form.addEventListener('focusin', onFocusIn)
    form.addEventListener('focusout', onFocusOut)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      form.removeEventListener('pointerdown', onPointerDown)
      form.removeEventListener('focusin', onFocusIn)
      form.removeEventListener('focusout', onFocusOut)
      window.removeEventListener('keydown', onKeyDown, true)
      form.style.transform = ''
    }
  }, [enabled, formRef])
}

function themeMeta(): HTMLMetaElement | null {
  return document.querySelector('meta[name="theme-color"]')
}

function useFormChrome() {
  useEffect(() => {
    const previous = themeMeta()?.getAttribute('content') ?? null
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
    if (bg) themeMeta()?.setAttribute('content', bg)
    return () => {
      if (previous) themeMeta()?.setAttribute('content', previous)
    }
  }, [])
}

function clamp(value: number | null, min: number, max: number): number | null {
  if (value == null) return null
  return Math.min(max, Math.max(min, value))
}

export function ProfileForm({
  initial,
  submitLabel,
  leading,
  armed = true,
  partial = false,
  autoFocus = false,
  formId,
  hideSubmit = false,
  hideConsent = false,
  liftFocused = false,
  onStatus,
  beforeSubmit,
  onSubmit,
}: {
  initial: AthleteProfile | null
  submitLabel?: string
  leading?: ReactNode
  armed?: boolean
  partial?: boolean
  autoFocus?: boolean
  formId?: string
  hideSubmit?: boolean
  hideConsent?: boolean
  liftFocused?: boolean
  onStatus?: (status: { ready: boolean; saving: boolean }) => void
  beforeSubmit?: () => boolean
  onSubmit: (profile: AthleteProfile) => Promise<void>
}) {
  const [profile, setProfile] = useState<AthleteProfile>(
    initial ? { ...EMPTY, ...initial, ageYears: initial.ageYears ?? null } : { ...EMPTY, nickname: 'Скалолаз' },
  )
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({})
  const [saving, setSaving] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const ready = isComplete(profile, partial, hideConsent) && armed
  useFormChrome()
  useLiftFocusedField(formRef, liftFocused)

  useEffect(() => {
    onStatus?.({ ready, saving })
  }, [onStatus, ready, saving])

  useEffect(() => {
    const form = formRef.current
    const screen = form?.closest<HTMLElement>('.screen')
    if (!submitError || !form || !screen || hideSubmit) return
    // Keep Save in view as the error expands on short screens.
    const observer = new ResizeObserver(() => { screen.scrollTop = screen.scrollHeight })
    observer.observe(form)
    return () => observer.disconnect()
  }, [submitError, hideSubmit])

  function patch(next: Partial<AthleteProfile>) {
    setSubmitError(null)
    setProfile((current) => ({ ...current, ...next }))
    setErrors((current) => {
      const copy = { ...current }
      if ('nickname' in next) delete copy.nickname
      if ('heightCm' in next) delete copy.heightCm
      if ('weightKg' in next) delete copy.weightKg
      if ('ageYears' in next) delete copy.ageYears
      if ('experience' in next) delete copy.experience
      if ('disciplines' in next) delete copy.disciplines
      if ('maxGrade' in next) delete copy.maxGrade
      if ('gender' in next) delete copy.gender
      if ('consentAccepted' in next) delete copy.consent
      return copy
    })
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    const nextErrors = collectErrors(profile, partial, hideConsent)
    setErrors(nextErrors)
    const accountOk = !beforeSubmit || beforeSubmit()
    if (Object.keys(nextErrors).length > 0 || !accountOk) return
    setSaving(true)
    setSubmitError(null)
    try {
      await onSubmit({
        ...profile,
        nickname: profile.nickname.trim(),
        heightCm: clamp(profile.heightCm, 120, 250),
        weightKg: clamp(profile.weightKg, 35, 200),
        ageYears: clamp(profile.ageYears, 4, 101),
      })
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Не удалось сохранить профиль.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form ref={formRef} id={formId} className="profile-form stagger" onSubmit={handleSubmit} aria-busy={saving}>
      {leading}
      {initial && <label className="field">
        <span className="visually-hidden">Имя или никнейм</span>
        <input
          className="field-control"
          placeholder="Введи свое имя/никнейм"
          maxLength={24}
          autoComplete="username"
          autoFocus={autoFocus}
          enterKeyHint="next"
          aria-invalid={errors.nickname ? true : undefined}
          onPointerDown={keepKeyboard}
          value={profile.nickname}
          onChange={(event) => patch({ nickname: event.target.value })}
        />
        <FieldError text={errors.nickname} />
      </label>}

      <div className="field-row">
        <NumberField
          value={profile.heightCm}
          placeholder="Рост"
          error={errors.heightCm}
          onChange={(heightCm) => patch({ heightCm })}
        />
        <NumberField
          value={profile.weightKg}
          placeholder="Вес"
          error={errors.weightKg}
          onChange={(weightKg) => patch({ weightKg })}
        />
        <NumberField
          value={profile.ageYears}
          placeholder="Лет"
          error={errors.ageYears}
          onChange={(ageYears) => patch({ ageYears })}
        />
      </div>

      <SelectField
        value={profile.experience}
        placeholder="Опыт"
        error={errors.experience}
        options={EXPERIENCE_OPTIONS}
        onChange={(experience) => patch({ experience })}
      />
      <MultiSelectField
        value={profile.disciplines}
        placeholder="Тип трасс"
        error={errors.disciplines}
        options={DISCIPLINE_OPTIONS}
        onChange={(disciplines) => patch({ disciplines })}
      />
      <SelectField
        value={profile.maxGrade}
        placeholder="Макс. категория трасс"
        error={errors.maxGrade}
        options={GRADE_OPTIONS}
        onChange={(maxGrade) => patch({ maxGrade })}
      />
      <GenderField value={profile.gender} error={errors.gender} onChange={(gender) => patch({ gender })} />
      {hideConsent ? null : (
        <ConsentField
          checked={profile.consentAccepted}
          error={errors.consent}
          onChange={(consentAccepted) => patch({ consentAccepted })}
        />
      )}
      {hideSubmit ? submitError && <p role="alert">{submitError}</p> : (
        <ActionWithError error={submitError}>
          <button className={ready ? 'btn btn-light is-ready' : 'btn btn-light'} type="submit" disabled={saving}>
            {saving ? 'Сохраняем…' : submitLabel}
          </button>
        </ActionWithError>
      )}
    </form>
  )
}
