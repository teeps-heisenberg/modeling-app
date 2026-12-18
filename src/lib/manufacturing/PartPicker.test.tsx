import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react'
import { signal } from '@preact/signals-core'
import { factoryJobsFacet } from '@src/lib/home/registry/contract'
import { MakePart } from '@src/lib/manufacturing/MakePart'
import { createFactoryAccount } from '@src/lib/manufacturing/account'
import { factoryService } from '@src/lib/manufacturing/registry/contract'
import workspaces from '@src/lib/workspaces/registry'
import { workspaceTabsService } from '@src/lib/workspaces/registry/contract'
import { area } from '@src/lib/workspaces/presets'
import { contribute, provide, Registry } from 'plankton'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import editors from '@src/lib/editors/registry'
import { editorsService } from '@src/lib/editors/registry/contract'
import { requireSuccess } from '@src/lib/editors/testViews'
import { createProjectSessionService } from '@src/lib/projectSession/next/session'
import { projectSessionService } from '@src/lib/projectSession/next/contract'
import { PartPicker, usePartPicker } from '@src/lib/manufacturing/PartPicker'
import type * as PartModule from '@src/lib/manufacturing/part'
import type { Part } from '@src/lib/manufacturing/part'
import type { FactoryDraft } from '@src/lib/manufacturing/account'

let registry: Registry
const imports = vi.hoisted(() => vi.fn<(data: Blob) => Promise<string[]>>())
vi.mock('@src/lib/boot', () => ({
  useApp: () => ({
    registry,
    fileOperations: { stat: async () => ({ kind: 'file' }) },
  }),
}))
vi.mock('@src/lib/fs-zds', async () => ({
  default: (await import('node:path')).posix,
}))
vi.mock('@src/lib/wasm_lib_wrapper', () => ({}))
vi.mock('@src/lib/manufacturing/part', async (importOriginal) => ({
  ...(await importOriginal<typeof PartModule>()),
  readImports: () => imports,
}))
beforeEach(() => {
  vi.stubEnv('VITE_ZOO_BASE_DOMAIN', 'manufacturing.example')
  imports
    .mockReset()
    .mockImplementation(async (data) =>
      (await data.text()) === 'model' ? ['insert.kcl'] : []
    )
})
afterEach(async () => {
  cleanup()
  await registry.dispose()
  vi.unstubAllEnvs()
})

function openBracket(
  projects: ReturnType<typeof createProjectSessionService>,
  names: string[],
  cloudProjectId?: string
) {
  const root = cloudProjectId ? '/cloud/' + cloudProjectId : '/Bracket'
  return projects.openProject({
    storage: cloudProjectId
      ? { type: 'cloud', projectId: cloudProjectId }
      : undefined,
    contents: {
      name: 'Bracket',
      path: root,
      children: names.map((name) => ({
        name,
        path: root + '/' + name,
        children: null,
      })),
    },
    metadata: { title: 'Bracket', readWriteAccess: true },
  })
}

