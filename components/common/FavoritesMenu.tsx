'use client'

import React, { useCallback, useState } from 'react'
import { usePathname } from 'next/navigation'
import { Heart, HeartCrack, Video, X } from 'lucide-react'
import { toast } from 'sonner'
import { toggleFavorite } from '@/api/sargo/actions/user'
import { useUser } from '@/contexts/UserContext'
import { recoverFromDeploySkew } from '@/lib/recoverFromDeploySkew'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { Spinner } from '@/components/ui/spinner'
import { useSpotNavigation } from '@/hooks/useSpotNavigation'
import {
  type SearchResultSpot,
  type SpotSearchRow,
  useFavoriteRows,
} from '@/components/spot/SearchSpots/useSpotSearch'
import { cn } from '@/lib/utils'

// The menu lines up with the avatar's right edge, not the heart's, so on
// narrow screens it doesn't spill over the map's left-hand controls: the
// avatar's width (size-10) plus the gap between them (gap-2 in
// MapNavigator). Negative, because an end-aligned offset counts leftward.
const ALIGN_OFFSET_PX = -(40 + 8)

/**
 * Heart button beside the account avatar. Opens the user's favorite spots,
 * grouped by country/region like search results; pick one to open it, or
 * remove it with the X.
 */
export function FavoritesMenu(): React.JSX.Element {
  const pathname = usePathname()
  const { openSpot } = useSpotNavigation()
  const { updateUser } = useUser()
  const favoriteRows = useFavoriteRows()
  const [open, setOpen] = useState(false)
  const [removingFavoriteId, setRemovingFavoriteId] = useState<number | null>(
    null
  )

  const [prevPathname, setPrevPathname] = useState(pathname)
  if (prevPathname !== pathname) {
    setPrevPathname(pathname)
    setOpen(false)
  }

  // favoriteRows mixes in country/region header rows; count spots only.
  const favoriteCount =
    favoriteRows?.filter((row) => row.kind !== 'header').length ?? 0

  const handleSelect = useCallback(
    (spot: SearchResultSpot): void => {
      openSpot({
        id: spot.id,
        lng: spot.location.long,
        lat: spot.location.lat,
        name: spot.name,
      })
      setOpen(false)
    },
    [openSpot]
  )

  // Same flow as the heart in the spot header (SpotDetailHeader).
  const handleRemoveFavorite = useCallback(
    async (spot: SearchResultSpot): Promise<void> => {
      if (removingFavoriteId !== null) return
      setRemovingFavoriteId(spot.id)
      try {
        const result = await toggleFavorite(spot.id)
        if (result.success) {
          updateUser({ settings: result.user.settings })
          toast.success(`${spot.name} removed from favorites`, {
            icon: <HeartCrack className="size-4" />,
          })
        } else {
          toast.error(result.error || 'Failed to update favorites')
        }
      } catch (error) {
        if (recoverFromDeploySkew(error)) return
        toast.error('Failed to update favorites')
      } finally {
        setRemovingFavoriteId(null)
      }
    },
    [removingFavoriteId, updateUser]
  )

  const renderRow = (row: SpotSearchRow): React.JSX.Element => {
    if (row.kind === 'header') {
      return (
        <div
          key={row.key}
          role="presentation"
          className={cn(
            'flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-muted-foreground',
            // small breathing room above every country block
            row.level === 'country' && 'mt-2 font-semibold text-foreground'
          )}
        >
          {row.emoji && (
            <span aria-hidden className="text-base leading-none">
              {row.emoji}
            </span>
          )}
          {row.label}
        </div>
      )
    }
    return (
      <CommandItem
        key={row.key}
        value={`${row.item.id}-${row.item.name}`}
        onSelect={() => handleSelect(row.item)}
      >
        {row.item.webcam && <Video strokeWidth={1.5} />}
        {row.item.name}
        {/* One trailing shortcut slot: CommandItem appends a hidden ml-auto
            check icon unless a shortcut is present, which would otherwise
            split the free space and strand the X mid-row. */}
        <CommandShortcut className="flex items-center tracking-normal">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Remove ${row.item.name} from favorites`}
            disabled={removingFavoriteId === row.item.id}
            // Mouse/trackpad: show only on the highlighted row (hover or
            // arrow keys). Touch screens can't hover, so it stays visible.
            // The `!` is needed: Tailwind wraps data-selected in :where(), so
            // without it pointer-fine:opacity-0 (later in the CSS) wins.
            // Ghost's hover:bg-muted matches the highlighted row behind it, so
            // hover a shade darker to show the X is its own target (`!` again:
            // Tailwind emits bg-muted after it in the CSS).
            className="text-muted-foreground transition-colors group-data-selected/command-item:opacity-100! hover:bg-foreground/10! hover:text-foreground focus-visible:opacity-100 pointer-fine:opacity-0"
            // Don't let the click (or its pointerdown) select the row.
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              void handleRemoveFavorite(row.item)
            }}
          >
            <X />
          </Button>
        </CommandShortcut>
      </CommandItem>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <Button
                  variant="elevated"
                  size="icon-circle"
                  aria-label="Favorites"
                />
              }
            />
          }
        >
          <Heart />
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={12}>
          Favorites
        </TooltipContent>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="end"
        alignOffset={ALIGN_OFFSET_PX}
        sideOffset={12}
        className="w-72 max-w-[calc(100vw-2rem)] p-0"
      >
        {favoriteRows === null ? (
          // Spot index still loading — favorites resolve against it.
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : favoriteCount === 0 ? (
          <Empty className="px-4 pt-8 pb-5">
            <EmptyHeader className="gap-0.5">
              <EmptyMedia className="mb-3.5">
                <Avatar size="lg">
                  <AvatarFallback>
                    <Heart strokeWidth={2} className="size-5" aria-hidden />
                  </AvatarFallback>
                </Avatar>
              </EmptyMedia>
              <EmptyTitle className="text-base">No favorites yet</EmptyTitle>
              <EmptyDescription>
                Tap the heart on a spot to keep it here.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Command shouldFilter={false} className="p-0">
            <div
              role="presentation"
              className="flex items-center gap-1.5 px-4 pt-4 pb-0.5 text-sm font-semibold text-foreground"
            >
              <Heart strokeWidth={2} className="size-4" aria-hidden />
              {favoriteCount === 1
                ? '1 favorite'
                : `${favoriteCount} favorites`}
            </div>
            <CommandList className="max-h-[min(24rem,calc(100dvh-8rem))] px-1 pb-1">
              <CommandGroup>{favoriteRows.map(renderRow)}</CommandGroup>
            </CommandList>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  )
}
