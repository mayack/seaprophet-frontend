'use client'

import React, { useState } from 'react'
import { LayoutGrid, Plus } from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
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
import { BetaBadge } from '@/components/common/BetaBadge'
import { useMultiviews } from '@/hooks/useMultiviews'
import { MultiviewPanel } from './MultiviewPanel'

// Lines the menu up with the avatar's right edge, like FavoritesMenu, from one
// button further left: two size-10 buttons and their gaps.
const ALIGN_OFFSET_PX = -2 * (40 + 8)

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
                    variant="elevated"
                    size="icon-circle"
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
            <>
              <div className="flex items-center gap-1.5 px-4 pt-4 pb-1.5 text-sm font-semibold">
                <LayoutGrid strokeWidth={2} className="size-4" aria-hidden />
                Multiview
                <BetaBadge />
              </div>
              <ul className="max-h-[min(24rem,calc(100dvh-12rem))] overflow-y-auto px-2 pb-2">
                {multiviews.map((m) => (
                  <li key={m.id}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full justify-between px-2 font-normal"
                      onClick={() => openMultiview(m.id)}
                    >
                      <span className="truncate">{m.name}</span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {m.spotIds.length}/{CONFIG.multiviews.maxCams}
                      </span>
                    </Button>
                  </li>
                ))}
              </ul>
            </>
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