it('rejects project STEP and captures KCL imports and project PDFs without changing the editor', async () => {
  registry = new Registry()
  const readFile = vi.fn(async (path: string) =>
    new TextEncoder().encode(path.endsWith('/insert.kcl') ? 'insert' : 'model')
  )
  const writeFile = vi.fn()
  const projects = createProjectSessionService({ readFile, writeFile })
  await registry.configure([provide(projectSessionService, projects), editors])
  const opening = openBracket(projects, [
    'other.kcl',
    'main.kcl',
    'insert.kcl',
    'insert.STEP',
    'drawing.pdf',
    'notes.txt',
  ])
  const editor = requireSuccess(
    registry
      .required(editorsService)
      .openEditor('/Bracket/main.kcl', 'working copy')
  )
  const select = vi.fn<(part: Part, projectRoot: string) => void>()
  const picker = (activePath?: string) => (
    <PartPicker binding={{ opening, activePath }} select={select} />
  )
  const view = render(picker())
  expect(screen.queryByText('Use this model')).toBeNull()
  view.rerender(picker('notes.txt'))
  expect(screen.queryByText('Use this model')).toBeNull()
  view.rerender(picker('insert.STEP'))
  expect(screen.queryByRole('button', { name: 'Use this model' })).toBeNull()
  expect(
    screen.getByRole('link', { name: 'Zoo Manufacturing web portal' })
  ).toHaveAttribute(
    'href',
    'https://manufacturing.example/manufacturing/portal'
  )
  expect(
    screen.getByText(/unchanged export of a native KCL model/)
  ).toBeVisible()
  expect(select).not.toHaveBeenCalled()
  expect(readFile).not.toHaveBeenCalled()
  view.rerender(picker('main.kcl'))
  expect(screen.getByText('main.kcl')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Use this model' }))
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: 'updated' },
  })
  await vi.waitFor(() => expect(select).toHaveBeenCalledOnce())
  expect(select.mock.calls[0][1]).toBe('/Bracket')
  const { files, project } = select.mock.calls[0][0]
  expect(project).toEqual({ root: '/Bracket', pdfs: ['drawing.pdf'] })
  expect(files.map((file) => file.path)).toEqual(['main.kcl', 'insert.kcl'])
  expect(await files[0].data.text()).toBe('model')
  expect(await files[1].data.text()).toBe('insert')
  expect(editor.contents.value).toBe('updated')
  expect(readFile).toHaveBeenCalledTimes(2)
  expect(writeFile).not.toHaveBeenCalled()
})

it('directs standalone KCL to a project and STEP to the portal without offering an upload action', () => {
  registry = new Registry()
  const select = vi.fn()
  const { container } = render(<PartPicker select={select} />)
  expect(screen.getByText(/Open a project from Libraries/)).toBeVisible()
  expect(
    screen.getByText(/Add standalone KCL files to a project before submitting/)
  ).toBeVisible()
  expect(
    screen.getByRole('link', { name: 'Zoo Manufacturing web portal' })
  ).toHaveAttribute(
    'href',
    'https://manufacturing.example/manufacturing/portal'
  )
  expect(screen.queryByRole('button', { name: 'Choose file' })).toBeNull()
  expect(container.querySelector('input[type="file"]')).toBeNull()
  const picker = screen.getByText(/Open a project from Libraries/)
  fireEvent.drop(picker, {
    dataTransfer: { files: [new File(['geometry'], 'insert.stp')] },
  })
  fireEvent.drop(picker, {
    dataTransfer: { files: [new File(['source'], 'standalone.kcl')] },
  })
  expect(select).not.toHaveBeenCalled()
})

it('routes a KCL model that imports STEP to the portal without reading or selecting the STEP', async () => {
  registry = new Registry()
  imports.mockResolvedValue(['insert.step'])
  const readFile = vi.fn(async () => new TextEncoder().encode('model'))
  const projects = createProjectSessionService({ readFile, writeFile: vi.fn() })
  await registry.configure([provide(projectSessionService, projects)])
  const opening = openBracket(projects, ['main.kcl', 'insert.step'])
  const select = vi.fn()
  render(
    <PartPicker binding={{ opening, activePath: 'main.kcl' }} select={select} />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Use this model' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    /export the finished part as STEP.*Upload it to the Zoo Manufacturing web portal/i
  )
  expect(
    screen.getByRole('link', { name: 'Zoo Manufacturing web portal' })
  ).toBeVisible()
  expect(readFile.mock.calls).toEqual([['/Bracket/main.kcl']])
  expect(select).not.toHaveBeenCalled()
})

const options = { materials: ['6061 Aluminum'], finishes: ['As machined'] }

