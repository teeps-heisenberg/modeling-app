import {
  destinationFor,
  type Section,
  type InterfaceTarget,
} from '@src/lib/home/destinations'
export {
  destinationFor,
  type Section,
  type InterfaceTarget,
} from '@src/lib/home/destinations'
import toast from 'react-hot-toast'
import { useApp } from '@src/lib/boot'
import { reportRejection } from '@src/lib/trap'
import {
  workspaceDefinitionsFacet,
  workspaceTabsService,
} from '@src/lib/workspaces/registry/contract'
import { openHomeTab } from '@src/lib/workspaces/tabTransition'
import { factoryJobActionsService } from '@src/lib/home/registry/contract'
import { routerService } from '@src/registry/contracts/router'

type Target =
  | InterfaceTarget
  | {
      area?: never
      action?: 'new-job' | 'new-plugin'
      job?: string
      plugin?: string
    }

export function useOpenWorkspace(section: Section) {
  const { registry } = useApp()
  return ({ area, ...params }: Target = {}) => {
    const workspace = destinationFor(
      section,
      registry.get(workspaceDefinitionsFacet)
    )
    // An unknown workspace would silently fall back to the default workspace.
    if (!workspace) {
      toast.error(`The ${section} workspace isn't available yet.`)
      return
    }
    const tabs = registry.optional(workspaceTabsService)
    const job =
      params.action === 'new-job'
        ? registry.optional(factoryJobActionsService)
        : undefined
    const openHome = () =>
      openHomeTab(
        tabs,
        registry.required(routerService).navigate,
        workspace,
        job ? 'factory.jobs' : area,
        params,
        job ? { preferActive: true, revealOnce: true } : undefined
      )
    void (job ? job.start(openHome) : openHome()).catch(reportRejection)
  }
}
