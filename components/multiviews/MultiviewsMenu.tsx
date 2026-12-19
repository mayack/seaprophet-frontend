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
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { CONFIG } from '@/constants/config'
import { BetaBadge, TooltipBetaBadge } from '@/components/common/BetaBadge'
import { useMultiviews } from '@/hooks/useMultiviews'
import { MultiviewPanel } from './MultiviewPanel'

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
  const [panelOpen, setPanelOpen] = useState(false)
  // Kept after closing so the panel still has content while it animates out.
  const [multiviewId, setMultiviewId] = useState<string | null>(null)
  const [name, setName] = useState('')

  const multiview = multiviews.find((m) => m.id === multiviewId) ?? null

  const openMultiview = (id: string): void => {
    setMultiviewId(id)
    setPanelOpen(true)
    setMenuOpen(false)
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

  return (
    <>
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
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
          className="w-72 max-w-[calc(100vw-2rem)] p-0"
        >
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
            // Focusable, as there's no search field to take the arrow keys. It
            // comes first, so opening the menu lands here and not in the name
            // field below. The highlighted row stands in for a focus ring.
            <Command
              shouldFilter={false}
              tabIndex={0}
              label="Multiviews"
              className="h-auto p-0 outline-none"
            >
              <div
                role="presentation"
                className="flex items-center gap-1.5 px-4 pt-4 pb-0.5 text-sm font-semibold"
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
          {multiviews.length < CONFIG.multiviews.maxMultiviews && (
            <form
              onSubmit={(event) => void handleCreate(event)}
              className="flex gap-2 border-t border-border p-2"
            >
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={CONFIG.multiviews.nameMaxLength}
                placeholder="New multiview name"
                aria-label="New multiview name"
                autoComplete="off"
              />
              <Button
                type="submit"
                size="icon"
                aria-label="Create multiview"
                disabled={isSaving || !name.trim()}
              >
                {isSaving ? <Spinner /> : <Plus />}
              </Button>
            </form>
          )}
        </PopoverContent>
      </Popover>
      <MultiviewPanel
        multiview={multiview}
        open={panelOpen && multiview !== null}
        onOpenChange={setPanelOpen}
      />
    </>
  )
}
