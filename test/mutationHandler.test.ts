import { beforeEach, describe, expect, it, jest } from 'bun:test'
import { handleCheckboxMutation } from 'src/mutationHandler'

function checkboxEl(checked: boolean): HTMLElement {
  return {
    checked,
    classList: { contains: jest.fn().mockReturnValue(true) },
  } as unknown as HTMLElement
}

function parentEl(child: HTMLElement | null): HTMLElement {
  return {
    classList: { contains: jest.fn().mockReturnValue(false) },
    querySelector: jest.fn().mockReturnValue(child),
  } as unknown as HTMLElement
}

function mutation(target: HTMLElement, oldValue: string | null): MutationRecord {
  return {
    type: 'attributes',
    attributeName: 'data-task',
    target,
    oldValue,
  } as unknown as MutationRecord
}

describe('handleCheckboxMutation', () => {
  let onCheck: jest.Mock
  let onUncheck: jest.Mock

  beforeEach(() => {
    onCheck = jest.fn()
    onUncheck = jest.fn()
  })

  it('fires only on a checked-state transition for a direct checkbox target', () => {
    const cases: Array<{
      checked: boolean
      oldValue: string | null
      check: number
      uncheck: number
    }> = [
      { checked: true, oldValue: null, check: 1, uncheck: 0 },
      { checked: false, oldValue: 'x', check: 0, uncheck: 1 },
      { checked: true, oldValue: 'x', check: 0, uncheck: 0 },
      { checked: false, oldValue: null, check: 0, uncheck: 0 },
    ]
    for (const c of cases) {
      onCheck.mockClear()
      onUncheck.mockClear()
      handleCheckboxMutation([mutation(checkboxEl(c.checked), c.oldValue)], onCheck, onUncheck)
      expect(onCheck).toHaveBeenCalledTimes(c.check)
      expect(onUncheck).toHaveBeenCalledTimes(c.uncheck)
    }
  })

  it('fires on transitions through a parent element, including empty oldValue', () => {
    const cases: Array<{
      checked: boolean
      oldValue: string | null
      check: number
      uncheck: number
    }> = [
      { checked: true, oldValue: null, check: 1, uncheck: 0 },
      { checked: true, oldValue: '', check: 1, uncheck: 0 },
      { checked: false, oldValue: 'x', check: 0, uncheck: 1 },
      { checked: false, oldValue: '', check: 0, uncheck: 0 },
    ]
    for (const c of cases) {
      onCheck.mockClear()
      onUncheck.mockClear()
      handleCheckboxMutation(
        [mutation(parentEl(checkboxEl(c.checked)), c.oldValue)],
        onCheck,
        onUncheck
      )
      expect(onCheck).toHaveBeenCalledTimes(c.check)
      expect(onUncheck).toHaveBeenCalledTimes(c.uncheck)
    }
  })

  it('ignores elements without the checkbox class and no matching child', () => {
    handleCheckboxMutation([mutation(parentEl(null), null)], onCheck, onUncheck)
    expect(onCheck).not.toHaveBeenCalled()
    expect(onUncheck).not.toHaveBeenCalled()
  })

  it('deduplicates a checkbox that is both a direct target and a querySelector result', () => {
    const shared = checkboxEl(true)
    handleCheckboxMutation(
      [mutation(parentEl(shared), null), mutation(shared, null)],
      onCheck,
      onUncheck
    )
    expect(onCheck).toHaveBeenCalledTimes(1)
  })

  it('a non-transition record does not consume the per-checkbox slot', () => {
    const el = checkboxEl(true)
    handleCheckboxMutation([mutation(el, 'x'), mutation(el, null)], onCheck, onUncheck)
    expect(onCheck).toHaveBeenCalledTimes(1)
    expect(onUncheck).not.toHaveBeenCalled()
  })

  it('handles mixed check/uncheck and non-task elements in one batch', () => {
    handleCheckboxMutation(
      [
        mutation(parentEl(null), null),
        mutation(checkboxEl(true), null),
        mutation(checkboxEl(false), 'x'),
      ],
      onCheck,
      onUncheck
    )
    expect(onCheck).toHaveBeenCalledTimes(1)
    expect(onUncheck).toHaveBeenCalledTimes(1)

    onCheck.mockClear()
    onUncheck.mockClear()
    handleCheckboxMutation(
      [mutation(parentEl(checkboxEl(false)), 'x'), mutation(parentEl(checkboxEl(true)), '')],
      onCheck,
      onUncheck
    )
    expect(onCheck).toHaveBeenCalledTimes(1)
    expect(onUncheck).toHaveBeenCalledTimes(1)
  })
})