async function makeFromDesign(
  activePath = 'flange.kcl',
  cloudProjectId?: string
) {
  registry = new Registry()
  const account = createFactoryAccount('test', false, 'Personal')
  vi.spyOn(account, 'options').mockResolvedValue(options)
  const submit = vi.spyOn(account, 'submit')
  const factoryState = signal({ account, generation: 1 })
  const projects = createProjectSessionService({
    readFile: vi.fn(async (path: string) =>
      new TextEncoder().encode(
        path.endsWith('/insert.kcl') ? 'insert' : 'model'
      )
    ),
    writeFile: vi.fn(),
  })
  await registry.configure([
    provide(projectSessionService, projects),
    editors,
    workspaces,
    contribute(factoryJobsFacet, () => [
      { id: 'previous', title: 'Bracket', status: 'In production' },
    ]),
    provide(factoryService, factoryState),
  ])
  const opening = openBracket(
    projects,
    ['main.kcl', 'flange.kcl', 'insert.kcl', 'insert.stp'],
    cloudProjectId
  )
  const root = opening.project.peek().contents.path
  const tabs = registry.required(workspaceTabsService)
  const project = cloudProjectId
    ? { kind: 'cloud' as const, id: cloudProjectId }
    : { kind: 'local' as const, path: root }
  function visit(path?: string) {
    tabs.visitProject(
      path
        ? { scope: 'file', file: { project, path } }
        : { scope: 'project', project },
      opening,
      projects.retain,
      'modeling',
      tabs.activeId.peek()
    )
  }
  visit(activePath)
  const select = vi
    .fn<(id: string) => Promise<void>>()
    .mockResolvedValue(undefined)
  tabs.library.management.value = {
    options: ['manufacture-kcl', 'manufacture-file', 'manufacture'].map(
      (id) => ({
        id,
        label: 'Manufacture',
        defaultVersion: 4,
        defaultScope: 'file',
        layout: area('job', 'project', 'factory.part'),
      })
    ),
    select,
  }
  const editor = requireSuccess(
    registry
      .required(editorsService)
      .openEditor(root + '/flange.kcl', 'unsaved flange')
  )
  const show = () => render(<MakePart binding={{ opening, activePath }} />)
  return {
    account,
    submit,
    visit,
    select,
    editor,
    show,
    opening,
    factoryState,
    projects,
  }
}

async function enterSpecs() {
  await screen.findByRole('option', { name: '6061 Aluminum' })
  for (const [label, value] of Object.entries({
    Material: '6061 Aluminum',
    Finish: 'As machined',
    Quantity: '7',
  }))
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

it('prefills the exact saved active model for Add part without adding a row', async () => {
  const { account, submit, select, editor, show } = await makeFromDesign()
  show()
  expect(
    screen.getByRole('button', { name: /Bracket.*In production/ })
  ).toHaveAttribute('type', 'button')
  expect(screen.getByRole('button', { name: 'Recent Jobs' })).toHaveAttribute(
    'type',
    'button'
  )
  await enterSpecs()
  expect(account.draft.peek()).toEqual({})
  fireEvent.click(
    screen.getByRole('button', { name: 'Manufacture your design' })
  )
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: 'later edit' },
  })
  await vi.waitFor(() => expect(select).toHaveBeenCalledWith('manufacture-kcl'))
  const { candidate: part, parts, projectRoot } = account.draft.peek()
  expect(parts).toBeUndefined()
  expect(projectRoot).toBe('/Bracket')
  expect(account.draft.peek().fields).toEqual({
    'flange.kcl:material': '6061 Aluminum',
    'flange.kcl:finish': 'As machined',
    'flange.kcl:quantity': '7',
  })
  expect(part?.entry).toBe('flange.kcl')
  expect(part?.files.map((file) => file.path)).toEqual([
    'flange.kcl',
    'insert.kcl',
  ])
  expect(await part?.files[0].data.text()).toBe('model')
  expect(submit).not.toHaveBeenCalled()
  account.dispose()
})

it('points a Design workspace STEP selection to the portal without preparing a draft', async () => {
  const { account, select, submit, show } = await makeFromDesign('insert.stp')
  show()
  expect(
    screen.getByRole('link', { name: 'Zoo Manufacturing web portal' })
  ).toHaveAttribute(
    'href',
    'https://manufacturing.example/manufacturing/portal'
  )
  expect(
    screen.queryByRole('button', { name: 'Manufacture your design' })
  ).toBeNull()
  expect(select).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
  expect(account.draft.peek()).toEqual({})
  account.dispose()
})

