import {
  Grid,
  ArrayDataProvider,
  CallbackDataProvider,
  InMemoryStateProvider,
  PagePagination,
  useFilterField,
  useGridDataProvider,
  useGridState,
  type Column,
  type DataProvider,
  type FilterValue,
  type StateProvider
} from '@einhasad-vue/datatable-vue'

interface Repo {
  id: number
  name: string
}

const provider = new ArrayDataProvider<Repo>({ items: [{ id: 1, name: 'grid' }] })
const columns: Column<Repo>[] = [{ key: 'name', label: 'Name', value: (repo) => repo.name }]

type GridProps = Parameters<typeof Grid<Repo>>[0]

export const validProps: GridProps = { dataProvider: provider, columns, showLoader: true }

// @ts-expect-error wrong prop type must not collapse to any
export const wrongPropType: GridProps = { dataProvider: provider, columns, showLoader: 'yes' }

// @ts-expect-error missing required prop must be reported
export const missingRequiredProp: GridProps = { columns }

export const typedProvider: DataProvider<Repo> = provider

// @ts-expect-error column value receives the item type
export const wrongColumn: Column<Repo> = { key: 'id', value: (repo) => repo.missing }

export { PagePagination }

const state: StateProvider = new InMemoryStateProvider()

export const filterValue: FilterValue | null = state.getFilter('status')

// @ts-expect-error a filter may hold several values
export const stringOnlyFilter: string | null = state.getFilter('status')

export const multipleField: string[] = useFilterField({ stateProvider: state, filterName: 'status', multiple: true }).currentValue.value

export const singleField: string | undefined = useFilterField({ stateProvider: state, filterName: 'name' }).currentValue.value

class StringTypedStateProvider extends InMemoryStateProvider {
  getFilter(key: string): string | null {
    const value = super.getFilter(key)
    return Array.isArray(value) ? value[0] : value
  }
}

export const customStateProvider: StateProvider = new StringTypedStateProvider()

export const stateOfInterface: StateProvider = typedProvider.getStateProvider()

export const stateOfArrayProvider: StateProvider = provider.getStateProvider()

export const stateOfCallbackProvider: StateProvider = new CallbackDataProvider<Repo>({ loadFn: () => Promise.resolve({ items: [] }) }).getStateProvider('default')

class ProviderWithKeyedState extends ArrayDataProvider<Repo> {
  getStateProvider(key: string): StateProvider {
    return key === 'other' ? state : super.getStateProvider()
  }
}

export const keyedProvider: DataProvider<Repo> = new ProviderWithKeyedState({ items: [] })

class ProviderWithoutState extends ArrayDataProvider<Repo> {
  // @ts-expect-error a data provider always has a state provider
  getStateProvider(): StateProvider | null {
    return null
  }
}

export const statelessProvider = new ProviderWithoutState({ items: [] })

export const requiredState: StateProvider = useGridState({ required: true })

export const optionalState: StateProvider | undefined = useGridState()

// @ts-expect-error without required the state provider may be missing
export const unsafeState: StateProvider = useGridState()

export const requiredDataProvider: DataProvider<Repo> = useGridDataProvider<Repo>({ required: true })

// @ts-expect-error without required the data provider may be missing
export const unsafeDataProvider: DataProvider<Repo> = useGridDataProvider<Repo>()
