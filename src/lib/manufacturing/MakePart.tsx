import { useSignals } from '@preact/signals-react/runtime'
import { useEffect, useState } from 'react'
import {
  discardQuestion,
  DiscardActions,
} from '@src/lib/manufacturing/DiscardActions'
import { ActionButton } from '@src/components/ActionButton'
import { CustomIcon } from '@src/components/CustomIcon'
import { useApp } from '@src/lib/boot'
import { ManufactureWidget } from '@src/lib/home/Widgets'
import type {
  FactoryAccount,
  FactoryDraft,
} from '@src/lib/manufacturing/account'
import type { FactoryOptions } from '@src/lib/manufacturing/api'
import { Specifications } from '@src/lib/manufacturing/Specifications'
import {
  partExtension,
  sameProject,
  type Part,
} from '@src/lib/manufacturing/part'
import { type Binding, usePartPicker } from '@src/lib/manufacturing/PartPicker'
import {
  FileUploadHelp,
  ModelError,
  StepUploadHelp,
} from '@src/lib/manufacturing/Portal'
import { factoryService } from '@src/lib/manufacturing/registry/contract'
import { projectSessionService } from '@src/lib/projectSession/next/contract'
import { workspaceTabsService } from '@src/lib/workspaces/registry/contract'
import styles from './Factory.module.css'

export function MakePart({ binding }: { binding?: Binding }) {
  useSignals()
  const { registry } = useApp()
  const state = registry.optional(factoryService)?.value
  const project = binding?.opening.project.value
  return (
    <div className={`${styles.area} ${styles.handoff}`}>
      <QuoteSetup
        key={JSON.stringify([
          state && 'account' in state ? state.generation : 'unavailable',
          project?.storage?.projectId,
          project?.contents.path,
          binding?.activePath,
        ])}
        binding={binding}
      />
    </div>
  )
}

