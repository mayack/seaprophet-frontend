'use client'

import React, { useState } from 'react'
import { Heart, Plus, Video } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import {
  type SpotSearchRow,
  useWebcamSpotRows,
} from '@/components/spot/SearchSpots/useSpotSearch'
import { CONFIG } from '@/constants/config'
import { cn } from '@/lib/utils'

const { maxCams } = CONFIG.multiviews

/**
 * A titled group: the title reads like the one in FavoritesMenu and sits close
 * to its own rows, so the first country drops its usual top margin.
 */
const TITLED_GROUP =
  '**:[[cmdk-group-heading]]:pt-3 **:[[cmdk-group-heading]]:pb-3 **:[[cmdk-group-heading]]:text-sm **:[[cmdk-group-heading]]:font-semibold **:[[cmdk-group-heading]]:text-foreground [&_[cmdk-group-items]>:first-child]:mt-0'

interface AddWebcamPopoverProps {
  /** Spots already in the multiview; left out of the list. */
  spotIds: number[]
  isSaving: boolean
  onAdd: (spotId: number) => void
  /** The empty state's button: primary, list centered under it, no 0/8 count. */
  inEmptyState?: boolean
}

/**
 * Searchable list of spots with a webcam. Stays open after a pick so a multiview
 * can be filled in one go.
 */
export function AddWebcamPopover({
  spotIds,
  isSaving,
  onAdd,
  inEmptyState = false,
}: AddWebcamPopoverProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const isFull = spotIds.length >= maxCams
  // Close for good once full, or it would reopen when a webcam is removed.
  if (open && isFull) setOpen(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant={inEmptyState ? 'default' : 'outline'}
            size="sm"
            disabled={isFull}
            aria-label={`Add webcam, ${spotIds.length} of ${maxCams} added`}
          />
        }
      >
        <Plus />
        {/* The header's button drops the word on a narrow screen, where the
            name needs the room: the + and the count say enough. */}
        <span className={cn(!inEmptyState && 'max-sm:hidden')}>Add</span>
        {!inEmptyState && (
          <Badge
            variant="secondary"
            size="sm"
            className="ml-0.5 text-muted-foreground tabular-nums"
          >
            {spotIds.length}/{maxCams}
          </Badge>
        )}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align={inEmptyState ? 'center' : 'end'}
        className="w-72 max-w-[calc(100vw-2rem)] p-0"
      >
        <WebcamSpotList spotIds={spotIds} isSaving={isSaving} onAdd={onAdd} />
      </PopoverContent>
    </Popover>
  )
}

/** The rows mix in country/region headers; count spots only. */
function countSpots(rows: SpotSearchRow[] = []): number {
  return rows.filter((row) => row.kind !== 'header').length
}

function GroupTitle({
  count,
  children,
}: {
  count: number
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <span className="flex items-center gap-1.5">
      {children}
      <Badge
        variant="secondary"
        size="sm"
        className="text-muted-foreground tabular-nums"
      >
        {count}
      </Badge>
    </span>
  )
}

/** Mounted only while the popover is open, so the query resets each time. */
function WebcamSpotList({
  spotIds,
  isSaving,
  onAdd,
}: Pick<
  AddWebcamPopoverProps,
  'spotIds' | 'isSaving' | 'onAdd'
>): React.JSX.Element {
  const [query, setQuery] = useState('')
  const rows = useWebcamSpotRows(query, spotIds)
  const favoriteCount = countSpots(rows?.favorites)
  const otherCount = countSpots(rows?.others)

  const renderRow = (row: SpotSearchRow): React.JSX.Element =>
    row.kind === 'header' ? (
      <div
        key={row.key}
        role="presentation"
        className={cn(
          'flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium text-muted-foreground',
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
    ) : (
      <CommandItem
        key={row.key}
        value={`${row.item.id}-${row.item.name}`}
        disabled={isSaving}
        onSelect={() => {
          onAdd(row.item.id)
          // Ready for the next search.
          setQuery('')
        }}
      >
        {row.item.name}
      </CommandItem>
    )

  return (
    <Command shouldFilter={false}>
      <CommandInput
        value={query}
        onValueChange={setQuery}
        placeholder="Search webcams"
        autoComplete="off"
      />
      {rows === null ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : (
        <CommandList
          className="max-h-[min(20rem,calc(100dvh-10rem))]"
          // Keep the cursor in the search field when a webcam is clicked.
          onMouseDown={(event) => event.preventDefault()}
        >
          <CommandEmpty className="text-muted-foreground">
            No webcams found
          </CommandEmpty>
          {favoriteCount > 0 && (
            <CommandGroup
              className={TITLED_GROUP}
              heading={
                <GroupTitle count={favoriteCount}>
                  <Heart strokeWidth={2} className="size-4" aria-hidden />
                  Favorites
                </GroupTitle>
              }
            >
              {rows.favorites.map(renderRow)}
            </CommandGroup>
          )}
          {favoriteCount > 0 && otherCount > 0 && (
            <CommandSeparator className="mx-0 mt-2" />
          )}
          {otherCount > 0 && (
            <CommandGroup
              className={cn(favoriteCount > 0 && TITLED_GROUP)}
              heading={
                favoriteCount > 0 ? (
                  <GroupTitle count={otherCount}>
                    <Video strokeWidth={2} className="size-4" aria-hidden />
                    All webcams
                  </GroupTitle>
                ) : undefined
              }
            >
              {rows.others.map(renderRow)}
            </CommandGroup>
          )}
        </CommandList>
      )}
    </Command>
  )
}
