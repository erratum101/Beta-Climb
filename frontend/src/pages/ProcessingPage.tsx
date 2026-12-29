import { useRef, useState, type ChangeEvent } from 'react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useBook } from '../features/community/model'
import { useSession } from '../app/session'
import { stageVideoForEdit, VIDEO_FILE_ACCEPT } from '../features/capture/CaptureGuide'
import type { AnalysisStage } from '../shared/api'
import { ScreenHeader } from '../shared/ui/ScreenHeader'
import { ActionWithError } from '../shared/ui/ActionWithError'
import { IconFall } from '../shared/ui/icons'
import { VideoProgress } from '../shared/ui/VideoProgress'

const STEPS: { id: Exclude<AnalysisStage, 'done'>; title: string }[] = [
  { id: 'holds', title: 'Определяем зацепки и трассу' },
  { id: 'movement', title: 'Отслеживаем руки, ноги и корпус' },
  { id: 'rules', title: 'Собираем рекомендации' },
]

function stageIndex(stage: AnalysisStage): number {
  if (stage === 'holds') return 0
  if (stage === 'movement') return 1
  if (stage === 'rules') return 2
  return 3
}

export function ProcessingPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { state } = useLocation()
  const { links } = useBook()
  const { attempts, ready, statusError } = useSession()
  const attempt = attempts.find((item) => item.id === id)
  const videoRef = useRef<HTMLInputElement>(null)
  const [pickError, setPickError] = useState('')

  function pickVideo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!stageVideoForEdit(file)) {
      setPickError('Выбери видео попытки.')
      return
    }
    setPickError('')
    navigate('/attempt/new' + (id && links[id] ? '?wall=' + encodeURIComponent(links[id]) : ''), { state })
  }

  if (!ready) return null
  if (!attempt) return <Navigate to="/climbs" replace />

  const current = stageIndex(attempt.stage)
  const rejected = attempt.status === 'rejected'
  const stopped = rejected || attempt.status === 'failed'

  if (!stopped) {
    const finished = attempt.status === 'ready' || attempt.status === 'limited'
    const completed = finished ? STEPS.length : Math.min(current, STEPS.length - 1)
    return <VideoProgress
      title={finished ? 'Разбор готов' : 'Разбираем пролаз'}
      description={finished ? 'Открываем результаты' : 'Анализируем движения и ищем, что улучшить'}
      progress={Math.round(completed / STEPS.length * 100)}
      steps={STEPS.map(step => step.id === 'holds' && attempt.routeName ? 'Готовим видео и трассу' : step.title)}
      completed={completed}
      note={statusError ? 'Связь прервалась. Проверим статус снова.' : 'Можно закрыть приложение. Разбор сохранится в истории.'}
      onComplete={finished ? () => navigate(`/attempt/${attempt.id}`, { replace: true, state }) : undefined}
    />
  }

  return (
    <div className="screen">
      <ScreenHeader
        title="Разбор не получился"
        onBack={() => navigate(state?.from || '/climbs', { state: state?.parent })}
      />
      {current < STEPS.length && <ol className="step-list stagger">
        <li className="step is-failed">
          <span className="step-mark" aria-hidden="true">!</span>
          <span>{STEPS[current].id === 'holds' && attempt.routeName ? 'Готовим видео и подтверждённую трассу' : STEPS[current].title}</span>
        </li>
      </ol>}
      <article className="card fail-card">
          <div className="fail-art">
            <IconFall size={72} />
          </div>
          <p className="card-kicker">{attempt.rejectReason || (rejected ? 'Данных для разбора недостаточно' : 'Ошибка обработки')}</p>
          {attempt.rejectReason ? null : <p>{rejected ? 'Попробуй снять трассу целиком с неподвижной камеры.' : 'Не удалось завершить обработку видео.'}</p>}
          {attempt.limitations?.length ? <ul>{attempt.limitations.map((reason) => <li key={reason}>{reason}</li>)}</ul> : null}
          <ActionWithError error={pickError}>
            <button type="button" className="btn btn-orange" onClick={() => videoRef.current?.click()}>
              Добавить новое видео
            </button>
          </ActionWithError>
          <input ref={videoRef} type="file" accept={VIDEO_FILE_ACCEPT} onChange={pickVideo} hidden />
      </article>
    </div>
  )
}
