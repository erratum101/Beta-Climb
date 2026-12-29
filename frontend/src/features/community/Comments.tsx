import { useRef, useState } from 'react'
import { ArrowUp, Heart, MessageCircleMore, Pencil, Trash2, X } from 'lucide-react'
import { useSession } from '../../app/session'
import { createId } from '../../shared/createId'
import { formatDayLabel, plural } from '../../entities/attempt'
import { IconProfile } from '../../shared/ui/icons'
import { readAvatar } from '../../shared/avatar'
import { authors, portrait, updateBook, useBook, type Reply } from './model'
import { Sheet } from './Kit'

export function Comments({ id, title, caption, demo = -1, close }: {
  id: string
  title: string
  demo?: number
  caption?: string
  close: () => void
}) {
  const { profile } = useSession()
  const { replies } = useBook()
  const comments = replies[id] ?? []
  const [text, edit] = useState('')
  const [editing, setEditing] = useState<string>()
  const [parent, reply] = useState<string>()
  const [removing, remove] = useState<string>()
  const input = useRef<HTMLTextAreaElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const src = readAvatar()
  const avatar = <span className="bc-face">{src ? <img alt="" src={src} /> : <IconProfile gender={profile?.gender} />}</span>
  function change(fn: (items: Reply[]) => Reply[]) {
    return updateBook(b => ({ ...b, replies: { ...b.replies, [id]: fn(b.replies[id] ?? []) } }))
  }
  function reset() {
    setEditing(undefined)
    reply(undefined)
    remove(undefined)
    edit('')
  }
  const quoted = (key: string) => comments.find(c => c.id === key)?.text || 'Комментарий удалён'
  return (
    <Sheet title={plural(comments.length, 'комментарий', 'комментария', 'комментариев')} close={close}>
      <div className="bc-thread" ref={list}>
        <div className="bc-comment bc-topic">
          {demo >= 0 ? <span className="bc-face"><img alt="" src={portrait(demo)} /></span> : avatar}
          <div className="bc-grow">
            <strong>{title}</strong>
            {caption && <p>{caption}</p>}
            <small>{demo >= 0 ? authors[demo] + ' · Демо' : 'На этом устройстве'}</small>
          </div>
        </div>
        {!comments.length && <div className="bc-empty">
          <MessageCircleMore />
          <h2>Пока нет комментариев</h2>
          <p>Поделись раскладом или задай вопрос о движении.</p>
        </div>}
        {comments.map(c => (
          <div key={c.id} className="bc-comment">
            {avatar}
            <div className="bc-grow">
              <strong>{profile?.nickname}</strong>
              <small>{c.created && formatDayLabel(new Date(c.created).toISOString()) + ' · ' +
                new Date(c.created).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}{c.edited && ' · Изменено'}</small>
              {c.parent && <blockquote>{quoted(c.parent)}</blockquote>}
              <p>{c.text}</p>
              {removing === c.id ? (
                <div className="bc-comment-actions">
                  <button className="bc-danger" onClick={() => {
                    if (change(items => items.filter(m => m.id !== c.id))) {
                      if (editing === c.id) reset()
                      if (parent === c.id) reply(undefined)
                      remove(undefined)
                    }
                  }}>Удалить</button>
                  <button onClick={() => remove(undefined)}>Отмена</button>
                </div>
              ) : (
                <div className="bc-comment-actions">
                  <button onClick={() => {
                    if (editing) edit('')
                    setEditing(undefined)
                    reply(c.id)
                    input.current?.focus()
                  }}>Ответить</button>
                  <button aria-label="Изменить комментарий" onClick={() => {
                    setEditing(c.id)
                    reply(undefined)
                    edit(c.text)
                    input.current?.focus()
                  }}><Pencil size={15} /></button>
                  <button aria-label="Удалить комментарий" onClick={() => remove(c.id)}><Trash2 size={16} /></button>
                </div>
              )}
            </div>
            <button className="bc-like" aria-label="Нравится комментарий" aria-pressed={!!c.liked}
              onClick={() => change(items => items.map(m => m.id === c.id ? { ...m, liked: !m.liked } : m))}>
              <Heart size={18} fill={c.liked ? 'currentColor' : 'none'} />
            </button>
          </div>
        ))}
      </div>
      <form className="bc-composer" onSubmit={e => {
        e.preventDefault()
        if (!text.trim()) return
        const value = text.trim()
        if (!change(items => editing
          ? items.map(c => c.id === editing ? { ...c, text: value, edited: true } : c)
          : [...items, { id: createId(), text: value, created: Date.now(), parent }])) return
        reset()
        if (!editing) requestAnimationFrame(() => list.current?.lastElementChild?.scrollIntoView({ block: 'nearest' }))
      }}>
        {(parent || editing) && <div className="bc-row">
          <span>{parent ? 'Ответ на «' + quoted(parent) + '»' : 'Редактирование'}</span>
          <button type="button" aria-label="Отменить" onClick={reset}><X size={18} /></button>
        </div>}
        <div className="bc-row">
          <textarea ref={input} rows={1} aria-label="Комментарий" placeholder="Напиши комментарий…"
            maxLength={500} value={text} onChange={e => edit(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }} />
          <button type="submit" className="bc-round bc-add" disabled={!text.trim()}
            aria-label={editing ? 'Сохранить изменения' : 'Отправить комментарий'}><ArrowUp /></button>
        </div>
        <small>Видно только тебе на этом устройстве {text.length >= 400 && `· ${text.length}/500`}</small>
      </form>
    </Sheet>
  )
}
