import { contract, Facet, service } from 'plankton'
import type { ComponentType } from 'react'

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
  // Confirm replacement before navigating in either a project or Home.
  factoryJobActionsService: service<{
    Jobs: ComponentType
    start(openHome: () => Promise<void>): Promise<void>
  }>('home.factoryJobActions'),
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