const discardQuestion = 'Discard your unfinished manufacturing submission?'

it.each([
  { root: '/Designs/Other', entry: 'flange.kcl' },
  { root: '/Bracket', entry: 'main.kcl' },
])(
  'requires confirmation to change from $root/$entry and restores the work if navigation fails',
  async ({ root, entry }) => {
    const { account, select, show } = await makeFromDesign()
    const saved: FactoryDraft = {
      projectRoot: root,
      parts: [
        {
          source: 'Bracket',
          entry,
          files: [{ path: entry, data: new Blob(['saved model']) }],
          project: { root, pdfs: [] },
        },
      ],
      fields: { [entry + ':quantity']: '4' },
    }
    account.draft.value = saved
    show()
    const start = () =>
      fireEvent.click(
        screen.getByRole('button', { name: 'Manufacture your design' })
      )
    start()
    expect(screen.getByText(discardQuestion)).toBeVisible()
    expect(select).not.toHaveBeenCalled()
    expect(account.draft.peek()).toBe(saved)

    expect(screen.getByRole('button', { name: 'Go back' })).toHaveFocus()
    const discard = screen.getByRole('button', { name: 'Discard and continue' })
    expect(discard).toHaveAttribute('type', 'button')
    const form = discard.closest('form')
    if (!form) throw new Error('Expected the Manufacture form')
    fireEvent.submit(form)
    fireEvent.click(discard, { detail: 2 })
    expect(imports).not.toHaveBeenCalled()
    expect(account.draft.peek()).toBe(saved)
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }))
    expect(screen.queryByText(discardQuestion)).toBeNull()
    expect(account.draft.peek()).toBe(saved)
    expect(select).not.toHaveBeenCalled()

    start()
    select.mockRejectedValueOnce(new Error('Navigation failed'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Discard and continue' })
    )
    await screen.findByText(/Could not open Manufacture/)
    expect(select).toHaveBeenCalledWith('manufacture-kcl')
    expect(account.draft.peek()).toBe(saved)
    account.dispose()
  }
)

it('does not replace the draft or navigate if the active file changes during capture', async () => {
  const { account, select, visit, show } = await makeFromDesign()
  show()
  fireEvent.click(
    screen.getByRole('button', { name: 'Manufacture your design' })
  )
  visit('main.kcl')
  await screen.findByText('The model or quote changed. Try again.')
  expect(select).not.toHaveBeenCalled()
  expect(account.draft.peek()).toEqual({})
  account.dispose()
})

it('opens global Manufacture without accepting dropped STEP or standalone KCL from Design', async () => {
  const { account, select, submit } = await makeFromDesign()
  registry
    .required(workspaceTabsService)
    .visitHome('/home', 'home', 'home', 'Design')
  const { container } = render(<MakePart />)
  const help = screen.getByRole('link', {
    name: 'Zoo Manufacturing web portal',
  })
  expect(container.querySelector('input[type="file"]')).toBeNull()
  expect(screen.queryByLabelText('Material')).toBeNull()
  fireEvent.drop(help, {
    dataTransfer: {
      files: [
        new File(['geometry'], 'insert.stp'),
        new File(['model'], 'standalone.kcl'),
      ],
    },
  })
  fireEvent.click(
    screen.getByRole('button', { name: 'Manufacture your design' })
  )
  expect(select).toHaveBeenCalledWith('manufacture')
  expect(account.draft.peek()).toEqual({})
  expect(submit).not.toHaveBeenCalled()
  account.dispose()
})

it('can retry options for the selected project KCL model', async () => {
  const { account, show } = await makeFromDesign()
  vi.mocked(account.options).mockRejectedValueOnce(new Error('Offline'))
  show()
  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(screen.getByText('flange.kcl')).toBeVisible()
  fireEvent.click(retry)
  await screen.findByLabelText('Finish')
  expect(screen.getByText('flange.kcl')).toBeVisible()
  expect(account.draft.peek()).toEqual({})
  account.dispose()
})

