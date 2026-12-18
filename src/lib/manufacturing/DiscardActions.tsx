import { ActionButton } from '@src/components/ActionButton'

export const discardQuestion =
  'Discard your unfinished manufacturing submission?'

export function DiscardActions({
  disabled,
  keep,
  discard,
}: {
  disabled?: boolean
  keep: () => void
  discard: () => void
}) {
  // Keep the destructive action out of the form's implicit Enter submission.
  return (
    <>
      <ActionButton
        Element="button"
        type="button"
        variant="secondary"
        autoFocus
        disabled={disabled}
        onClick={keep}
      >
        Go back
      </ActionButton>
      <ActionButton
        Element="button"
        type="button"
        variant="destructive"
        disabled={disabled}
        onClick={(event) => {
          if (event.detail < 2) discard()
        }}
      >
        Discard and continue
      </ActionButton>
    </>
  )
}
