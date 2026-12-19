'use client'

import React, { useState } from 'react'
import { LayoutGrid, Plus } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command'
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
import { NO_ROW_HIGHLIGHTED, openedByKeyboard } from '@/lib/menuHighlight'
import { CONFIG } from '@/constants/config'
import { BetaBadge, TooltipBetaBadge } from '@/components/common/BetaBadge'
import { useMultiviews } from '@/hooks/useMultiviews'
import { MultiviewPanel } from './MultiviewPanel'
import { NewMultiviewDialog } from './NewMultiviewDialog'

// Lines the menu up with the account pill's right edge, like FavoritesMenu,
// from one button further left: two size-8 buttons, their gaps (gap-1) and the
// pill's padding (p-1 in MapNavigator).
const ALIGN_OFFSET_PX = -(2 * (32 + 4) + 4)

function newMultiviewId(): string {
  return Math.random().toString(36).slice(2, 10) || '0'
}

/**
 * Button beside the favorites heart. Lists the user's multiviews (named sets of
 * webcams) and creates new ones; picking one opens it over the map.
 */
export function MultiviewsMenu(): React.JSX.Element {
  const { multiviews, isSaving, mutate } = useMultiviews()
  const [menuOpen, setMenuOpen] = useState(false)
  // Opened from the keyboard: the first row starts highlighted, as the
  // account menu's does; with a mouse or a tap, none.
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  // Kept after closing so the panel still has content while it animates out.
  const [multiviewId, setMultiviewId] = useState<string | null>(null)
  const [name, setName] = useState('')
  // The name dialog (the menu's +), and its field.
  const [newOpen, setNewOpen] = useState(false)

  const multiview = multiviews.find((m) => m.id === multiviewId) ?? null
  const canCreate = multiviews.length < CONFIG.multiviews.maxMultiviews

  const openMultiview = (id: string): void => {
    setMultiviewId(id)
    setPanelOpen(true)
    setMenuOpen(false)
    setNewOpen(false)
  }

  const handleCreate = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (!name.trim()) return
    const id = newMultiviewId()
    if (await mutate({ type: 'create', id, name })) {
      setName('')
      openMultiview(id)
    }
  }

  // The menu's +: it asks for the name in a dialog rather than a field in
  // the menu (on a phone, a keyboard rising under a popover is awkward), and
  // the multiview is only made once that's submitted (handleCreate).
  const openNewDialog = (): void => {
    setMenuOpen(false)
    setNewOpen(true)
  }

  return (
    <>
      <Popover
        open={menuOpen}
        onOpenChange={(next, details) => {
          if (next) setKeyboardOpen(openedByKeyboard(details.event))
          setMenuOpen(next)
        }}
      >
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-circle-sm"
                    aria-label="Multiview"
                  />
                }
              />
            }
          >
            <LayoutGrid />
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={12}>
            Multiview
            <TooltipBetaBadge />
          </TooltipContent>
        </Tooltip>
        <PopoverContent
          side="bottom"
          align="end"
          alignOffset={ALIGN_OFFSET_PX}
          sideOffset={12}
          // Closing for the name dialog, don't hand focus back to the menu's
          // button: it would pull it from the dialog's field.
          finalFocus={newOpen ? false : undefined}
          className="relative w-72 max-w-[calc(100vw-2rem)] p-0"
        >
          {canCreate && (
            // Top right, level with the header (or the empty state's top).
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="New multiview"
              onClick={openNewDialog}
              className="absolute top-2.5 right-2.5 z-10"
            >
              <Plus />
            </Button>
          )}
          {multiviews.length === 0 ? (
            <Empty className="px-4 pt-8 pb-5">
              <EmptyHeader className="gap-0.5">
                <EmptyMedia className="mb-3.5">
                  <Avatar size="lg">
                    <AvatarFallback>
                      <LayoutGrid
                        strokeWidth={2}
                        className="size-5"
                        aria-hidden
                      />
                    </AvatarFallback>
                  </Avatar>
                </EmptyMedia>
                <EmptyTitle className="flex items-center justify-center gap-1.5 text-base">
                  No multiviews yet
                  <BetaBadge />
                </EmptyTitle>
                <EmptyDescription>
                  Watch several webcams side by side.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            // Focusable, as there's no search field to take the arrow keys.
            // The highlighted row stands in for a focus ring.
            <Command
              shouldFilter={false}
              defaultValue={keyboardOpen ? undefined : NO_ROW_HIGHLIGHTED}
              tabIndex={0}
              label="Multiviews"
              className="h-auto p-0 outline-none"
            >
              {/* pb-2.5: the gap Favorites gets from its heading's pb-0.5
                  and the first country row's mt-2. */}
              <div
                role="presentation"
                className="flex items-center gap-1.5 px-4 pt-4 pb-2.5 text-sm font-semibold"
              >
                <LayoutGrid strokeWidth={2} className="size-4" aria-hidden />
                Multiview
                <BetaBadge />
              </div>
              <CommandList className="max-h-[min(24rem,calc(100dvh-12rem))] px-1 pb-1">
                <CommandGroup>
                  {multiviews.map((m) => (
                    <CommandItem
                      key={m.id}
                      value={m.id}
                      onSelect={() => openMultiview(m.id)}
                    >
                      <span className="truncate">{m.name}</span>
                      <CommandShortcut className="tracking-normal tabular-nums">
                        {m.spotIds.length}/{CONFIG.multiviews.maxCams}
                      </CommandShortcut>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          )}
        </PopoverContent>
      </Popover>
      <MultiviewPanel
        multiview={multiview}
        open={panelOpen && multiview !== null}
        onOpenChange={setPanelOpen}
      />
      <NewMultiviewDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        name={name}
        onNameChange={setName}
        onSubmit={(event) => void handleCreate(event)}
        isSaving={isSaving}
      />
    </>
  )
}
