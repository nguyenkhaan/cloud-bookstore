import { createContext, useContext } from 'react'

export type BookPage = { id: string; title: string; tone: string }

export type BookState = {
  bookMode: boolean
  pages: BookPage[]
  active: number
  activeId: string
  goTo: (index: number) => void
  goToId: (id: string) => void
}

/** Book layout state for the landing (WEB-001-S04); outside a provider the page behaves as a plain scroll. */
export const BookContext = createContext<BookState>({
  bookMode: false,
  pages: [],
  active: 0,
  activeId: '',
  goTo: () => undefined,
  goToId: () => undefined,
})

export const useBook = () => useContext(BookContext)
