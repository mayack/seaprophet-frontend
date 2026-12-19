'use client'

import React, { useCallback, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Check, Ellipsis, LayoutGrid, Pencil, Trash2, X } from 'lucide-react'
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
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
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
        // Not the first button: that's the pencil, and nobody opened the
        // multiview to rename it.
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

  // The name being typed, or null while the name is just shown.
  const [draft, setDraft] = useState<string | null>(null)
  const isRenaming = draft !== null
  const renameButtonRef = useRef<HTMLButtonElement>(null)

  const stopRenaming = (): void => {
    // The pencil has to be back on the page before it can take focus.
    flushSync(() => setDraft(null))
    renameButtonRef.current?.focus()
  }

  const handleRename = async (
    event: React.FormEvent<HTMLFormElement>
  ): Promise<void> => {
    event.preventDefault()
    const form = event.currentTarget
    const next = draft?.trim()
    if (!next || isSaving) return
    // A failed save keeps the field open, with what was typed.
    if (next === name || (await mutate({ type: 'rename', id, name: next }))) {
      // Leave focus alone if it moved elsewhere during the save.
      if (form.contains(document.activeElement)) stopRenaming()
      else setDraft(null)
    }
  }

  /** Leaving the field cancels the rename; only Save and Enter keep it. */
  const handleRenameBlur = (event: React.FocusEvent<HTMLFormElement>): void => {
    if (isSaving || event.currentTarget.contains(event.relatedTarget)) return
    // Switching window or tab also blurs, but the field is still the active one.
    if (document.activeElement === event.target) return
    setDraft(null)
  }

  const handleAddSpot = (spotId: number): void => {
    void mutate({ type: 'add-spot', id, spotId })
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
        <DialogTitle
          className={cn(
            isRenaming
              ? 'sr-only'
              : 'min-w-0 truncate pl-2 text-sm leading-normal font-semibold'
          )}
        >
          {name}
        </DialogTitle>
        {isRenaming ? (
          <form
            // The whole row on a phone, where the buttons beside it hide
            // while renaming; a fixed width from sm up, where they stay.
            className="min-w-0 max-sm:flex-1 sm:w-60"
            onSubmit={(event) => void handleRename(event)}
            onBlur={handleRenameBlur}
            onKeyDown={(event) => {
              if (event.key !== 'Escape' || event.nativeEvent.isComposing) {
                return
              }
              // Escape cancels the rename, not the whole panel.
              event.stopPropagation()
              if (!isSaving) stopRenaming()
            }}
          >
            <InputGroup className="h-8">
              <InputGroupInput
                autoFocus
                value={draft}
                maxLength={nameMaxLength}
                // Not "name": Safari would offer to AutoFill a contact.
                aria-label="Multiview"
                autoComplete="off"
                className="h-full px-2 font-semibold"
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) => setDraft(event.currentTarget.value)}
              />
              <InputGroupAddon
                align="inline-end"
                className="gap-0.5"
                // Keep focus in the input: Safari doesn't focus a clicked
                // button, so the blur would remove it before the click lands.
                onMouseDown={(event) => event.preventDefault()}
              >
                <InputGroupButton
                  type="submit"
                  size="icon-xs"
                  aria-label="Save name"
                  disabled={isSaving || !draft.trim()}
                >
                  <Check />
                </InputGroupButton>
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Cancel renaming"
                  disabled={isSaving}
                  onClick={stopRenaming}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
        ) : (
          <Button
            ref={renameButtonRef}
            variant="ghost"
            size="icon-sm"
            aria-label="Rename multiview"
            className="-ml-1 text-muted-foreground"
            onClick={() => setDraft(name)}
          >
            <Pencil className="size-3.5" />
          </Button>
        )}
        {/* A phone has no room for these next to the name field. */}
        <div
          className={cn(
            'ml-auto flex shrink-0 items-center gap-3',
            isRenaming && 'max-sm:hidden'
          )}
        >
          <AddWebcamPopover
            spotIds={spotIds}
            isSaving={isSaving}
            onAdd={handleAddSpot}
          />
          <div className="flex items-center gap-0.5">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Multiview options"
                    className="text-muted-foreground"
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
                  Delete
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
        </div>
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
          <EmptyContent>
            <AddWebcamPopover
              inEmptyState
              spotIds={spotIds}
              isSaving={isSaving}
              onAdd={handleAddSpot}
            />
          </EmptyContent>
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
