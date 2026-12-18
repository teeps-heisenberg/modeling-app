import { computed, effect } from '@preact/signals-core'
import { observations as authObservations } from '@src/lib/auth/registry/contract'
import { cloudStorageService } from '@src/lib/cloudProjects/registry/contract'
import { createCloudProjectsServices } from '@src/lib/cloudProjects/service'
import { connectProjectEvents } from '@src/lib/cloudProjects/userEvents'
import fsZds from '@src/lib/fs-zds'
import { fileOperationsMountsFacet } from '@src/registry/contracts/fileOperations'
import { runtimeService } from '@src/registry/contracts/runtime'
import { observeService } from '@src/registry/inputs'
import {
  factory as defineFactory,
  contribute,
  provide,
  type Factory,
} from 'plankton'
export const cloudProjectsExtension: Factory = defineFactory({
  dependencies: {
    auth: authObservations,
    runtime: observeService(runtimeService),
  },
  key: 'cloud-projects-storage',
  create: ({ auth: authInputs, runtime }) => {
    const auth = authInputs.authService.current
    const apiBaseUrl = computed(
      () => runtime.current.value?.current.value.apiBaseUrl
    )
    const services = createCloudProjectsServices(fsZds, () => ({
      enabled: true,
      token: auth.value?.token.value,
      accountId: auth.value?.user.value?.id || auth.value?.token.value,
    }))
    return {
      start: () =>
        effect(() => {
          const session = auth.value
          const baseUrl = apiBaseUrl.value
          if (!session?.isLoggedIn.value || !baseUrl) return
          return connectProjectEvents({
            baseUrl,
            token: session.token.value,
            onInvalidate: services.notifyRemoteChange,
          })
        }),
      items: [
        contribute(fileOperationsMountsFacet, () => services.mount),
        provide(cloudStorageService, services.cloud),
      ],
      dispose: services.dispose,
    }
  },
})
