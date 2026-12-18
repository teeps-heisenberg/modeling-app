import type { RouterRegistryService } from '@src/registry/contracts/router'
import { useEffect, useLayoutEffect, useRef } from 'react'
import { reportRejection } from '@src/lib/trap'
// eslint-disable-next-line zds/no-react-router-hooks -- Router boundary: synchronize locations and stop navigation before loaders run.
import { useBlocker, useLocation, useNavigate } from 'react-router-dom'

export function useNavigationConfirmation(
  confirm: (from: string, to: string) => Promise<boolean> | undefined
) {
  const decision = useRef<Promise<boolean>>(undefined)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    decision.current = confirm(currentLocation.pathname, nextLocation.pathname)
    return !!decision.current
  })
  useEffect(() => {
    const pending = decision.current
    if (blocker.state !== 'blocked' || !pending) return
    let active = true
    void pending.then(
      (allow) => {
        if (!active || decision.current !== pending) return
        decision.current = undefined
        if (allow) blocker.proceed()
        else blocker.reset()
      },
      (error: unknown) => {
        if (active && decision.current === pending) blocker.reset()
        reportRejection(error)
      }
    )
    return () => {
      active = false
    }
  }, [blocker])
}

export function RouterServiceSync({
  router,
}: {
  router: RouterRegistryService
}) {
  const location = useLocation()
  const navigate = useNavigate()

  useLayoutEffect(() => router.setNavigate(navigate), [router, navigate])

  useLayoutEffect(() => {
    router.setLocation(location)
  }, [router, location])

  return null
}
