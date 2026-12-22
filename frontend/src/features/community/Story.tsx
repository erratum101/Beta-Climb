import { useEffect, useRef, useState } from 'react'
import { Sheet } from './Kit'
import { Avatar } from './Feed'

// One story per local profile. No media or object URLs enter the API payload.
function storage(mode: 'read' | 'write' | 'delete', file?: File): Promise<File | undefined> {
  const id = localStorage.getItem('beta-climb.profile-id')
  if (!id) return Promise.reject(new Error('Нет профиля'))
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('beta-climb-stories', 1)
    opening.onupgradeneeded = () => opening.result.createObjectStore('stories')
    opening.onerror = () => reject(opening.error)
    opening.onsuccess = () => {
      const db = opening.result
      const tx = db.transaction('stories', mode === 'read' ? 'readonly' : 'readwrite')
      const store = tx.objectStore('stories')
      const request = mode === 'read' ? store.get(id) : mode === 'write' ? store.put(file, id) : store.delete(id)
      tx.oncomplete = () => {
        db.close()
        resolve(mode === 'read' ? request.result : file)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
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
  const [story, setStory] = useState<File>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    storage('read')
      .then((f) => {
        if (live) setStory(f)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  async function save(file?: File) {
    try {
      await storage(file ? 'write' : 'delete', file)
      setStory(file)
      setError('')
      return true
    } catch {
      setError('Не удалось изменить историю. Проверь доступ к хранилищу браузера и свободное место.')
      return false
    }
  }
  return { story, save, error }
}

type StoryProps = ReturnType<typeof useStory>
export function StoryEditor({ data, close }: { data: StoryProps; close: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, select] = useState<File>()
  const [busy, set] = useState(false)
  const [bad, invalid] = useState(false)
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
          <button
            className="bc-action"
            disabled={busy || bad}
            onClick={async () => {
              set(true)
              if (await data.save(file)) close()
              set(false)
            }}
          >
            {data.story ? 'Заменить мою историю' : 'Сохранить историю'}
          </button>
        </>
      )}
      {data.error && <p role="alert">{data.error}</p>}
    </>
  )
}

export function MyStory({ data }: { data: StoryProps }) {
  const [open, view] = useState(false)
  if (!data.story) return null
  return (
    <>
      <button onClick={() => view(true)}>
        <span>
          <StoryMedia file={data.story} preview />
          <Avatar />
        </span>
        Моя история
      </button>
      {open && (
        <Sheet title="Моя история" close={() => view(false)}>
          <div className="bc-story-preview">
            <StoryMedia file={data.story} />
          </div>
          <p>Только на этом устройстве</p>
          <button
            className="bc-muted"
            onClick={async () => {
              if (await data.save()) view(false)
            }}
          >
            Удалить историю
          </button>
          {data.error && <p role="alert">{data.error}</p>}
        </Sheet>
      )}
    </>
  )
}
