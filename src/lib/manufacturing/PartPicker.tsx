import { isErr } from '@src/lib/trap'
import { useSignals } from '@preact/signals-react/runtime'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ActionButton } from '@src/components/ActionButton'
import { CustomIcon } from '@src/components/CustomIcon'
import { useApp } from '@src/lib/boot'
import { assertProjectPathWithoutSymlinks } from '@src/lib/fileSystem/projectPath'
import {
  capturePart,
  isProjectPdf,
  partExtension,
  readImports,
  stepExtension,
  type Part,
} from '@src/lib/manufacturing/part'
import {
  FileUploadHelp,
  ModelError,
  StepUploadHelp,
} from '@src/lib/manufacturing/Portal'
import { savedPart } from '@src/lib/manufacturing/project'
import { factoryService } from '@src/lib/manufacturing/registry/contract'
import { getRelativePathIfContained } from '@src/lib/paths'
import {
  projectSessionService,
  type OpenProjectSession,
} from '@src/lib/projectSession/next/contract'
import { workspaceTabsService } from '@src/lib/workspaces/registry/contract'
import styles from './Factory.module.css'

export interface Binding {
  opening: OpenProjectSession
  activePath?: string
}

interface PickerProps {
  binding?: Binding
  revision?: boolean
  select: (part: Part, projectRoot: string) => void
}

export function usePartPicker({
  binding,
  revision = false,
  select,
}: PickerProps) {
  useSignals()
  const app = useApp()
  const opening = binding?.opening
  const project = opening?.project.value
  const root = project?.contents.path
  const current = binding?.activePath
  const session = app.registry.optional(projectSessionService)
  const tabs = app.registry.optional(workspaceTabsService)
  const factory = app.registry.optional(factoryService)
  const state = factory?.value
  const account = state && 'account' in state ? state.account : undefined
  const paths = new Map<string, string>()
  const pdfs: string[] = []
  if (root && opening && session?.currentSession.value === opening) {
    for (const entry of session.listFiles()) {
      const relative = getRelativePathIfContained(root, entry.path)?.replaceAll(
        '\\',
        '/'
      )
      if (
        !relative ||
        entry.metadata?.type === 'symlink' ||
        /(^|\/)\./.test(relative)
      )
        continue
      if (isProjectPdf(relative)) pdfs.push(relative)
      if (partExtension.test(relative)) paths.set(relative, entry.path)
    }
  }
  const selected = current && paths.has(current) ? current : undefined
  const isStep = !!current && stepExtension.test(current)
  const scope = useMemo(
    () => ({ opening, selected, account, revision }),
    [opening, selected, account, revision]
  )
  const [status, setStatus] = useState<{
    scope: typeof scope
    busy: boolean
    error?: string
  }>()
  const task = useRef<{ scope: typeof scope; controller: AbortController }>(
    undefined
  )
  useLayoutEffect(
    () => () => {
      if (task.current?.scope === scope) task.current.controller.abort()
    },
    [scope]
  )
  const selectedStatus = status?.scope === scope ? status : undefined
  const busy = selectedStatus?.busy ?? false

  async function chooseProjectPart() {
    if (!opening || !selected || !root || !project || busy) return
    task.current?.controller.abort()
    const controller = new AbortController()
    task.current = { scope, controller }
    setStatus({ scope, busy: true })
    const tabId = tabs?.activeId.peek()
    const signal = AbortSignal.any([
      controller.signal,
      opening.signal,
      ...(account ? [account.lifetime] : []),
    ])
    const id = project.storage?.projectId

    let error: string | undefined
    try {
      signal.throwIfAborted()
      if (id && !account) {
        error = 'Sign in to use a saved project.'
        return
      }
      const result =
        id && account
          ? await savedPart(
              account.clientFor(signal),
              account.orgId,
              id,
              root,
              selected,
              revision
            )
          : await capturePart(
              project.metadata.title,
              selected,
              async (name) => {
                signal.throwIfAborted()
                const absolute = paths.get(name)
                if (!absolute) return
                await assertProjectPathWithoutSymlinks(
                  app.fileOperations,
                  root,
                  absolute
                )
                signal.throwIfAborted()
                return new Blob([(await opening.files.readBytes(name)).slice()])
              },
              async (data) => readImports(await app.wasmPromise)(data),
              { root, pdfs }
            )
      if (signal.aborted) return
      const tab = tabs?.items.peek().find((item) => item.id === tabId)
      if (
        session?.currentSession.peek() !== opening ||
        opening.project.peek().contents.path !== root ||
        opening.project.peek().storage?.projectId !== id ||
        factory?.peek() !== state ||
        (tabs &&
          (tabs.activeId.peek() !== tabId ||
            tab?.scope !== 'file' ||
            tab.opening !== opening ||
            tab.file !== selected))
      )
        error = 'The model or quote changed. Try again.'
      else if (isErr(result)) error = result.message
      else select(result, root)
    } catch {
      error =
        'Could not read the part. Check your files and reopen the project.'
    } finally {
      if (!controller.signal.aborted)
        setStatus({
          scope,
          busy: false,
          error: signal.aborted ? undefined : error,
        })
    }
  }

  return {
    selected,
    chooseProjectPart,
    isStep,
    busy,
    error: selectedStatus?.error,
    project,
    hasParts: paths.size > 0,
  }
}

export function PartPicker({
  action = 'Use this model',
  ...props
}: PickerProps & { action?: string }) {
  const {
    selected,
    chooseProjectPart,
    busy,
    error,
    project,
    hasParts,
    isStep,
  } = usePartPicker(props)
  return (
    <div className={styles.sections}>
      <section className={styles.stack}>
        {project && (
          <h3 className={styles.caption}>{project.metadata.title}</h3>
        )}
        {selected ? (
          <>
            <div className={styles.row}>
              <CustomIcon
                name="model"
                className="h-5 w-5 shrink-0 text-primary"
                aria-hidden
              />
              <span className="min-w-0 break-all">{selected}</span>
            </div>
            <span className="text-xs text-2">
              Use a model with one solid body. Only saved files are included.
            </span>
            <ActionButton
              Element="button"
              variant="primary"
              type="button"
              disabled={busy}
              onClick={() => void chooseProjectPart()}
            >
              {action}
            </ActionButton>
          </>
        ) : (
          <>
            <span className="text-2">
              {!project
                ? 'Open a project from Libraries and select a KCL model in Project Files.'
                : hasParts
                  ? 'Select a KCL model in Project Files.'
                  : 'Open a project with the KCL model you want to quote.'}
            </span>
            {isStep ? <StepUploadHelp /> : <FileUploadHelp />}
          </>
        )}
      </section>
      {busy && <output>Reading part…</output>}
      {error && (
        <div role="alert">
          <ModelError message={error} />
        </div>
      )}
    </div>
  )
}
