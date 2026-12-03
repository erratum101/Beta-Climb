import { createContext, useContext } from 'react'

export const PROFILE_SETTINGS_FORM = 'profile-settings'

export type ProfileSaveBar = {
  saving: boolean
  ready: boolean
}

type ProfileSaveContextValue = {
  bar: ProfileSaveBar | null
  setBar: (bar: ProfileSaveBar | null) => void
}

export const ProfileSaveContext = createContext<ProfileSaveContextValue | null>(null)

export function useProfileSave() {
  const value = useContext(ProfileSaveContext)
  if (!value) throw new Error('ProfileSaveContext отсутствует')
  return value
}
