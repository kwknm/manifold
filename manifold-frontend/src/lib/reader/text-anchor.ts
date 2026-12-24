const SHOW_TEXT = 4

export function computePointCharOffset(
  container: HTMLElement,
  node: Node,
  offset: number,
  doc: Document
): number {
  const pre = doc.createRange()
  pre.selectNodeContents(container)
  pre.setEnd(node, offset)
  return pre.toString().length
}

export function computeRangeCharOffsets(
  container: HTMLElement,
  range: Range,
  doc: Document
): { start: number; end: number } {
  const start = computePointCharOffset(
    container,
    range.startContainer,
    range.startOffset,
    doc
  )
  const end = computePointCharOffset(
    container,
    range.endContainer,
    range.endOffset,
    doc
  )
  return { start, end }
}

export function resolveCharRange(
  container: HTMLElement,
  start: number,
  end: number,
  doc: Document
): Range | null {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start
  ) {
    return null
  }

  const nodes: Array<{ node: Text; length: number }> = []
  const walker = doc.createTreeWalker(container, SHOW_TEXT)
  let current = walker.nextNode()
  while (current) {
    if (current.nodeType === 3) {
      const text = current as Text
      nodes.push({ node: text, length: text.data.length })
    }
    current = walker.nextNode()
  }

  const totalLength = nodes.reduce((sum, entry) => sum + entry.length, 0)
  if (nodes.length === 0 || end > totalLength) {
    return null
  }

  const findPoint = (targetChar: number): { node: Text; offset: number } => {
    if (targetChar === 0) {
      return { node: nodes[0].node, offset: 0 }
    }

    let consumed = 0
    for (let index = 0; index < nodes.length; index += 1) {
      const entry = nodes[index]
      if (targetChar < consumed + entry.length) {
        return { node: entry.node, offset: targetChar - consumed }
      }
      if (index === nodes.length - 1 && targetChar === totalLength) {
        return { node: entry.node, offset: entry.length }
      }
      consumed += entry.length
    }

    const last = nodes[nodes.length - 1]
    return { node: last.node, offset: last.length }
  }

  try {
    const range = doc.createRange()
    const startPoint = findPoint(start)
    const endPoint = findPoint(end)
    range.setStart(startPoint.node, startPoint.offset)
    range.setEnd(endPoint.node, endPoint.offset)
    return range.collapsed ? null : range
  } catch {
    return null
  }
}
