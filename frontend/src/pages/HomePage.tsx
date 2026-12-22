import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Plus } from 'lucide-react'
import { useSession } from '../app/session'
import { authors, community, routePath, useBook } from '../features/community/model'
import { useStory, MyStory, StoryEditor } from '../features/community/Story'
import { Activities, Avatar, Post, Publish } from '../features/community/Feed'
import { AttemptRow, Inbox, Recommendations, Segment, Sheet } from '../features/community/Kit'
import { attemptHref } from '../entities/attempt'

export function HomePage() {
  const { profile } = useSession()
  const { sorted, flags, posts } = useBook()
  const [params, change] = useSearchParams()
  const [tab, setTab] = useState(0)
  const [story, view] = useState<number>()
  const personal = useStory()
  const [compose, setCompose] = useState(false)
  const saved = params.get('feed') === 'saved'
  const first = sorted[0]
  const visible = (id: string) => !saved || flags.includes('save:' + id)
  const savedPosts = posts.filter((p) => visible(p.id) && sorted.some((a) => a.id === p.attempt))

  const feed = community
    .map((_, i) => i)
    .filter((i) => visible(community[i].id))
    .sort((a, b) => Number(flags.includes('follow:' + b)) - Number(flags.includes('follow:' + a)))
  return (
    <main className="screen bc">
      <header className="bc-row bc-top">
        <Link to="/profile" className="bc-row bc-grow">
          <Avatar />
          <h1>{profile?.nickname}</h1>
        </Link>
        <Inbox />
      </header>
      <div className="bc-rail bc-stories">
        <button onClick={() => setCompose(true)}>
          <span>
            <Plus size={25} />
            <Avatar />
          </span>
          История
        </button>
        <MyStory data={personal} />
        {first && (
          <Link to={attemptHref(first)}>
            <span>
              {first.thumbnailUrl && <img src={first.thumbnailUrl} alt="" />}
              <Avatar />
            </span>
            Мой пролаз
          </Link>
        )}
        {community.map((wall, i) => (
          <button key={wall.id} onClick={() => view(i)}>
            <span>
              <img src={wall.photo} alt="" />
              <Avatar i={i} />
            </span>
            {authors[i].split(' ')[0]}
          </button>
        ))}
      </div>
      {saved ? (
        <button className="bc-action" onClick={() => change({})}>
          Вернуться в ленту
        </button>
      ) : (
        <Segment options={['Для вас', 'Челленджи', 'События']} index={tab} select={setTab} />
      )}
      <div className="bc-stream" key={saved ? 'saved' : tab}>
        {tab !== 0 && !saved ? (
          <Activities events={tab === 2} />
        ) : (
          <>
            {first && !saved && (
              <section>
                <Link className="bc-row bc-section" to="/history">
                  <h2>Последняя попытка</h2>
                  <ArrowRight />
                </Link>
                <AttemptRow a={first} />
                {first.primaryAction && <p className="bc-advice">{first.primaryAction}</p>}
              </section>
            )}
            {saved && !savedPosts.length && !feed.length && <p>Пока нет сохранённых публикаций.</p>}
            {savedPosts.map((p) => (
              <Post key={p.id} own={p} />
            ))}
            {feed.map((i, j) => (
              <div key={i}>
                <Post i={i} />
                {j === 0 && !saved && <Recommendations />}
              </div>
            ))}
            <small>Демо сообщества. Подписки, реакции и записи видны только на этом устройстве.</small>
          </>
        )}
      </div>
      {compose && (
        <Publish
          attempts={sorted}
          close={() => {
            setCompose(false)
            setTab(0)
            change({})
          }}
        >
          <StoryEditor data={personal} close={() => setCompose(false)} />
        </Publish>
      )}
      {story !== undefined && (
        <Sheet title={authors[story]} close={() => view(undefined)}>
          <img className="bc-story-img" src={community[story].photo} alt={community[story].name} />
          <p>
            {community[story].gym} · {community[story].grade} · Демо
          </p>
          <Link className="bc-action" to={routePath(community[story].id)}>
            {community[story].name}
            <ArrowRight />
          </Link>
          <button className="bc-muted" onClick={() => view((story + 1) % community.length)}>
            Следующая история
          </button>
        </Sheet>
      )}
    </main>
  )
}
