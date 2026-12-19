import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/** A pair of stacked map buttons, sharing one outline. */
export function MapControlGroup({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-col rounded-md shadow-sm ring-1 ring-foreground/10',
        className
      )}
    >
      {children}
    </div>
  )
}

/** One half of a MapControlGroup: an icon button with a tooltip. */
export function MapControlButton({
  position,
  label,
  tooltip = label,
  disabled,
  onClick,
  children,
}: {
  position: 'top' | 'bottom'
  /** Read by screen readers, and the tooltip unless that's given. */
  label: string
  tooltip?: string
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="elevated"
            size="icon-sm"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            className={cn(
              position === 'top'
                ? 'rounded-t-md rounded-b-none'
                : 'rounded-t-none rounded-b-md',
              'shadow-none ring-0'
            )}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={12}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}
