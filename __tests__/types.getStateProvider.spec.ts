import { describe, it, expect, expectTypeOf } from 'vitest'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import type { DataProvider } from '../src/types'
import { ArrayDataProvider } from '../src/providers/ArrayDataProvider'
import { CallbackDataProvider } from '../src/providers/CallbackDataProvider'
import { ElasticSearchDataProvider } from '../src/providers/ElasticSearchDataProvider'
import { InMemoryStateProvider } from '../src/state/InMemoryStateProvider'

interface Row {
  id: number
}

type InterfaceMethod = DataProvider<Row>['getStateProvider']

describe('getStateProvider(key?) of the built-in providers', () => {
  it('has the signature of the DataProvider interface in every provider', () => {
    expectTypeOf<ElasticSearchDataProvider<Row>['getStateProvider']>().toEqualTypeOf<InterfaceMethod>()
    expectTypeOf<ArrayDataProvider<Row>['getStateProvider']>().toEqualTypeOf<InterfaceMethod>()
    expectTypeOf<CallbackDataProvider<Row>['getStateProvider']>().toEqualTypeOf<InterfaceMethod>()
  })

  it('returns the one state provider of the Elasticsearch provider with and without a key', () => {
    const stateProvider = new InMemoryStateProvider()
    const elastic = new ElasticSearchDataProvider<Row>({ url: '/search', stateProvider })

    expect(elastic.getStateProvider('default')).toBe(stateProvider)
    expect(elastic.getStateProvider()).toBe(stateProvider)
  })

  it('passes the TypeScript compiler in strict mode', () => {
    const file = fileURLToPath(import.meta.url)
    const program = ts.createProgram([file], {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      allowImportingTsExtensions: true,
      esModuleInterop: true,
      types: ['node'],
    })
    const diagnostics = ts.getPreEmitDiagnostics(program, program.getSourceFile(file))
      .map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))

    expect(diagnostics).toEqual([])
  }, 30000)
})
