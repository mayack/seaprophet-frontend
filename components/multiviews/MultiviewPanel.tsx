'use client'

import React, { useCallback, useRef, useState } from 'react'
import { Ellipsis, LayoutGrid, Trash2, X } from 'lucide-react'
import type { SpotSummary } from '@/api/sargo/interfaces/spot'
import type { Multiview } from '@/api/sargo/interfaces/user'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { CONFIG } from '@/constants/config'
import { useMultiviews } from '@/hooks/useMultiviews'
import { useSpotNavigation } from '@/hooks/useSpotNavigation'
import { cn } from '@/lib/utils'
import { AddWebcamPopover } from './AddWebcamPopover'
import { MultiviewTile } from './MultiviewTile'

const { maxCams, nameMaxLength } = CONFIG.multiviews

/**
 * Desktop columns by webcam count. The rows share the panel's height, so every
 * cam is on screen at once without scrolling.
 */
function desktopColumns(count: number): string {
  if (count <= 1) return 'lg:grid-cols-1'
  if (count <= 4) return 'lg:grid-cols-2'
  if (count <= 6) return 'lg:grid-cols-3'
  return 'lg:grid-cols-4'
}

/** A multiview opened over the map: all of its webcams playing at once. */
export function MultiviewPanel({
  multiview,
  open,
  onOpenChange,
}: {
  multiview: Multiview | null
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element {
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-multiview-panel
        showCloseButton={false}
        // Not the first field: that's the name, and nobody opened the multiview
        // to rename it.
        initialFocus={closeButtonRef}
        className="inset-0 flex w-auto max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none p-0 pt-[env(safe-area-inset-top,0px)] pb-[env(safe-area-inset-bottom,0px)] sm:inset-4 sm:max-w-none sm:rounded-xl sm:py-0"
      >
        {multiview && (
          <MultiviewPanelContent
            key={multiview.id}
            multiview={multiview}
            closeButtonRef={closeButtonRef}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MultiviewPanelContent({
  multiview,
  closeButtonRef,
  onClose,
}: {
  multiview: Multiview
  closeButtonRef: React.Ref<HTMLButtonElement>
  onClose: () => void
}): React.JSX.Element {
  const { isSaving, mutate } = useMultiviews()
  const { openSpot } = useSpotNavigation()
  // Tiles pause on "Still watching?" together; one Continue resumes them all.
  const [resumeSignal, setResumeSignal] = useState(0)
  const resumeAll = useCallback(() => setResumeSignal((n) => n + 1), [])

  const { id, name, spotIds } = multiview

  const handleRename = async (input: HTMLInputElement): Promise<void> => {
    const next = input.value.trim()
    if (next === name) return
    if (!next || !(await mutate({ type: 'rename', id, name: next }))) {
      input.value = name
    }
  }

  const handleOpenSpot = (spot: SpotSummary): void => {
    openSpot({
      id: spot.id,
      lng: spot.location.long,
      lat: spot.location.lat,
      name: spot.name,
    })
    onClose()
  }

  return (
    <>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-2">
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <Input
          defaultValue={name}
          maxLength={nameMaxLength}
          aria-label="Multiview name"
          autoComplete="off"
          className="h-8 max-w-64 border-transparent bg-transparent px-2 font-semibold shadow-none hover:bg-muted dark:bg-transparent"
          onBlur={(event) => void handleRename(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <span className="ml-auto text-xs text-muted-foreground tabular-nums">
          {spotIds.length}/{maxCams}
        </span>
        <AddWebcamPopover
          spotIds={spotIds}
          isFull={spotIds.length >= maxCams}
          isSaving={isSaving}
          onAdd={(spotId) => void mutate({ type: 'add-spot', id, spotId })}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Multiview options"
              />
            }
          >
            <Ellipsis />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
            <DropdownMenuItem
              variant="destructive"
              disabled={isSaving}
              onClick={() => void mutate({ type: 'delete', id })}
            >
              <Trash2 />
              Delete multiview
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DialogClose
          render={
            <Button
              ref={closeButtonRef}
              variant="ghost"
              size="icon-sm"
              aria-label="Close"
              className="text-muted-foreground"
            />
          }
        >
          <X />
        </DialogClose>
      </div>

      {spotIds.length === 0 ? (
        <Empty>
          <EmptyHeader className="gap-0.5">
            <EmptyMedia className="mb-3.5">
              <Avatar size="lg">
                <AvatarFallback>
                  <LayoutGrid strokeWidth={2} className="size-5" aria-hidden />
                </AvatarFallback>
              </Avatar>
            </EmptyMedia>
            <EmptyTitle className="text-base">No webcams yet</EmptyTitle>
            <EmptyDescription>
              Add up to {maxCams} webcams to watch them side by side.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div
          className={cn(
            'grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-2 overflow-y-auto overscroll-contain p-2 sm:grid-cols-2 lg:auto-rows-fr lg:overflow-hidden',
            desktopColumns(spotIds.length)
          )}
        >
          {spotIds.map((spotId) => (
            <MultiviewTile
              key={spotId}
              spotId={spotId}
              isSaving={isSaving}
              onRemove={(target) =>
                void mutate({ type: 'remove-spot', id, spotId: target })
              }
              onOpenSpot={handleOpenSpot}
              onKeepWatching={resumeAll}
              resumeSignal={resumeSignal}
            />
          ))}
        </div>
      )}
    </>
  )
}
