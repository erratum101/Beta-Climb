import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CaptureGuide, CaptureSource, clearStagedVideo, peekStagedVideo } from '../features/capture/CaptureGuide'

export function NewAttemptPage() {
  const navigate = useNavigate()
  const leave = () => navigate('/home')
  const [file] = useState(() => peekStagedVideo())

  useEffect(() => {
    if (file) clearStagedVideo()
  }, [file])

  if (file) {
    return (
      <div className="app-shell">
        <CaptureSource onBack={leave} initialFile={file} animateExit={false} />
      </div>
    )
  }

  return <CaptureGuide onLeave={leave} onDone={leave} />
}
