import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

/**
 * A pair of stacked map buttons in one pill, styled like the account bar
 * (MapNavigator) so the right-hand column reads as a set, but slimmer: 32px
 * across (two 28px buttons, 2px padding) against the bar's 40px.
 */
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
        'flex flex-col gap-0.5 rounded-full bg-popover p-0.5 shadow-sm ring-1 ring-foreground/10',
        className
      )}
    >
      {children}
    </div>
  )
}

/** One button in a MapControlGroup: a round icon button with a tooltip. */
export function MapControlButton({
  label,
  tooltip = label,
  disabled,
  onClick,
  children,
}: {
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
            variant="ghost"
            size="icon-circle-sm"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            className="size-7"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="left" sideOffset={12}>
        {tooltip}
      </TooltipContent>
    </Tooltip>
  )
}
