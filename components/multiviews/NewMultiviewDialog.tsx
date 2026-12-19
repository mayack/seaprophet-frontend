'use client'

import React, { useRef } from 'react'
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
 * it's submitted. Opens like the account settings' dialogs: centred, with
 * focus in the field but no keyboard on a phone until it's tapped, when iOS
 * scrolls to the field itself.
 */
export function NewMultiviewDialog({
  open,
  onOpenChange,
  name,
  onNameChange,
  onSubmit,
  isSaving,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  name: string
  onNameChange: (name: string) => void
  onSubmit: (event: React.FormEvent) => void
  isSaving: boolean
}): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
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
            // No "name" in the placeholder or label: Safari ignores
            // autoComplete="off" there and offers to AutoFill a contact.
            placeholder="e.g. Ericeira breaks"
            aria-label="Multiview"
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
