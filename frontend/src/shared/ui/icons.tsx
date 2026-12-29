import type { GenderId } from '../api'
import { SvgIcon } from './SvgIcon'

interface IconProps {
  size?: number | string
}

export function IconBack() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
      <path d="M13.5 5.5 L7.5 11 L13.5 16.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconChevron() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path d="M4.5 7 L9 11.5 L13.5 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconEye({ crossed }: { crossed: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="2.8" />
      {crossed && <path d="m3 3 18 18" />}
    </svg>
  )
}

export function IconHome() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.8 10.7q0-1.3 1-2.1l6.5-5.3a2.7 2.7 0 0 1 3.4 0l6.5 5.3q1 .8 1 2.1v7.8a2.7 2.7 0 0 1-2.7 2.7h-3.6v-6a1 1 0 0 0-1-1h-3.8a1 1 0 0 0-1 1v6H5.5a2.7 2.7 0 0 1-2.7-2.7Z" />
    </svg>
  )
}

export function IconClimbs() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 18.4 9.8 4.8a1.4 1.4 0 0 1 2.4 0l4.3 7.4 1.1-1.8a1 1 0 0 1 1.8 0l3 8a1.2 1.2 0 0 1-1.1 1.6H3a1.2 1.2 0 0 1-1-1.6Z" />
      <path d="m6.8 10.2 3.1 2.2 2.1-2 2.2 1.3 1.3-1.2" />
    </svg>
  )
}

export function IconPlus({ size = 28 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <path d="M14 6.5 V21.5 M6.5 14 H21.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

export function IconProgress() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m2.8 11.8 6.4-6 5 3.5L21 3m-5.3 0H21v5.3" />
      <path d="M4 20.5v-4M9.3 20.5v-8.6M14.7 20.5v-5.7M20 20.5v-8.7" strokeWidth="2.8" />
    </svg>
  )
}

export function IconRating() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6.5 3h11v6.8a5.5 5.5 0 0 1-11 0Z" />
      <path d="M6.5 5H2.4v1.5c0 3 1.7 5 4.5 5.3M17.5 5h4.1v1.5c0 3-1.7 5-4.5 5.3M12 15.5V21m-4.4 0h8.8" />
    </svg>
  )
}

export function IconProfile({ gender, size = 26 }: IconProps & { gender?: GenderId | null }) {
  if (gender) {
    return (
      <span className="profile-silhouette" aria-hidden="true">
        {gender === 'male' ? <IconMale size="100%" /> : <IconFemale size="100%" />}
      </span>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" fill="none" aria-hidden="true">
      <circle cx="13" cy="9" r="3.4" stroke="currentColor" strokeWidth="1.8" />
      <path d="M5.8 20.5 C7.2 16.6 9.8 15 13 15 C16.2 15 18.8 16.6 20.2 20.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

export function IconFilter() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M3.5 5 H16.5 L11.5 10.5 V15.5 L8.5 16.8 V10.5 L3.5 5 Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

export function IconPlay() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <path d="M10 7.5 L21 14 L10 20.5 Z" fill="currentColor" />
    </svg>
  )
}

export function IconPause() {
  return (
    <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
      <rect x="8" y="7" width="4" height="14" rx="1" fill="currentColor" />
      <rect x="16" y="7" width="4" height="14" rx="1" fill="currentColor" />
    </svg>
  )
}

export function IconMale({ size = 46 }: IconProps) {
  return <SvgIcon src="/male.svg" size={size} />
}

export function IconFemale({ size = 46 }: IconProps) {
  return <SvgIcon src="/female.svg" size={size} />
}

export function IconClimb({ size = 24 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 22V2m0 1h16v12H4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path fill="currentColor" d="M4 3h4v4H4zM12 3h4v4h-4zM8 7h4v4H8zM16 7h4v4h-4zM4 11h4v4H4zM12 11h4v4h-4z" />
    </svg>
  )
}

export function IconFall({ size = 24 }: IconProps) {
  return <SvgIcon src="/male-falling.svg" size={size} />
}

export function IconBookmark({ saved = false }: { saved?: boolean }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill={saved ? 'currentColor' : 'none'} aria-hidden="true">
      <path d="M5 7Q5 3 9 3H15Q19 3 19 7V20Q19 22 17.3 20.9L12 17.3L6.7 20.9Q5 22 5 20Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

export function IconBell() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M12 2V4M5.5 10.5a6.5 6.5 0 0 1 13 0c0 3 2 4 2 5.5q0 1.5-2.5 1.5H6Q3.5 17.5 3.5 16c0-1.5 2-2.5 2-5.5ZM10 20.5q2 2 4 0" />
    </svg>
  )
}
