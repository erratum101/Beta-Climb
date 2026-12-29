import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createId } from '../../shared/createId'
import { readAvatar } from '../../shared/avatar'
import { StoryViewer, type LocalStory } from './StoryViewer'

const MAX_STORIES = 6

// Keep the existing per-profile key. Older versions stored a single File here.
function storage(change?: (items: LocalStory[]) => LocalStory[]): Promise<LocalStory[]> {
  const id = localStorage.getItem('beta-climb.profile-id')
  if (!id) return Promise.reject(new Error('Нет профиля'))
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('beta-climb-stories', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('stories')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const tx = db.transaction('stories', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('stories')
      const request = store.get(id)
      let items: LocalStory[] = []
      request.onsuccess = () => {
        const value = request.result
        items = value instanceof File ? [{ id: 'legacy', file: value }] : value ?? []
        if (!change) return
        items = change(items)
        if (items.length) store.put(items, id)
        else store.delete(id)
      }
      tx.oncomplete = () => {
        db.close()
        resolve(items)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}

export function StoryRing({ seen }: { seen: boolean[] }) {
  return (
    <svg
      className="bc-story-ring"
      data-viewed={seen.every(Boolean)}
      aria-hidden="true"
      style={{ '--count': seen.length } as CSSProperties}
    >
      {seen.map((viewed, index) => (
        <rect
          key={index}
          width="100%"
          height="100%"
          className={viewed ? 'is-seen' : undefined}
          strokeDashoffset={`calc(var(--turn) - ${index} * var(--arc) - var(--split-gap) / 2)`}
        />
      ))}
    </svg>
  )
}

function StoryMedia({ file, preview = false }: { file: File; preview?: boolean }) {
  const [url, set] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(file)
    set(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  if (!url) return null
  return file.type.startsWith('video/') ? (
    <video src={url + '#t=0.01'} muted={preview} controls={!preview} preload="metadata" playsInline />
  ) : (
    <img alt="Моя история" src={url} />
  )
}

export function useStory() {
  const [stories, setStories] = useState<LocalStory[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    storage()
      .then((items) => {
        if (live) setStories(items)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  async function save(change: (items: LocalStory[]) => LocalStory[]) {
    try {
      setStories(await storage(change))
      setError('')
      return true
    } catch {
      setError('Не удалось изменить историю. Проверь доступ к хранилищу браузера и свободное место.')
      return false
    }
  }
  return { stories, save, error }
}

type StoryProps = ReturnType<typeof useStory>
export function StoryEditor({ data, close }: { data: StoryProps; close: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, select] = useState<File>()
  const [busy, set] = useState(false)
  const [bad, invalid] = useState(false)
  async function publish(file: File, replace = false) {
    set(true)
    const item = { id: createId(), file }
    if (await data.save((items) => {
      if (!replace && items.length >= MAX_STORIES) throw new Error('Лимит историй')
      return [...(replace ? items.slice(0, -1) : items), item]
    })) close()
    set(false)
  }
  return (
    <>
      <input
        hidden
        ref={input}
        type="file"
        accept="image/*,video/*"
        onChange={(event) => {
          const next = event.target.files?.[0]
          event.target.value = ''
          invalid(false)
          select(next)
        }}
      />
      <button className="bc-muted" onClick={() => input.current?.click()}>
        Выбрать фото или видео с устройства
      </button>
      {file && (
        <>
          <div className="bc-story-preview" onErrorCapture={() => invalid(true)}>
            <StoryMedia file={file} />
          </div>
          {bad && <p role="alert">Не удалось открыть файл. Выбери другое фото или видео.</p>}
          {data.stories.length < MAX_STORIES ? (
            <button className="bc-action" disabled={busy || bad} onClick={() => publish(file)}>
              {data.stories.length ? 'Добавить историю' : 'Сохранить историю'}
            </button>
          ) : (
            <p>Уже есть шесть историй. Можно заменить последнюю или удалить одну из них.</p>
          )}
          {data.stories.length > 0 && (
            <button className="bc-muted" disabled={busy || bad} onClick={() => publish(file, true)}>
              Заменить последнюю историю
            </button>
          )}
        </>
      )}
      {data.error && <p role="alert">{data.error}</p>}
    </>
  )
}

export function MyStory({ data, flags }: { data: StoryProps; flags: string[] }) {
  const [open, view] = useState(false)
  const { stories } = data
  if (!stories.length) return null
  const seen = stories.map((item) => flags.includes('story-seen:' + item.id))
  const first = Math.max(0, seen.indexOf(false))
  return (
    <>
      <button data-first-story="" onClick={() => view(true)}>
        <span>
          <StoryMedia file={stories[first].file} preview />
        </span>
        <StoryRing seen={seen} />
        <b>Моя история</b>
      </button>
      {open && (
        <StoryViewer
          groups={[{ name: 'Моя история', avatar: readAvatar(), items: stories }]}
          start={0}
          flags={flags}
          close={() => view(false)}
          remove={(id) => data.save((items) => items.filter((s) => s.id !== id))}
          error={data.error}
        />
      )}
    </>
  )
}
