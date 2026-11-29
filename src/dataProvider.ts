import { inject, provide, type InjectionKey } from 'vue'
import type { DataProvider } from './types'

const GRID_DATA_PROVIDER_KEY: InjectionKey<DataProvider> = Symbol('gridDataProvider')

export function provideGridDataProvider<T>(provider: DataProvider<T>): void {
  provide(GRID_DATA_PROVIDER_KEY, provider)
}

export function useGridDataProvider<T>(options: { required: true }): DataProvider<T>
export function useGridDataProvider<T>(options?: { required?: false }): DataProvider<T> | undefined
export function useGridDataProvider<T>(options?: { required?: boolean }): DataProvider<T> | undefined {
  const dataProvider = inject(GRID_DATA_PROVIDER_KEY, undefined) as DataProvider<T> | undefined
  if (!dataProvider && options?.required) {
    throw new Error('useGridDataProvider({ required: true }) found no data provider: call it inside a <Grid> or below provideGridDataProvider()')
  }
  return dataProvider
}
