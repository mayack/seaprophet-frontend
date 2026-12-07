'use client'

import React, { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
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
import { cn } from '@/lib/utils'

interface AddWebcamPopoverProps {
  /** Spots already in the multiview; left out of the list. */
  spotIds: number[]
  isFull: boolean
  isSaving: boolean
  onAdd: (spotId: number) => void
}

/**
 * Searchable list of spots with a webcam. Stays open after a pick so a multiview
 * can be filled in one go.
 */
export function AddWebcamPopover({
  spotIds,
  isFull,
  isSaving,
  onAdd,
}: AddWebcamPopoverProps): React.JSX.Element {
  const [open, setOpen] = useState(false)
  // Close for good once full, or it would reopen when a webcam is removed.
  if (open && isFull) setOpen(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={<Button variant="outline" size="sm" disabled={isFull} />}
      >
        <Plus />
        Add webcam
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="end"
        className="w-72 max-w-[calc(100vw-2rem)] p-0"
      >
        <WebcamSpotList spotIds={spotIds} isSaving={isSaving} onAdd={onAdd} />
      </PopoverContent>
    </Popover>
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
        onSelect={() => onAdd(row.item.id)}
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
        <CommandList className="max-h-[min(20rem,calc(100dvh-10rem))]">
          <CommandEmpty className="text-muted-foreground">
            No webcams found
          </CommandEmpty>
          {rows.favorites.length > 0 && (
            <CommandGroup heading="Favorites">
              {rows.favorites.map(renderRow)}
            </CommandGroup>
          )}
          {rows.others.length > 0 && (
            <CommandGroup
              heading={rows.favorites.length > 0 ? 'All webcams' : undefined}
            >
              {rows.others.map(renderRow)}
            </CommandGroup>
          )}
        </CommandList>
      )}
    </Command>
  )
}