it('updates prefilled specs without adding a row or recapturing the pending model', async () => {
  const { account, select, show } = await makeFromDesign()
  const draft: FactoryDraft = {
    projectRoot: '/Bracket',
    candidate: {
      source: 'Bracket',
      entry: 'flange.kcl',
      files: [{ path: 'flange.kcl', data: new Blob(['captured model']) }],
      project: { root: '/Bracket', pdfs: ['drawing.pdf'] },
      drawings: [{ path: 'drawing.pdf' }],
    },
    fields: {
      'flange.kcl:quantity': '3',
      'flange.kcl:notes': 'Keep the drawing',
    },
  }
  account.draft.value = draft
  show()
  expect(await screen.findByLabelText('Quantity')).toHaveValue(3)
  fireEvent.change(screen.getByLabelText('Quantity'), {
    target: { value: '5' },
  })
  expect(account.draft.peek().fields?.['flange.kcl:quantity']).toBe('5')
  act(() => {
    account.draft.value = {
      ...account.draft.peek(),
      fields: { ...account.draft.peek().fields, 'flange.kcl:quantity': '6' },
    }
  })
  expect(screen.getByLabelText('Quantity')).toHaveValue(6)
  fireEvent.click(
    screen.getByRole('button', { name: 'Manufacture your design' })
  )
  expect(select).toHaveBeenCalledWith('manufacture-kcl')
  expect(account.draft.peek().candidate).toBe(draft.candidate)
  expect(account.draft.peek().parts).toBeUndefined()
  expect(account.draft.peek().fields).toEqual({
    'flange.kcl:quantity': '6',
    'flange.kcl:notes': 'Keep the drawing',
  })
  expect(imports).not.toHaveBeenCalled()
  account.dispose()
})

it.each(['multipart', 'revision'])(
  'opens the matching unfinished %s submission with its parts, specs and review unchanged',
  async (kind) => {
    const projectId = 'e41c9404-275d-4736-b6bf-6631eefad37c'
    const previousVersion = 'ba39f87a-3e6e-4acf-93b4-0d9b93d87808'
    const submittedVersion = 'fde3a073-cffb-4dfc-80f1-2d844babdb08'
    const jobId =
      kind === 'revision' ? 'e6ed05b9-38ed-4be0-a683-2ce169600f66' : undefined
    const root = jobId ? '' : '/cloud/' + projectId
    const { account, select, show, submit } = await makeFromDesign(
      'flange.kcl',
      projectId
    )
    const clientFor = vi.spyOn(account, 'clientFor')
    const parts: Part[] = ['main.kcl', 'flange.kcl'].map((entry, index) => {
      const version = jobId && index === 0 ? previousVersion : submittedVersion
      return {
        source: 'Bracket',
        entry,
        files: [],
        project: { root, id: projectId, version, pdfs: ['drawing.pdf'] },
        drawings: [{ path: 'drawing.pdf', version }],
      }
    })
    const submission: FactoryDraft = {
      projectRoot: root || undefined,
      jobId,
      parts,
      fields: {
        'main.kcl:material': '6061 Aluminum',
        'flange.kcl:quantity': '7',
      },
      order: {
        jobId,
        lines: parts.map((part, index) => ({
          part,
          material: '6061 Aluminum',
          finish: 'As machined',
          quantity: index === 0 ? 1 : 7,
          notes: 'Keep the drawing',
        })),
        expedited: false,
      },
    }
    account.draft.value = submission
    show()
    expect(screen.queryByLabelText('Material')).toBeNull()
    expect(account.options).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole('button', { name: 'Manufacture your design' })
    )
    expect(screen.queryByText(discardQuestion)).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Discard and continue' })
    ).toBeNull()
    expect(select).toHaveBeenCalledWith('manufacture-kcl')
    expect(account.draft.peek()).toBe(submission)
    expect(imports).not.toHaveBeenCalled()
    expect(clientFor).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
    account.dispose()
  }
)

