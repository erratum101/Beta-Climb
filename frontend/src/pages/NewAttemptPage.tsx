import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { captureGuideSeen, CaptureGuide, CaptureSource, clearStagedVideo, peekStagedVideo } from '../features/capture/CaptureGuide'
import { readClipSession } from '../features/capture/clipSession'

export function NewAttemptPage() {
  const navigate = useNavigate()
  const { state, pathname, search } = useLocation()
  const leave = () => navigate(state?.from || '/home', { state: state?.parent })
  const [file] = useState(() => peekStagedVideo())
  const [resume] = useState(() => file ? null : readClipSession(pathname + search))

  useEffect(() => {
    if (file) clearStagedVideo()
  }, [file])

  if (file || resume || captureGuideSeen()) {
    return (
      <div className="app-shell">
        <CaptureSource onBack={leave} initialFile={file} resume={resume} animateExit={false} />
      </div>
    )
  }

  return <CaptureGuide onLeave={leave} onDone={leave} />
}
