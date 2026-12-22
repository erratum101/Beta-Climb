import { createId } from '../../shared/createId'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { BadgeCheck, EllipsisVertical, Eye, Heart, MessageCircleMore, Send, UserRound } from 'lucide-react'
import { useSession } from '../../app/session'
import { readAvatar } from '../../shared/avatar'
import { attemptHref, attemptStatusLabel } from '../../entities/attempt'
import { attemptMediaUrl, type Attempt } from '../../shared/api'
import { authors, community, portrait, routePath, toggle, updateBook, useBook, type Publication } from './model'
import { Save, Sheet, share } from './Kit'

export function Avatar({ i }: { i?: number }) {
  const src = i === undefined ? readAvatar() : portrait(i)
  return <span className="bc-face">{src ? <img alt="" src={src} /> : <UserRound />}</span>
}

const examples = [
  ['1,2 тыс.', '4', '38 с', 'Топ', 240, 'Удалось дотянуться без прыжка! Кто как ставит правую ногу?'],
  ['826', '3', '51 с', 'Топ', 122, 'Наконец получилось выйти наверх через пятку.'],
  ['574', '7', '29 с', 'Проект', 96, 'Пока ищу удобный старт на объёмах.'],
  ['920', '2', '5 мин', 'Топ', 134, 'Первый выезд к морю в этом сезоне.'],
] as const

export function Post({ i = 0, own }: { i?: number; own?: Publication }) {
  const { profile, attempts } = useSession()
  const { flags, replies, links, catalog } = useBook()
  const [dialog, set] = useState('')
  const [reply, edit] = useState('')
  const a = own && attempts.find((item) => item.id === own.attempt)
  if (own && !a) return null
  const wall = a ? catalog.find((w) => w.id === links[a.id]) : community[i]
  const author = own ? profile?.nickname : authors[i]
  const [views, count, time, top, likes, caption] = examples[i]
  const id = own?.id || community[i].id
  const liked = flags.includes('like:' + id)
  const following = flags.includes('follow:' + i)
  const comments = replies[id] || []
  const text = own?.caption ?? caption
  const href = a ? attemptHref(a) : routePath(id)
  const metrics = a
    ? [
        a.gradeLabel || wall?.grade || '—',
        a.durationSec ? Math.round(a.durationSec) + ' с' : '—',
        attemptStatusLabel(a),
      ]
    : [wall?.grade, count, time, top]
  return (
    <article className="bc-post">
      <header className="bc-row">
        <Avatar i={own ? undefined : i} />
        <div className="bc-grow">
          <strong>
            {author}
            {!own && <BadgeCheck size={16} fill="#fd7115" color="white" />}
          </strong>
          <small>
            {wall?.gym || 'Моя попытка'} · {own ? 'На устройстве' : 'Демо'}
          </small>
        </div>
        {!own && (
          <button className="bc-follow" aria-pressed={following} onClick={() => toggle('follow:' + i)}>
            {following ? 'Подписки' : 'Подписаться'}
          </button>
        )}
        <button aria-label="Меню публикации" onClick={() => set('Публикация')}>
          <EllipsisVertical size={19} />
        </button>
      </header>
      <div className="bc-media">
        {a ? (
          <video
            playsInline
            controls
            preload="metadata"
            poster={a.thumbnailUrl}
            src={a.mediaUrl || attemptMediaUrl(a.id)}
          />
        ) : (
          <Link to={href}>
            <img src={wall?.photo} alt={wall?.name} />
            <span className="bc-eye">
              <Eye size={16} />
              {views}
              <Avatar i={(i + 1) % 4} />
              <Avatar i={(i + 2) % 4} />
            </span>
            <span className="bc-pin">{wall?.name}</span>
          </Link>
        )}
        <Link to={href} className={'bc-data' + (a ? ' bc-own' : '')}>
          {metrics.map((m, j) => (
            <span key={j}>
              <small>{(a ? ['Трасса', 'Время', 'Статус'] : ['Трасса', 'Попытки', 'Время', 'Итог'])[j]}</small>
              {m}
            </span>
          ))}
        </Link>
      </div>
      {own && <p>{text}</p>}
      <div className="bc-reactions">
        <button aria-label="Нравится" aria-pressed={liked} onClick={() => toggle('like:' + id)}>
          <Heart fill={liked ? 'currentColor' : 'none'} />
          {(own ? 0 : likes) + Number(liked)}
        </button>
        <button aria-label="Обсудить" onClick={() => set('Обсуждение')}>
          <MessageCircleMore />
          {comments.length}
        </button>
        <button
          aria-label="Поделиться текстом"
          onClick={() => share([author, wall?.name, text].filter(Boolean).join(' · '))}
        >
          <Send />
        </button>
        <Save id={id} />
      </div>
      {dialog && (
        <Sheet title={dialog} close={() => set('')}>
          <strong>{author}</strong>
          <p>{text}</p>
          {dialog === 'Публикация' ? (
            <>
              <Link className="bc-action" to={href}>
                {a ? 'Открыть попытку' : 'Открыть трассу'}
              </Link>
              {own && (
                <button
                  className="bc-muted"
                  onClick={() =>
                    updateBook((b) => {
                      const replies = { ...b.replies }
                      delete replies[id]
                      return {
                        ...b,
                        posts: b.posts.filter((p) => p.id !== id),
                        flags: b.flags.filter((f) => f !== 'like:' + id && f !== 'save:' + id),
                        replies,
                      }
                    })
                  }
                >
                  Удалить публикацию
                </button>
              )}
            </>
          ) : (
            <>
              {comments.map((c, j) => (
                <p key={j}>
                  <b>{profile?.nickname}</b> {c}
                </p>
              ))}
              <form
                className="bc-fields"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!reply.trim()) return
                  updateBook((b) => ({ ...b, replies: { ...b.replies, [id]: [...comments, reply.trim()] } }))
                  edit('')
                }}
              >
                <input
                  aria-label="Комментарий"
                  placeholder="Обсудить движение…"
                  maxLength={500}
                  value={reply}
                  onChange={(e) => edit(e.target.value)}
                />
                <button className="bc-action" disabled={!reply.trim()}>
                  Добавить комментарий
                </button>
              </form>
            </>
          )}
          <small>Демо сообщества. Изменения видны только тебе в этом браузере.</small>
        </Sheet>
      )}
    </article>
  )
}

