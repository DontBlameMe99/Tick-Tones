export function handleCheckboxMutation(
  mutations: MutationRecord[],
  onCheck: () => void,
  onUncheck: () => void
): void {
  // One callback per checkbox per observer delivery. A record that carries no
  // transition does not consume the slot: Obsidian can emit several data-task
  // records for one checkbox (on the item and on the input), and only the
  // record whose oldValue straddles the checked state is a transition.
  const signalled = new Set<Element>()
  for (const mutation of mutations) {
    if (mutation.type !== 'attributes' || mutation.attributeName !== 'data-task') continue
    const el = mutation.target as HTMLElement
    const checkbox: HTMLInputElement | null = el.classList.contains('task-list-item-checkbox')
      ? (el as HTMLInputElement)
      : el.querySelector<HTMLInputElement>('.task-list-item-checkbox')

    if (!checkbox || signalled.has(checkbox)) continue

    // Obsidian treats a task as checked for every status except space: the
    // rendered data-task is the trimmed status character ('' for space, 'x',
    // 'X', '/' and so on), and the checkbox is checked iff it is non-empty.
    const wasChecked = typeof mutation.oldValue === 'string' && mutation.oldValue.trim().length > 0
    if (checkbox.checked && !wasChecked) {
      signalled.add(checkbox)
      onCheck()
    } else if (!checkbox.checked && wasChecked) {
      signalled.add(checkbox)
      onUncheck()
    }
  }
}
