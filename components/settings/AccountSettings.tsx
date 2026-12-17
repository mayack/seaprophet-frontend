'use client'

import { useCallback, useEffect, useState, useActionState } from 'react'
import { toast } from 'sonner'
import {
  updatePassword,
  updateUsername,
  type UpdatePasswordState,
  type UpdateUsernameState,
} from '@/api/sargo/actions/user'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldSeparator,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useUser } from '@/contexts/UserContext'

type AccountEdit = 'username' | 'password' | null

const PASSWORD_FIELDS = [
  {
    name: 'currentPassword',
    label: 'Current password',
    autoComplete: 'current-password',
  },
  { name: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  {
    name: 'confirmPassword',
    label: 'Confirm new password',
    autoComplete: 'new-password',
  },
] as const

export function AccountSettings(): React.JSX.Element {
  const { userData, updateUser } = useUser()
  const [edit, setEdit] = useState<AccountEdit>(null)

  const handleUsernameSuccess = useCallback(
    (username: string): void => {
      updateUser({ username })
      toast.success('Username updated!')
      setEdit(null)
    },
    [updateUser]
  )

  const handlePasswordSuccess = useCallback((): void => {
    toast.success('Password changed!')
    setEdit(null)
  }, [])

  return (
    <>
      <FieldGroup>
        <Field orientation="horizontal">
          <FieldLabel>Username</FieldLabel>
          <div className="flex items-center gap-4">
            {userData.username}
            <Button
              variant="outline"
              onClick={() => setEdit('username')}
              size="sm"
            >
              Change
            </Button>
          </div>
        </Field>
        <FieldSeparator />
        <Field orientation="horizontal">
          <FieldLabel>Password</FieldLabel>
          <div className="flex items-center gap-4">
            <span className="tracking-widest">••••••••</span>
            <Button
              variant="outline"
              onClick={() => setEdit('password')}
              size="sm"
            >
              Change
            </Button>
          </div>
        </Field>
      </FieldGroup>

      <Dialog
        open={edit !== null}
        onOpenChange={(open) => {
          if (!open) setEdit(null)
        }}
      >
        <DialogContent className="max-w-[min(24rem,calc(90%-1.8rem))] sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {edit === 'password' ? 'Change password' : 'Change username'}
            </DialogTitle>
          </DialogHeader>

          {edit === 'username' ? (
            <UsernameForm
              username={userData.username}
              onSuccess={handleUsernameSuccess}
            />
          ) : null}

          {edit === 'password' ? (
            <PasswordForm onSuccess={handlePasswordSuccess} />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

function UsernameForm({
  username,
  onSuccess,
}: {
  username: string
  onSuccess: (username: string) => void
}): React.JSX.Element {
  const [state, formAction, isPending] = useActionState<
    UpdateUsernameState,
    FormData
  >(updateUsername, null)

  useEffect(() => {
    if (state && 'success' in state && state.success) {
      onSuccess(state.username)
    }
  }, [state, onSuccess])

  return (
    <AccountForm
      action={formAction}
      isPending={isPending}
      error={state && 'error' in state ? state.error : undefined}
      submitLabel="Update username"
    >
      <Field>
        <FieldLabel htmlFor="username">Username</FieldLabel>
        <Input
          id="username"
          name="username"
          defaultValue={username}
          autoComplete="username"
          required
          disabled={isPending}
        />
      </Field>
    </AccountForm>
  )
}

function PasswordForm({
  onSuccess,
}: {
  onSuccess: () => void
}): React.JSX.Element {
  const [state, formAction, isPending] = useActionState<
    UpdatePasswordState,
    FormData
  >(updatePassword, null)

  useEffect(() => {
    if (state && 'success' in state && state.success) {
      onSuccess()
    }
  }, [state, onSuccess])

  return (
    <AccountForm
      action={formAction}
      isPending={isPending}
      error={state && 'error' in state ? state.error : undefined}
      submitLabel="Update password"
    >
      {PASSWORD_FIELDS.map(({ name, label, autoComplete }) => (
        <Field key={name}>
          <FieldLabel htmlFor={name}>{label}</FieldLabel>
          <Input
            id={name}
            name={name}
            type="password"
            autoComplete={autoComplete}
            required
            disabled={isPending}
          />
        </Field>
      ))}
    </AccountForm>
  )
}

/** What both forms share: the error line, Cancel and the submit button. */
function AccountForm({
  action,
  isPending,
  error,
  submitLabel,
  children,
}: {
  action: (formData: FormData) => void
  isPending: boolean
  error?: string
  submitLabel: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <form action={action} aria-busy={isPending}>
      <FieldGroup>
        {children}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button type="submit" disabled={isPending}>
            {isPending ? (
              <>
                <Spinner />
                Updating…
              </>
            ) : (
              submitLabel
            )}
          </Button>
        </DialogFooter>
      </FieldGroup>
    </form>
  )
}
