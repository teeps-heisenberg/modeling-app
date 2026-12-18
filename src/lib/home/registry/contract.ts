import { contract, Facet, service } from 'plankton'
import type { ActiveWorkspace } from '@src/lib/workspaces/tabs'

export interface FactoryJob {
  id: string
  title: string
  status: string
  createdAt?: string
  updatedAt?: string
  tone?: 'active' | 'pending' | 'complete'
}

export interface PersonalPlugin {
  id: string
  title: string
}

// Providers own the account, order and lifetime of the items shown on Homebase.
export const {
  libraryProjectWorkspaceFacet,
  factoryJobsFacet,
  factoryJobsNoticeFacet,
  factoryJobActionsService,
  personalPluginsFacet,
} = contract({
  // A workspace can keep project opens in its own layout while browsing Libraries.
  libraryProjectWorkspaceFacet: new Facet<
    string | undefined,
    string | undefined
  >('home.libraryProjectWorkspace', (items) => items.find(Boolean)),
  // Return true when the active project can open the form in its own tab.
  factoryJobActionsService: service<{ start(tab?: ActiveWorkspace): boolean }>(
    'home.factoryJobActions'
  ),
  factoryJobsNoticeFacet: new Facet<string | undefined, string | undefined>(
    'home.factoryJobsNotice',
    (items) => items.find(Boolean)
  ),
  factoryJobsFacet: new Facet<readonly FactoryJob[], readonly FactoryJob[]>(
    'home.factoryJobs',
    (items) => items.flat()
  ),
  personalPluginsFacet: new Facet<
    readonly PersonalPlugin[],
    readonly PersonalPlugin[]
  >('home.personalPlugins', (items) => items.flat()),
})
