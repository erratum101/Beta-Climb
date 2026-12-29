import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactElement } from 'react'
import './actionWithError.css'

export function ActionWithError({ error, children }: { error: string | null; children: ReactElement }) {
  const reduced = useReducedMotion()
  return (
    <div className="action-with-error">
      <AnimatePresence>
        {error && (
          <motion.div
            className="action-error"
            initial={{ height: 0 }}
            animate={{ height: 'auto' }}
            exit={{ height: 0 }}
            transition={{ duration: reduced ? 0 : 0.32, ease: [0.22, 1, 0.36, 1] }}
          >
            <div role="alert">{error}</div>
          </motion.div>
        )}
      </AnimatePresence>
      {children}
    </div>
  )
}