function QuoteSetup({ binding }: { binding?: Binding }) {
  useSignals()
  const { registry } = useApp()
  const tabs = registry.required(workspaceTabsService)
  const management = tabs.library.management.value
  const tabId = tabs.activeId.value
  const factory = registry.optional(factoryService)
  const state = factory?.value
  const account = state && 'account' in state ? state.account : undefined
  const draft = account?.draft.value
  const opening = binding?.opening
  const project = opening?.project.value
  const activePath = binding?.activePath
  const workspace = !binding
    ? 'manufacture'
    : !activePath
      ? 'manufacture-project'
      : partExtension.test(activePath)
        ? 'manufacture-kcl'
        : 'manufacture-file'
  const available = management?.options.some(
    (option) => option.id === workspace
  )
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [replace, setReplace] = useState<FactoryDraft>()
  const [problem, setProblem] = useState('')
  const blocked =
    account?.pending.value || account?.uncertain.value || draft?.copyUncertain
  const unfinished = draft?.receipt ? undefined : draft?.parts
  const candidate = draft?.receipt ? undefined : draft?.candidate
  const existing = unfinished?.[0] ?? candidate
  const { selected, chooseProjectPart, busy, error, isStep } = usePartPicker({
    binding,
    select(part, projectRoot) {
      if (!canPrepare(part.entry)) {
        setProblem('The model or quote changed. Try again.')
        return
      }
      void open({
        candidate: part,
        projectRoot,
        fields: edits,
      })
    },
  })

  function matches(part: Part) {
    return (
      !!selected &&
      part.entry === selected &&
      !!part.project &&
      !!project &&
      sameProject(part.project, {
        root: project.contents.path,
        id: project.storage?.projectId,
      })
    )
  }
  const matchingPart = unfinished?.some(matches)
  const matchingCandidate = !!candidate && matches(candidate)
  const alreadySelected = matchingPart || matchingCandidate
  const editSpecs = matchingCandidate && !matchingPart
  const conflict = !!selected && !!existing && !alreadySelected
  const confirming = conflict && replace === draft && !blocked
  const fields = editSpecs ? (draft?.fields ?? {}) : edits

  function canPrepare(entry: string) {
    const tab = tabs.items
      .peek()
      .find((item) => item.id === tabs.activeId.peek())
    return (
      account &&
      !account.lifetime.aborted &&
      factory?.peek() === state &&
      account.draft.peek() === draft &&
      !account.pending.peek() &&
      !account.uncertain.peek() &&
      !draft?.copyUncertain &&
      opening &&
      !opening.signal.aborted &&
      tab?.id === tabId &&
      tab?.scope === 'file' &&
      tab.opening === opening &&
      tab.file === entry &&
      registry.optional(projectSessionService)?.currentSession.peek() ===
        opening
    )
  }

  async function open(next?: FactoryDraft) {
    if (!management || !available) return
    if (account && next) account.draft.value = next
    try {
      await management.select(workspace)
    } catch {
      if (account && draft && account.draft.peek() === next)
        account.draft.value = draft
      setProblem('Could not open Manufacture. Try again.')
    }
  }

  const model = selected ?? existing?.entry
  const showAction = !!(blocked || existing || selected || !binding)
  return (
    <form
      className={styles.make}
      onSubmit={(event) => {
        event.preventDefault()
        setProblem('')
        if (!available || busy || !showAction || confirming) return
        if (!account || blocked) void open()
        else if (!selected) void open(draft?.receipt ? {} : undefined)
        else if (!canPrepare(selected))
          setProblem('The model or quote changed. Try again.')
        else if (alreadySelected) void open()
        else if (conflict) setReplace(draft)
        else void chooseProjectPart()
      }}
    >
      <ManufactureWidget
        startAction={
          available && showAction ? (
            confirming ? (
              <DiscardActions
                disabled={busy}
                keep={() => setReplace(undefined)}
                discard={() => {
                  if (!selected || !canPrepare(selected)) {
                    setProblem('The model or quote changed. Try again.')
                    return
                  }
                  void chooseProjectPart()
                }}
              />
            ) : (
              <ActionButton
                Element="button"
                type="submit"
                variant="primary"
                className={styles.primary}
                disabled={busy}
                aria-busy={busy}
              >
                {busy ? (
                  'Preparing…'
                ) : blocked ? (
                  draft?.copyUncertain ? (
                    'Check copy'
                  ) : (
                    'Check job'
                  )
                ) : (
                  <span>
                    Manufacture
                    <span className={styles.fullLabel}> your design</span>
                  </span>
                )}
              </ActionButton>
            )
          ) : binding ? null : undefined
        }
      >
        <div className={styles.setup}>
          {model && (
            <div className={styles.model}>
              <CustomIcon
                name="model"
                className="h-4 w-4 shrink-0 text-2"
                aria-hidden
              />
              <span className="truncate" dir="rtl" title={model}>
                <bdi>{model}</bdi>
              </span>
            </div>
          )}
          {selected && !blocked && (
            <span className="text-xs text-2">
              Only saved files are included.
            </span>
          )}
          {!selected &&
            (isStep ? (
              <StepUploadHelp />
            ) : (
              <div className="space-y-1 text-xs">
                {binding && (
                  <p className="m-0 text-2">
                    Select a KCL model in Project Files.
                  </p>
                )}
                <FileUploadHelp />
              </div>
            ))}
          {blocked ? (
            <span role="status" className="text-xs text-2">
              {draft?.copyUncertain
                ? 'Check the Zoo Cloud copy before starting another submission.'
                : 'Check the current Zoo Manufacturing job before starting another.'}
            </span>
          ) : !selected && existing ? (
            <div className="text-xs text-2">
              {[
                existing.source,
                draft?.fields?.[existing.entry + ':material'],
                draft?.fields?.[existing.entry + ':finish'],
                draft?.fields?.[existing.entry + ':quantity'] &&
                  `Qty ${draft.fields[existing.entry + ':quantity']}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          ) : account &&
            selected &&
            available &&
            (!alreadySelected || editSpecs) ? (
            <QuickSpecs
              account={account}
              entry={selected}
              fields={fields}
              busy={busy}
              edit={(name, value) => {
                if (!editSpecs) {
                  setEdits((values) => ({ ...values, [name]: value }))
                  return
                }
                if (!canPrepare(selected)) return
                account.draft.value = {
                  ...draft,
                  fields: { ...draft?.fields, [name]: value },
                }
              }}
            />
          ) : null}
          {(error || problem) && (
            <span role="alert" className="text-xs">
              <ModelError message={error || problem} />
            </span>
          )}

          {confirming && <output className="text-xs">{discardQuestion}</output>}
        </div>
      </ManufactureWidget>
    </form>
  )
}

function QuickSpecs({
  account,
  entry,
  fields,
  edit,
  busy,
}: {
  account: FactoryAccount
  entry: string
  fields: Readonly<Record<string, string>>
  edit: (name: string, value: string) => void
  busy: boolean
}) {
  const [catalog, setCatalog] = useState<FactoryOptions>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    account
      .options(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        if (result.materials.length && result.finishes.length)
          setCatalog(result)
        else setFailed(true)
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [account, attempt])

  if (failed)
    return (
      <div className="flex items-center justify-between gap-2 text-xs text-2">
        <span role="status">Zoo Manufacturing options unavailable</span>
        <button
          type="button"
          className={styles.secondary}
          onClick={() => retry(attempt + 1)}
        >
          Retry
        </button>
      </div>
    )
  if (!catalog)
    return (
      <span role="status" className="text-xs text-2">
        Loading Zoo Manufacturing options…
      </span>
    )
  return (
    <fieldset className={styles.specs} disabled={busy}>
      <Specifications
        catalog={catalog}
        optional
        input={(name, fallback = '') => ({
          name: entry + ':' + name,
          value: fields[entry + ':' + name] ?? fallback,
          onChange(event) {
            edit(entry + ':' + name, event.currentTarget.value)
          },
        })}
      />
    </fieldset>
  )
}
