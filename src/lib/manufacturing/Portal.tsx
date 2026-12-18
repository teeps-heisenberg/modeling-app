import {
  getActionButtonClasses,
  type ActionButtonVariant,
} from '@src/components/actionButtonStyles'
import { CustomIcon } from '@src/components/CustomIcon'
import { foreignImportMessage } from '@src/lib/manufacturing/part'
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

export function ModelError({ message }: { message: string }) {
  return (
    <>
      {message}
      {message === foreignImportMessage && (
        <>
          {' '}
          Upload it to the <UploadPortal />.
        </>
      )}
    </>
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
