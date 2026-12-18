import type * as CloudApi from '@src/lib/cloudProjects/runtime/api'
import { Client } from '@kittycad/lib'
import { expect, it, vi } from 'vitest'
import type { App } from '@src/lib/app'
import type { Order } from '@src/lib/manufacturing/api'
import { reviewCopy, saveCopy, savedPart } from '@src/lib/manufacturing/project'

const { collect, create } = vi.hoisted(() => ({
  collect: vi.fn(),
  create: vi.fn(),
}))
vi.mock('@src/lib/projectSession/projectFiles', () => ({
  collectProjectFilesForUpload: collect,
}))
vi.mock('@src/lib/cloudProjects/runtime/api', async (importOriginal) => ({
  ...(await importOriginal<typeof CloudApi>()),
  createRemoteProject: create,
  listRemoteProjectLibraries: async () => [
    { id: 'library', name: 'Workshop', org_id: 'company' },
  ],
}))

it('compares all saved files before a single organization copy and uses its acknowledged revision for the models and drawing', async () => {
  const root = '/Assembly'
  const app = {
    fileOperations: {},
    registry: {
      required: () => ({
        pathFor: (id: string) => '/cloud/' + id,
        currentSession: {
          peek: () => ({
            signal: new AbortController().signal,
            project: { peek: () => ({ contents: { path: root } }) },
          }),
        },
      }),
    },
  } as unknown as App
  const client = new Client({ baseUrl: 'https://test.invalid' })
  const lines = ['plate.kcl', 'pin.kcl'].map((entry) => ({
    material: 'Steel',
    finish: 'Plain',
    quantity: 1,
    notes: '',
    part: {
      entry,
      source: 'Assembly',
      project: { root, pdfs: ['drawing.pdf'] },
      files: [{ path: entry, data: new Blob([entry]) }],
      drawings: entry === 'plate.kcl' ? [{ path: 'drawing.pdf' }] : [],
    },
  }))
  const files = ['plate.kcl', 'pin.kcl', 'drawing.pdf', 'other.txt'].map(
    (relativePath) => ({
      relativePath,
      data: new TextEncoder().encode(relativePath),
    })
  )
  collect.mockResolvedValue(files)
  const copy = await reviewCopy(
    app,
    client,
    'company',
    lines.map((l) => l.part),
    root
  )
  if (copy instanceof Error) throw copy
  expect(copy.libraryId).toBeUndefined()
  copy.libraryId = 'library'
  expect(create).not.toHaveBeenCalled()
  const order: Order = { lines, expedited: false }
  collect.mockResolvedValueOnce(files.slice(0, 3))
  await expect(
    saveCopy(app, client, 'company', order, copy, () => true)
  ).resolves.toBeInstanceOf(Error)
  expect(create).not.toHaveBeenCalled()
  create.mockResolvedValue({
    id: 'copy',
    revision: 'confirmed',
    access: {
      scope: 'organization',
      organization_id: 'company',
      can_edit: true,
    },
    library_id: 'library',
  })
  const saved = await saveCopy(app, client, 'company', order, copy, () => true)
  expect(create).toHaveBeenCalledTimes(1)
  expect(create.mock.calls[0][2]).toContainEqual(
    expect.objectContaining({ relativePath: 'project.toml' })
  )
  expect(saved).toMatchObject({
    lines: [
      {
        part: {
          project: {
            id: 'copy',
            version: 'confirmed',
            destinationLibrary: 'Workshop',
          },
          drawings: [{ path: 'drawing.pdf', version: 'confirmed' }],
        },
      },
      {
        part: {
          project: {
            id: 'copy',
            version: 'confirmed',
            destinationLibrary: 'Workshop',
          },
        },
      },
    ],
  })
})

it('does not fetch a STEP model from a cloud project or prepare it for transfer', async () => {
  const request = vi.fn<typeof fetch>()
  const client = new Client({ baseUrl: 'https://test.invalid', fetch: request })
  await expect(
    savedPart(client, 'org', 'project', '/root', 'arm.STP', false)
  ).resolves.toBeInstanceOf(Error)
  expect(request).not.toHaveBeenCalled()
})

it('reads the exact saved model from the active organization and never uses a foreign project', async () => {
  const client = new Client({
    baseUrl: 'https://test.invalid',
    fetch: async () =>
      Response.json({
        id: 'project',
        title: 'Design',
        revision: 'save',
        access: {
          scope: 'organization',
          organization_id: 'org',
          can_edit: true,
        },
        files: [
          {
            relative_path: 'main.kcl',
            byte_size: 24,
            file_role: 'project_file',
          },
        ],
      }),
  })
  await expect(
    savedPart(client, 'other', 'project', '/root', 'main.kcl', false)
  ).resolves.toBeInstanceOf(Error)
  await expect(
    savedPart(client, 'org', 'project', '/root', 'main.kcl', false)
  ).resolves.toMatchObject({
    files: [],
    project: { id: 'project', version: 'save', size: 24 },
  })
})

it('offers a move only for new submissions from transferable personal projects', async () => {
  const access = {
    scope: 'personal',
    can_edit: true,
    can_manage_organization: true,
  }
  const client = new Client({
    baseUrl: 'https://test.invalid',
    fetch: async () =>
      Response.json({
        id: 'project',
        title: 'Design',
        revision: 'save',
        access,
        files: [
          {
            relative_path: 'main.kcl',
            byte_size: 24,
            file_role: 'project_file',
          },
        ],
      }),
  })
  const choose = (orgId?: string, revising = false) =>
    savedPart(client, orgId, 'project', '/root', 'main.kcl', revising)
  await expect(choose()).resolves.toMatchObject({
    project: { id: 'project', transferToOrgId: undefined },
  })
  await expect(choose('org')).resolves.toMatchObject({
    project: { transferToOrgId: 'org' },
  })
  await expect(choose('org', true)).resolves.toBeInstanceOf(Error)
  access.can_manage_organization = false
  await expect(choose('org')).resolves.toBeInstanceOf(Error)
})