export function Publish({
  attempts,
  close,
  children,
}: {
  attempts: Attempt[]
  close: () => void
  children: ReactNode
}) {
  const [id, select] = useState(attempts[0]?.id)
  const [caption, edit] = useState('')
  return (
    <Sheet title="Моя история" close={close}>
      <p>Историю видишь только ты. Файл с устройства останется в этом браузере.</p>
      {children}
      <strong>Публикация из истории попыток</strong>
      {attempts.length ? (
        <form
          className="bc-fields"
          onSubmit={(e) => {
            e.preventDefault()
            updateBook((b) => ({
              ...b,
              posts: [{ id: createId(), attempt: id, caption: caption.trim(), created: Date.now() }, ...b.posts],
            }))
            close()
          }}
        >
          <select aria-label="Попытка" value={id} onChange={(e) => select(e.target.value)}>
            {attempts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.fileName} · {attemptStatusLabel(a)}
              </option>
            ))}
          </select>
          <textarea
            aria-label="Подпись"
            placeholder="Как прошла попытка?"
            value={caption}
            maxLength={500}
            onChange={(e) => edit(e.target.value)}
          />
          <button className="bc-action">Добавить в мою ленту</button>
        </form>
      ) : (
        <Link to="/attempt/new" className="bc-action">
          Снять первую попытку
        </Link>
      )}
    </Sheet>
  )
}

export function Activities({ events }: { events: boolean }) {
  const { flags } = useBook()
  return (
    <>
      {(events
        ? [
            ['Встреча на Севере', 'По субботам в 12:00 · Боулдеринг'],
            ['Вечер на скалодроме', 'По пятницам в 19:00 · Свободное лазание'],
          ]
        : [
            ['Неделя на стене', 'Три тренировки за семь дней'],
            ['Пять новых трасс', 'Попробуй пять разных трасс с друзьями'],
          ]
      ).map(([name, detail], i) => {
        const flag = 'join:' + name
        const on = flags.includes(flag)
        return (
          <article className="bc-activity" key={name}>
            <img src={community[(events ? 0 : 2) + i].photo} alt="" />
            <div>
              <h2>{name}</h2>
              <p>{detail}</p>
              <button className="bc-action" aria-pressed={on} onClick={() => toggle(flag)}>
                {on ? 'Отменить участие' : 'Участвовать'}
              </button>
            </div>
          </article>
        )
      })}
      <small>Демо. Участие сохраняется только на этом устройстве.</small>
    </>
  )
}
