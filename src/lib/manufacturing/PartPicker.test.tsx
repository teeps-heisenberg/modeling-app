import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
import { PartPicker } from '@src/lib/manufacturing/PartPicker'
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
  names: string[]
) {
  return projects.openProject({
    contents: {
      name: 'Bracket',
      path: '/Bracket',
      children: names.map((name) => ({
        name,
        path: '/Bracket/' + name,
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

async function makeFromDesign(activePath = 'flange.kcl') {
  registry = new Registry()
  const account = createFactoryAccount('test', false, 'Personal')
  vi.spyOn(account, 'options').mockResolvedValue(options)
  const submit = vi.spyOn(account, 'submit')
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
    provide(factoryService, signal({ account, generation: 1 })),
  ])
  const opening = openBracket(projects, [
    'main.kcl',
    'flange.kcl',
    'insert.kcl',
    'insert.stp',
  ])
  const tabs = registry.required(workspaceTabsService)
  function visit(path: string) {
    tabs.visitProject(
      {
        scope: 'file',
        file: { project: { kind: 'local', path: '/Bracket' }, path },
      },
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
      .openEditor('/Bracket/flange.kcl', 'unsaved flange')
  )
  const show = () => render(<MakePart binding={{ opening, activePath }} />)
  return { account, submit, visit, select, editor, show }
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

it('opens the exact active part and its imports for review, without submitting', async () => {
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
  const { parts, projectRoot } = account.draft.peek()
  const part = parts?.[0]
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

it('preserves a different job until replacement is confirmed and restores it if navigation fails', async () => {
  const { account, select, show } = await makeFromDesign()
  const previous: FactoryDraft = {
    projectRoot: '/Other',
    parts: [
      {
        source: 'Other',
        entry: 'insert.kcl',
        files: [],
        project: { root: '/Other', pdfs: [] },
      },
    ],
    fields: { 'insert.kcl:quantity': '4' },
  }
  account.draft.value = previous
  show()
  fireEvent.click(
    screen.getByRole('button', { name: 'Manufacture your design' })
  )
  expect(select).not.toHaveBeenCalled()
  expect(account.draft.peek()).toBe(previous)
  select.mockRejectedValueOnce(new Error('Navigation failed'))
  fireEvent.click(screen.getByRole('button', { name: 'Replace draft' }))
  await screen.findByText(/Could not open Manufacture/)
  expect(select).toHaveBeenCalledWith('manufacture-kcl')
  expect(account.draft.peek()).toBe(previous)
  account.dispose()
})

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

it('continues a draft for the selected model without recapturing it or dropping its drawing', async () => {
  const { account, select, show } = await makeFromDesign()
  const draft: FactoryDraft = {
    projectRoot: '/Bracket',
    parts: [
      {
        source: 'Bracket',
        entry: 'flange.kcl',
        files: [{ path: 'flange.kcl', data: new Blob(['captured model']) }],
        project: { root: '/Bracket', pdfs: ['drawing.pdf'] },
        drawings: [{ path: 'drawing.pdf' }],
      },
    ],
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
  fireEvent.click(screen.getByRole('button', { name: 'Continue draft' }))
  expect(select).toHaveBeenCalledWith('manufacture-kcl')
  expect(account.draft.peek().parts).toBe(draft.parts)
  expect(account.draft.peek().fields).toEqual({
    'flange.kcl:quantity': '5',
    'flange.kcl:notes': 'Keep the drawing',
  })
  expect(imports).not.toHaveBeenCalled()
  account.dispose()
})

it.each(['multipart', 'revision'])(
  'keeps the %s draft intact when the selected KCL is already in it',
  async (kind) => {
    const { account, select, show } = await makeFromDesign()
    const savedPart = (entry: string) => ({
      source: 'Bracket',
      entry,
      files: [],
      project: { root: '/Bracket', pdfs: [] },
    })
    const draft: FactoryDraft = {
      projectRoot: '/Bracket',
      parts:
        kind === 'multipart'
          ? [savedPart('flange.kcl'), savedPart('main.kcl')]
          : [savedPart('flange.kcl')],
      jobId: kind === 'revision' ? 'job' : undefined,
    }
    account.draft.value = draft
    show()
    fireEvent.click(
      screen.getByRole('button', { name: 'Manufacture your design' })
    )
    expect(screen.getByRole('button', { name: 'Replace draft' })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(account.draft.peek()).toBe(draft)
    expect(select).not.toHaveBeenCalled()
    expect(imports).not.toHaveBeenCalled()
    account.dispose()
  }
)

it('opens Manufacture to check a pending job without editing its draft', async () => {
  const { account, select, submit, show } = await makeFromDesign()
  const draft = account.draft.peek()
  account.pending.value = true
  show()
  expect(screen.queryByLabelText('Material')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Check job' }))
  expect(select).toHaveBeenCalledWith('manufacture-kcl')
  expect(account.draft.peek()).toBe(draft)
  expect(imports).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
  account.dispose()
})