it.each(['pending', 'uncertain', 'copy'])(
  'opens Manufacture to check a %s operation without editing the submission',
  async (status) => {
    const { account, select, submit, show } = await makeFromDesign()
    if (status === 'copy') account.draft.value = { copyUncertain: true }
    else if (status === 'pending') account.pending.value = true
    else account.uncertain.value = true
    const submission = account.draft.peek()
    show()
    expect(screen.queryByLabelText('Material')).toBeNull()
    fireEvent.click(
      screen.getByRole('button', {
        name: status === 'copy' ? 'Check copy' : 'Check job',
      })
    )
    expect(select).toHaveBeenCalledWith('manufacture-kcl')
    expect(account.draft.peek()).toBe(submission)
    expect(imports).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
    account.dispose()
  }
)

it('lists only saved project KCL and can choose a model other than the active editor', async () => {
  const { account, opening } = await makeFromDesign('flange.kcl')
  const select = vi.fn<(part: Part, root: string) => void>()
  const { result } = renderHook(() =>
    usePartPicker({ binding: { opening, activePath: 'flange.kcl' }, select })
  )
  expect(result.current.entries).toEqual([
    'main.kcl',
    'flange.kcl',
    'insert.kcl',
  ])
  expect(result.current.selected).toBe('flange.kcl')
  await act(() => result.current.chooseProjectPart('insert.stp'))
  expect(select).not.toHaveBeenCalled()
  expect(result.current.error).toMatch(/Choose a saved KCL/)
  await act(() => result.current.chooseProjectPart('main.kcl'))
  expect(select).toHaveBeenCalledOnce()
  expect(select.mock.calls[0][0].entry).toBe('main.kcl')
  expect(await select.mock.calls[0][0].files[0].data.text()).toBe('model')
  account.dispose()
})

it('requires an explicit model choice in a project tab with no active editor', async () => {
  const { account, opening, visit } = await makeFromDesign()
  visit()
  const select = vi.fn()
  const { result } = renderHook(() =>
    usePartPicker({ binding: { opening }, select })
  )
  expect(result.current.selected).toBeUndefined()
  expect(result.current.entries).toContain('main.kcl')
  await act(() => result.current.chooseProjectPart())
  expect(select).not.toHaveBeenCalled()
  await act(() => result.current.chooseProjectPart('main.kcl'))
  expect(select).toHaveBeenCalledWith(
    expect.objectContaining({ entry: 'main.kcl' }),
    '/Bracket'
  )
  account.dispose()
})

it.each(['tab file', 'project listing', 'account'])(
  'rejects an explicit choice if its %s changes during capture',
  async (change) => {
    const { account, opening, visit, projects, factoryState } =
      await makeFromDesign()
    const another = createFactoryAccount(
      'another-test',
      false,
      'Another account'
    )
    const select = vi.fn()
    const { result } = renderHook(() =>
      usePartPicker({ binding: { opening, activePath: 'flange.kcl' }, select })
    )
    await act(async () => {
      const reading = result.current.chooseProjectPart('main.kcl')
      if (change === 'tab file') visit('insert.kcl')
      else if (change === 'project listing')
        projects.applyFileMutation(opening, {
          type: 'renamed',
          source: '/Bracket/main.kcl',
          destination: '/Bracket/renamed.kcl',
        })
      else factoryState.value = { account: another, generation: 2 }
      await reading
    })
    expect(select).not.toHaveBeenCalled()
    account.dispose()
    another.dispose()
  }
)

it('opens an already-added single part without restarting Shipping', async () => {
  const { account, select, show } = await makeFromDesign()
  const submission: FactoryDraft = {
    parts: [
      {
        source: 'Bracket',
        entry: 'flange.kcl',
        files: [{ path: 'flange.kcl', data: new Blob(['saved']) }],
        project: { root: '/Bracket', pdfs: [] },
      },
    ],
    shipping: true,
    fields: { 'flange.kcl:quantity': '7' },
  }
  account.draft.value = submission
  show()
  expect(account.options).not.toHaveBeenCalled()
  fireEvent.click(
    screen.getByRole('button', { name: 'Manufacture your design' })
  )
  expect(select).toHaveBeenCalledWith('manufacture-kcl')
  expect(account.draft.peek()).toBe(submission)
  account.dispose()
})
