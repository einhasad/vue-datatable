import type { ElasticResponse } from '@einhasad-vue/datatable-vue'

export interface OrderLine {
  id: number
  part: string
  status: string
  quantity: number
  cancelled: boolean
}

type Clause = Record<string, Record<string, unknown>>

interface Aggregation {
  sum?: { field: keyof OrderLine }
  composite?: {
    size: number
    sources: Record<string, { terms: { field: keyof OrderLine } }>[]
    after?: Record<string, unknown>
  }
  aggs?: Record<string, Aggregation>
}

interface SearchBody {
  query?: { bool?: { filter?: Clause[] } }
  aggs?: Record<string, Aggregation>
}

const PARTS = [
  'Air filter', 'Alternator', 'Battery', 'Brake pad', 'Clutch kit', 'Door seal', 'Fuel pump',
  'Headlight', 'Oil filter', 'Radiator', 'Spark plug', 'Timing belt', 'Wiper blade'
]

export const ORDER_STATUSES = ['open', 'shipped', 'returned']

function statusOf(index: number): string {
  if (index % PARTS.length < 4 && index % 5 === 0) return 'returned'
  return index % 2 === 0 ? 'open' : 'shipped'
}

export const orderLines: OrderLine[] = Array.from({ length: 156 }, (_, index) => ({
  id: index + 1,
  part: PARTS[index % PARTS.length],
  status: statusOf(index),
  quantity: 1 + ((index * 7) % 9),
  cancelled: index % 11 === 0
}))

function matches(line: OrderLine, clause: Clause): boolean {
  const [kind, condition] = Object.entries(clause)[0]
  const [field, expected] = Object.entries(condition)[0]
  const actual = line[field as keyof OrderLine]
  if (kind === 'terms') return (expected as unknown[]).includes(actual)
  if (kind === 'match') return String(actual).toLowerCase().includes(String(expected).toLowerCase())
  return actual === expected
}

function compositePage(lines: OrderLine[], aggregation: Aggregation): unknown {
  const { size, sources, after } = aggregation.composite!
  const [name, source] = Object.entries(sources[0])[0]
  const keyOf = (line: OrderLine): string => String(line[source.terms.field])
  const keys = [...new Set(lines.map(keyOf))].sort()
  const page = keys.filter(key => after === undefined || key > String(after[name])).slice(0, size)
  const buckets = page.map((key) => {
    const bucketLines = lines.filter(line => keyOf(line) === key)
    return { key: { [name]: key }, doc_count: bucketLines.length, ...aggregate(bucketLines, aggregation.aggs) }
  })
  return page.length > 0 ? { buckets, after_key: { [name]: page[page.length - 1] } } : { buckets }
}

function aggregate(lines: OrderLine[], aggregations: Record<string, Aggregation> = {}): Record<string, unknown> {
  return Object.fromEntries(Object.entries(aggregations).map(([name, aggregation]) => {
    if (aggregation.composite) return [name, compositePage(lines, aggregation)]
    const field = aggregation.sum?.field
    return [name, { value: field ? lines.reduce((total, line) => total + Number(line[field]), 0) : 0 }]
  }))
}

/**
 * Stands in for an Elasticsearch `_search` endpoint in the demo: it understands the `term`, `terms` and
 * `match` clauses of `query.bool.filter`, `sum` aggregations and a `composite` aggregation with one
 * `terms` source.
 */
export function searchOrderLines(body: unknown): Promise<ElasticResponse<never>> {
  const request = body as SearchBody
  const clauses = request.query?.bool?.filter ?? []
  const found = orderLines.filter(line => clauses.every(clause => matches(line, clause)))
  return Promise.resolve({
    hits: { total: { value: found.length, relation: 'eq' }, hits: [] },
    aggregations: aggregate(found, request.aggs)
  })
}
