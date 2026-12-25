import { parse, type Node } from 'acorn'
import { LOOP_GUARD } from './preview'

const LOOPS = new Set(['WhileStatement', 'DoWhileStatement', 'ForStatement', 'ForInStatement', 'ForOfStatement'])

/** Lets every loop report each round, so that the preview can stop one that never ends. */
export function guardLoops(js: string): string {
  const inserts: [number, string][] = []
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!value || typeof (value as Node).type !== 'string') return
    const node = value as Node & { body?: Node }
    if (LOOPS.has(node.type) && node.body) {
      const { body } = node
      if (body.type === 'BlockStatement') inserts.push([body.start + 1, ` ${LOOP_GUARD}();`])
      else inserts.push([body.start, `{ ${LOOP_GUARD}(); `], [body.end, ' }'])
    }
    Object.values(node).forEach(visit)
  }
  visit(parse(js, { ecmaVersion: 'latest', sourceType: 'module' }))
  return inserts
    .sort(([a], [b]) => b - a)
    .reduce((code, [at, text]) => code.slice(0, at) + text + code.slice(at), js)
}
