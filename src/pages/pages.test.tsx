import { screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { renderWithRouter } from '@/test/helpers'
import { ContactPage } from './ContactPage'
import { NotFoundPage } from './NotFoundPage'
import { ResumePage } from './ResumePage'

const cases: [string, ReactElement, string][] = [
  ['ResumePage', <ResumePage />, 'Resume'],
  ['ContactPage', <ContactPage />, 'James A. Fisher'],
  ['NotFoundPage', <NotFoundPage />, 'This page isn’t on the map']
]

describe.each(cases)('%s', (_name, element, heading) => {
  it('renders its heading', () => {
    renderWithRouter(element)
    expect(screen.getByRole('heading', { level: 1, name: heading })).toBeInTheDocument()
  })
})
