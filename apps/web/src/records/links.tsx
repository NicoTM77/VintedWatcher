import { createLink } from '@tanstack/react-router'
import type { ComponentProps } from 'react'
import { buttonClass } from '../ui.tsx'

/** A link that looks like a button. */
export const LinkButton = createLink(
  ({
    look = 'primary',
    className = '',
    ...props
  }: ComponentProps<'a'> & { look?: 'primary' | 'secondary' }) => (
    <a className={`${buttonClass(look)} ${className}`} {...props} />
  ),
)
