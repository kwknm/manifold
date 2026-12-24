export function isEditableTarget(target: EventTarget | null) {
  if (
    target === null ||
    typeof target !== "object" ||
    !("nodeType" in target) ||
    target.nodeType !== 1
  ) {
    return false
  }

  const element = target as Element

  if ("isContentEditable" in element && element.isContentEditable) {
    return true
  }

  return (
    element.closest("input, textarea, select, [contenteditable='true']") !==
    null
  )
}
