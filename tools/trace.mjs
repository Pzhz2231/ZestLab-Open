// Read one checked rehearsal document and the public result of a single ballot.
import { readFileSync } from 'node:fs'
import { prepare } from '../web/run/graph.js'
import { traceRoute } from '../web/run/draft-route.js'

const { document, result } = JSON.parse(readFileSync(0, 'utf8'))
const graph = prepare(document)
const { pending } = await traceRoute(graph)
if (!pending || pending.kind !== '投票' || !pending.options.some(o => o.value === result)) {
  throw Error('没有与结果匹配的投票选项')
}
const picks = [{ id: pending.id, visit: pending.visit, value: result }]
const events = []
const route = await traceRoute(graph, picks, { record: event => events.push(event.kind) })
if (route.phase !== 'finished' || route.reason || route.pending) {
  throw Error(route.reason || '示例需要额外输入')
}
const scenes = route.steps.map(({ id }) => graph.find(id).name)
console.log(JSON.stringify({ scenes, events, phase: route.phase, durationMs: route.show }))
