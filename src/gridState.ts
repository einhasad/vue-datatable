import { inject, provide, type InjectionKey } from 'vue'
import type { StateProvider } from './state/StateProvider'

const GRID_STATE_KEY: InjectionKey<StateProvider> = Symbol('gridState')

export function provideGridState(stateProvider: StateProvider | undefined): void {
  provide<StateProvider | undefined>(GRID_STATE_KEY as InjectionKey<StateProvider | undefined>, stateProvider)
}

export function useGridState(options: { required: true }): StateProvider
export function useGridState(options?: { required?: false }): StateProvider | undefined
export function useGridState(options?: { required?: boolean }): StateProvider | undefined {
  const stateProvider = inject(GRID_STATE_KEY, undefined)
  if (!stateProvider && options?.required) {
    throw new Error('useGridState({ required: true }) found no state provider: call it inside a <Grid> or below provideGridState()')
  }
  return stateProvider
}
