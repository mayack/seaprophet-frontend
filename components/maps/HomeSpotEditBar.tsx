import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { Move } from './icons'

/** Set-home mode's instruction and its Cancel / Save buttons. */
export function HomeSpotEditBar({
  isSaving,
  onCancel,
  onSave,
}: {
  isSaving: boolean
  onCancel: () => void
  onSave: () => void
}): React.JSX.Element {
  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top,0px)+1.5rem)] flex justify-center px-4">
        <div className="pointer-events-auto flex max-w-[min(28rem,calc(100%-2rem))] items-center justify-center gap-2 rounded-full bg-popover px-4 py-2 text-center text-sm font-medium text-popover-foreground shadow-md ring-1 ring-foreground/10">
          <Move className="size-4 shrink-0 text-muted-foreground" />
          Drag the marker to your home spot
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+1.5rem)] flex justify-center gap-3 px-4">
        <Button
          variant="elevated"
          size="lg"
          onClick={onCancel}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button size="lg" onClick={onSave} disabled={isSaving}>
          {isSaving ? (
            <>
              <Spinner />
              Saving…
            </>
          ) : (
            'Save home spot'
          )}
        </Button>
      </div>
    </>
  )
}
