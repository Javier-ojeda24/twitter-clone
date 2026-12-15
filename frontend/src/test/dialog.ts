import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/** The open confirmation dialog (S27), found by its accessible name. */
export const findDialog = (name: string) => screen.findByRole('alertdialog', { name })

/** Click the confirm button inside the dialog called `name`. */
export async function confirmDialog(name: string, button: string) {
  await userEvent.click(within(await findDialog(name)).getByRole('button', { name: button }))
}

export const confirmDelete = () => confirmDialog('Delete tweet?', 'Delete')
