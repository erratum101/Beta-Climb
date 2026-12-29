import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { IconPlus } from '../shared/ui/icons'
import { ArrowRight } from 'lucide-react'
import { community, useBook } from '../features/community/model'
import { useStory, MyStory, StoryEditor, StoryRing } from '../features/community/Story'
import { StoryViewer } from '../features/community/StoryViewer'
import { demoStories } from '../features/community/storyDemos'
import { StoryHeader } from '../features/community/StoryHeader'
import { Activities, Post, Publish } from '../features/community/Feed'
import { AttemptRow, Recommendations, Segment } from '../features/community/Kit'

export function HomePage() {
  const screen = useRef<HTMLElement>(null)
  const { sorted, flags, posts } = useBook()
  const [params, change] = useSearchParams()
  const tab = params.get('tab') === 'events' ? 2 : params.get('tab') === 'challenges' ? 1 : 0
  const [story, view] = useState<number>()
  const personal = useStory()
  const [compose, setCompose] = useState(false)
  const saved = params.get('feed') === 'saved'
  const first = sorted[0]
  const visible = (id: string) => !saved || flags.includes('save:' + id)
  const savedPosts = posts.filter((p) => visible(p.id) && sorted.some((a) => a.id === p.attempt))

  const order = community
    .map((_, i) => i)
    .sort((a, b) => Number(flags.includes('follow:' + b)) - Number(flags.includes('follow:' + a)))
  const feed = order.filter((i) => visible(community[i].id))
  const stories = [...order.map((i) => demoStories[i]), ...demoStories.slice(community.length)]
  return (
    <main ref={screen} className="screen bc bc-home">
      <StoryHeader>
        <button aria-label="Добавить историю" onClick={() => setCompose(true)}>
          <span>
            <IconPlus size={25} />
          </span>
        </button>
        <MyStory data={personal} flags={flags} />
        {stories.map(({ name, avatar, items }, index) => {
          const seen = items.map((item) => flags.includes('story-seen:' + item.id))
          const firstStory = items[Math.max(0, seen.indexOf(false))]
          return (
            <button
              key={name}
              data-stack={index < 3 ? index : undefined}
              data-first-story={index === 0 && !personal.stories.length ? '' : undefined}
              onClick={() => view(index)}
            >
              <span>
                <img src={firstStory.photo} alt="" />
              </span>
              <span className="bc-face"><img src={avatar} alt="" /></span>
              <StoryRing seen={seen} />
              <b>{name.split(' ')[0]}</b>
            </button>
          )
        })}
      </StoryHeader>
      {saved ? (
        <button className="bc-action" onClick={() => change({})}>
          Вернуться в ленту
        </button>
      ) : (
        <Segment
          options={['Для вас', 'Челленджи', 'События']}
          index={tab}
          select={(index) => {
            change(index ? { tab: index === 2 ? 'events' : 'challenges' } : {}, { replace: true })
            screen.current?.scrollTo({ top: 0 })
          }}
        />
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
            change({})
          }}
        >
          <StoryEditor data={personal} close={() => setCompose(false)} />
        </Publish>
      )}
      {story !== undefined && (
        <StoryViewer groups={stories} start={story} flags={flags} close={() => view(undefined)} />
      )}
    </main>
  )
}
