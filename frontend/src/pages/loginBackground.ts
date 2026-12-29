import { useLayoutEffect, useRef, useState } from 'react'

// Reuse the decoded animation across the splash and login screens.
let animation: HTMLImageElement | undefined

export function isLoginBackgroundReady() {
  return animation?.complete && animation.naturalWidth > 0
}

export function useLoginBackground(enabled = true) {
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  useLayoutEffect(() => {
    if (!enabled || !host.current) return
    const image = animation ??= new Image()
    image.alt = ''
    image.draggable = false
    image.onload = () => setReady(true)
    image.onerror = () => {
      image.onerror = () => setReady(true)
      image.src = '/climbing/hero.webp'
    }
    if (!image.src) image.src = '/bg.webp'
    host.current.replaceChildren(image)
    if (image.complete && image.naturalWidth) setReady(true)
    return () => {
      image.onload = image.onerror = null
    }
  }, [enabled])
  return { host, ready }
}
