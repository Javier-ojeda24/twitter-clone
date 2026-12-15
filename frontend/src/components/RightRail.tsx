import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Icon } from './Icon'
import { RightRailPlaceholders } from './Placeholders'

const MAX_QUERY = 50

/** Right column (>= 1000px): a rounded search box that opens /search?q=... and the About card and decorative placeholder cards. No data, no API calls. */
export function RightRail() {
  const navigate = useNavigate()
  const onSearchPage = useLocation().pathname === '/search'
  const [text, setText] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = text.trim()
    if (!q) return
    navigate(`/search?q=${encodeURIComponent(q)}`)
    setText('')
  }

  return (
    <aside aria-label="Sidebar" className="sticky top-0 hidden h-screen w-[350px] shrink-0 flex-col gap-3 overflow-y-auto py-1 pl-6 min-[62.5rem]:flex">
      {!onSearchPage && (
        <form role="search" onSubmit={submit} className="sticky top-0 z-10 bg-bg py-1">
          <label htmlFor="rail-search" className="sr-only">
            Search
          </label>
          <div className="group relative">
            <Icon name="search" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted group-focus-within:text-accent" />
            <input
              id="rail-search"
              type="search"
              autoComplete="off"
              maxLength={MAX_QUERY}
              placeholder="Search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="block h-11 w-full rounded-full border border-transparent bg-sunken pr-4 pl-12 text-[15px] text-fg placeholder:text-muted focus-visible:border-accent focus-visible:bg-bg focus-visible:outline-none"
            />
          </div>
        </form>
      )}
      <RightRailPlaceholders />
      <section className="rounded-2xl border border-line bg-bg p-4">
        <h2 className="text-xl font-extrabold leading-6">About</h2>
        <p className="mt-2 text-[15px] leading-5 text-muted">A small social app for short posts. Posts can be up to 280 characters. Follow people to fill your timeline.</p>
      </section>
    </aside>
  )
}
