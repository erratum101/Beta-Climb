import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Bell, Bookmark, CalendarDays, CheckCheck, ChevronRight, CircleAlert, CircleCheck, Clock, Trophy } from 'lucide-react'
import { formatDayLabel } from '../entities/attempt'
import { BackLink, Empty, Segment, useOrigin } from '../features/community/Kit'
import { community, useBook } from '../features/community/model'
import { Post } from '../features/community/Feed'
import { useNotices } from '../features/community/notices'
import { RouteList } from '../features/climbs/RoutePicker'

function useTab() {
  const { state } = useLocation()
  const [params, change] = useSearchParams()
  return {
    index: Number(params.get('tab') === '1'),
    select: (i: number) => change(i ? { tab: '1' } : {}, { replace: true, state }),
  }
}

export function SavedPage() {
  const { catalog, sorted, posts, flags } = useBook()
  const tab = useTab()
  const ids = flags.filter(f => f.startsWith('save:')).map(f => f.slice(5)).reverse()
  const walls = ids.flatMap(id => catalog.filter(w => 'wall:' + w.id === id))
  const publications = ids.flatMap(id => {
    const i = community.findIndex(w => w.id === id)
    const own = posts.find(p => p.id === id && sorted.some(a => a.id === p.attempt))
    return own || i >= 0 ? [<Post key={id} i={i < 0 ? undefined : i} own={own} />] : []
  })
  const postTab = tab.index === 1
  return (
    <main className="screen bc">
      <header className="bc-top bc-row"><BackLink /><h1 className="bc-grow">Сохранённое</h1></header>
      <Segment options={['Трассы · ' + walls.length, 'Публикации · ' + publications.length]} {...tab} />
      {!(postTab ? publications.length : walls.length) ? (
        <Empty icon={<Bookmark />} title={postTab ? 'Нет сохранённых публикаций' : 'Нет сохранённых трасс'}>
          <p>Нажми на закладку {postTab ? 'под публикацией' : 'на карточке трассы'}, чтобы вернуться к ней позже.</p>
          <Link className="bc-action" to={postTab ? '/home' : '/climbs'}>{postTab ? 'Открыть ленту' : 'Выбрать трассу'}</Link>
        </Empty>
      ) : postTab ? <div className="bc-stream">{publications}</div> : <RouteList walls={walls} />}
    </main>
  )
}

export function NotificationsPage() {
  const { notices, unread, mark } = useNotices()
  const origin = useOrigin()
  const tab = useTab()
  const visible = tab.index ? unread : notices
  return (
    <main className="screen bc">
      <header className="bc-top bc-row">
        <BackLink /><h1 className="bc-grow">Уведомления</h1>
        <button className="bc-round" aria-label="Прочитать все" title="Прочитать все" disabled={!unread.length}
          onClick={() => mark(unread.map(n => n.id))}><CheckCheck /></button>
      </header>
      <Segment options={['Все', 'Новые · ' + unread.length]} {...tab} />
      {visible.length ? (
        <div className="bc-rows bc-notices">
          {visible.map(n => {
            const Icon = n.type === 'events' ? CalendarDays : n.type === 'challenges' ? Trophy :
              n.type === 'processing' ? Clock : n.type === 'failed' || n.type === 'rejected' ? CircleAlert : CircleCheck
            return (
              <Link key={n.id} className="bc-choice" data-unread={unread.includes(n)}
                to={n.href} state={origin} onClick={() => mark([n.id])}>
                <span className="bc-thumb"><Icon size={22} /></span>
                <span className="bc-grow">
                  <strong>{n.title}</strong>
                  <small>{n.detail}</small>
                  {!!n.time && <time dateTime={new Date(n.time).toISOString()}>
                    {formatDayLabel(new Date(n.time).toISOString())} · {new Date(n.time).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}
                  </time>}
                </span>
                <ChevronRight size={17} />
              </Link>
            )
          })}
        </div>
      ) : (
        <Empty icon={<Bell />} title={tab.index ? 'Всё прочитано' : 'Уведомлений пока нет'}>
          <p>Здесь появятся статусы разборов и события, в которых ты участвуешь.</p>
          {tab.index && !!notices.length
            ? <button onClick={() => tab.select(0)}>Все уведомления</button>
            : <Link className="bc-action" to="/home?tab=events">Посмотреть события</Link>}
        </Empty>
      )}
    </main>
  )
}
