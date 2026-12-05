'use client'

import React from 'react'
import { Command as CommandPrimitive } from 'cmdk'
import { SearchIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The search input as a full-width bar across the top of the dialog, divided
 * from the results below — not a bordered field inside it.
 *
 * Built on cmdk's input directly rather than shadcn's `CommandInput`, so a
 * shadcn update can't overwrite it. It must sit inside a cmdk `<Command>`,
 * which wires it to the list (arrow keys, Enter, active item). Its h-12
 * (3rem) is subtracted from the list's mobile max height in SearchSpots.
 */
export function SearchBar({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>): React.JSX.Element {
  return (
    <div
      className={cn(
        // pr-12 leaves room for the dialog's close button (size-8 at
        // top-2 right-2), which centres in this h-12 bar.
        'flex h-12 shrink-0 items-center gap-2.5 border-b border-border pr-12 pl-4',
        className
      )}
    >
      <SearchIcon className="size-4 shrink-0 opacity-50" aria-hidden />
      <CommandPrimitive.Input
        className="h-full w-full min-w-0 bg-transparent text-base outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
        {...props}
      />
    </div>
  )
}
