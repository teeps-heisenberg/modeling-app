import {
  getActionButtonClasses,
  type ActionButtonVariant,
} from '@src/components/actionButtonStyles'
import { CustomIcon } from '@src/components/CustomIcon'
import { ActionButton } from '@src/components/ActionButton'
import { useSignals } from '@preact/signals-react/runtime'
import { useApp } from '@src/lib/boot'
import {
  foreignImportMessage,
  MultipleSolidsError,
  sameProject,
} from '@src/lib/manufacturing/part'
import { projectSessionService } from '@src/lib/projectSession/next/contract'
import {
  workspaceAreasFacet,
  workspaceTabsService,
} from '@src/lib/workspaces/registry/contract'
import { leaves } from '@src/lib/workspaces/layout'
import { workspaceVisibilityService } from '@src/lib/workspaces/registry/visibility'
import { isErr } from '@src/lib/trap'
import { openExternalBrowserIfDesktop } from '@src/lib/openWindow'
import { withSiteBaseURL } from '@src/lib/withBaseURL'
import styles from './Factory.module.css'

export function Portal({
  job,
  variant,
}: {
  job?: string
  variant?: ActionButtonVariant
}) {
  const href = withSiteBaseURL(
    '/account/manufacturing' + (job ? '?job=' + encodeURIComponent(job) : '')
  )
  return (
    <a
      className={
        variant ? getActionButtonClasses({ variant }) : styles.secondary
      }
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={openExternalBrowserIfDesktop(href)}
    >
      {job ? 'View job in Zoo Manufacturing' : 'View Zoo Manufacturing jobs'}{' '}
      <CustomIcon
        name="arrowRight"
        className="h-4 w-4 -rotate-45"
        aria-hidden
      />
    </a>
  )
}

export function UploadPortal() {
  const href = withSiteBaseURL('/manufacturing/portal')
  return (
    <a
      className="text-primary underline"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={openExternalBrowserIfDesktop(href)}
    >
      Zoo Manufacturing web portal
    </a>
  )
}

function revealError(element: HTMLDivElement | null) {
  element?.scrollIntoView({ block: 'nearest' })
}

function SolidHelp({ issue }: { issue: MultipleSolidsError }) {
  useSignals()
  const { registry } = useApp()
  const sessions = registry.optional(projectSessionService)
  const opening = sessions?.currentSession.value
  const project = opening?.project.value
  const visibility = registry.optional(workspaceVisibilityService)
  const chat = registry
    .observe(workspaceAreasFacet)
    .value.find((area) => area.scope === 'project' && area.id === 'ttc')
  if (
    !chat ||
    !visibility ||
    !project?.metadata.readWriteAccess ||
    !sameProject(
      { root: project.contents.path, id: project.storage?.projectId },
      issue.project
    )
  )
    return null

  if (visibility.isOpen(chat.id))
    return (
      <p className="m-0 text-sm" role="status">
        <strong>Ask Zookeeper:</strong> “How can I split {issue.entry} into one
        KCL file per part?”
      </p>
    )
  return (
    <ActionButton
      Element="button"
      type="button"
      variant="secondary"
      size="sm"
      className="self-start"
      onClick={() => {
        if (
          !opening ||
          opening.signal.aborted ||
          sessions?.currentSession.peek() !== opening
        )
          return
        visibility.setOpen(chat, true)
        const workspace = registry
          .optional(workspaceTabsService)
          ?.library.active.peek()
        const pane =
          workspace &&
          leaves(workspace.get()).find(
            (item) => item.areaId === chat.id && !item.collapsed
          )
        if (pane) workspace.revealPlacement(pane.id)
      }}
    >
      <CustomIcon name="sparkles" className="size-4 text-chat" aria-hidden />
      Open Zookeeper for help
    </ActionButton>
  )
}

export function ModelError({
  issue,
  id,
  className,
}: {
  issue: string | Error
  id?: string
  className?: string
}) {
  if (issue instanceof MultipleSolidsError)
    return (
      <div className={styles.solidWarning} ref={revealError}>
        <div role="alert" id={id} className={styles.solidDescription}>
          <strong className="flex items-center gap-1.5 text-warn-80 dark:text-warn-20">
            <CustomIcon
              name="triangleExclamation"
              className="size-5 shrink-0"
              aria-hidden
            />
            One solid body per part
          </strong>
          <p className="m-0">{issue.message} Hidden solids count.</p>
          <p className="m-0">
            Save each part in its own KCL file, or combine the bodies if they
            form one part.
          </p>
        </div>
        <SolidHelp issue={issue} />
      </div>
    )
  const message = isErr(issue) ? issue.message : issue
  return (
    <div role="alert" id={id} className={className} ref={revealError}>
      {message}
      {message === foreignImportMessage && (
        <>
          {' '}
          Upload it to the <UploadPortal />.
        </>
      )}
    </div>
  )
}

export function StepUploadHelp() {
  return (
    <div className="space-y-1 text-2">
      <p className="m-0">
        There’s an even easier option! Upload your STEP files directly to the{' '}
        <UploadPortal />.
      </p>
      <p className="m-0">
        If your STEP file is an unchanged export of a native KCL model, submit
        that KCL model from its project to keep future revisions linked.
      </p>
    </div>
  )
}

export function FileUploadHelp() {
  return (
    <p className="m-0 text-2">
      Add standalone KCL files to a project before submitting. For STEP or STP,
      use the <UploadPortal />.
    </p>
  )
}
