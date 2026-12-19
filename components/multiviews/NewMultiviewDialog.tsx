'use client'

import React from 'react'
import { LayoutGrid } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { CONFIG } from '@/constants/config'

/**
 * Names a new multiview, from the Multiview menu's +. Nothing is made until
 * it's submitted. Centred, like the app's other dialogs.
 */
export function NewMultiviewDialog({
  open,
  onOpenChange,
  name,
  onNameChange,
  onSubmit,
  isSaving,
  inputRef,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  onNameChange: (name: string) => void
  onSubmit: (event: React.FormEvent) => void
  isSaving: boolean
  /** The name field: focused by the + itself, in the tap, so iOS raises the
   *  keyboard (it won't for a focus that comes later). */
  inputRef: React.RefObject<HTMLInputElement | null>
}): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent initialFocus={inputRef} className="gap-4">
        <DialogHeader>
          {/* The Multiview icon, as the menu and toolbar show it; styled like
              the location dialogs' titles. */}
          <DialogTitle className="flex items-center gap-2">
            <LayoutGrid className="size-4 shrink-0" aria-hidden />
            New multiview
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <Input
            ref={inputRef}
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
            maxLength={CONFIG.multiviews.nameMaxLength}
            placeholder="Name"
            aria-label="Multiview name"
            autoComplete="off"
            enterKeyHint="done"
          />
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit" disabled={isSaving || !name.trim()}>
              {isSaving && <Spinner />}
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
