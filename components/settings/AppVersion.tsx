import { SeaProphetLogo } from '@/components/common/SeaProphetLogo'
import { CONFIG } from '@/constants/config'
import { cn } from '@/lib/utils'

/** The logo and the app's version (package.json), as one muted line. */
export function AppVersion({
  className,
}: {
  className?: string
}): React.JSX.Element {
  return (
    <p
      className={cn(
        'flex items-center gap-1.5 text-xs text-muted-foreground',
        className
      )}
    >
      <SeaProphetLogo className="h-4 shrink-0" />
      Version {CONFIG.version}
    </p>
  )
}
