import { Icon, type IconName } from './Icon'

/*
 * Decorative X-style entries (S22/L65): they only exist to match the look of x.com.
 * They are plain elements (no link, button, list or landmark role) marked aria-disabled,
 * never navigate and never call the API. Their text is neutral invented placeholder content.
 * The README lists every one of them.
 */

/** Left rail entry that does nothing (only from 1280px, where the rail shows labels). */
export function RailPlaceholder({ icon, label }: { icon: IconName; label: string }) {
  return (
    <div aria-disabled="true" className="hidden h-[50px] w-fit [@media(max-height:900px)]:h-11 cursor-default items-center gap-5 rounded-full px-3 pr-6 text-xl text-fg select-none xl:flex">
      <Icon name={icon} className="size-7" />
      <span>{label}</span>
    </div>
  )
}

const TABS = ['For you', 'Following', 'News', 'Sports', 'Politics']

/** Home feed tabs. The timeline underneath is always the same one; the tabs are visual only. */
export function HomeTabs() {
  return (
    <div className="flex overflow-x-auto border-b border-line [scrollbar-width:none]">
      {TABS.map((label, i) => (
        <div
          key={label}
          aria-disabled="true"
          className={`relative flex h-[53px] min-w-fit flex-1 cursor-default items-center justify-center px-4 text-[15px] select-none ${i === 0 ? 'font-bold text-fg' : 'font-medium text-muted'}`}
        >
          <span className="relative flex h-full items-center">
            {label}
            {i === 0 && <span className="absolute inset-x-0 bottom-0 h-1 rounded-full bg-accent" />}
          </span>
        </div>
      ))}
    </div>
  )
}

const card = 'rounded-2xl bg-sunken py-3 select-none cursor-default'
const cardTitle = 'px-4 pb-2 text-xl font-extrabold leading-6 text-fg'

function Pill({ children }: { children: string }) {
  return <span className="inline-flex h-8 items-center rounded-full bg-inverse px-4 text-sm font-bold text-on-inverse">{children}</span>
}

function TopicRow({ meta, title, note }: { meta: string; title: string; note: string }) {
  return (
    <div className="px-4 py-2">
      <p className="text-[13px] leading-4 text-muted">{meta}</p>
      <p className="text-[15px] font-bold leading-5 text-fg">{title}</p>
      <p className="text-[13px] leading-4 text-muted">{note}</p>
    </div>
  )
}

/** Right column cards that match x.com. Placeholder content only. */
export function RightRailPlaceholders() {
  return (
    <>
      <div aria-disabled="true" className={`${card} px-4`}>
        <h2 className="pb-1 text-xl font-extrabold leading-6 text-fg">Subscribe to Premium</h2>
        <p className="pb-3 text-[15px] leading-5 text-fg">Subscribe to unlock new features. This is placeholder content.</p>
        <Pill>Subscribe</Pill>
      </div>
      <div aria-disabled="true" className={card}>
        <h2 className={cardTitle}>Today&apos;s News</h2>
        <TopicRow meta="Sample · 2 hours ago" title="Placeholder headline one" note="Example topic · 1.2K posts" />
        <TopicRow meta="Sample · 5 hours ago" title="Placeholder headline two" note="Example topic · 3.4K posts" />
        <TopicRow meta="Sample · Yesterday" title="Placeholder headline three" note="Example topic · 870 posts" />
      </div>
      <div aria-disabled="true" className={card}>
        <h2 className={cardTitle}>What&apos;s happening</h2>
        <TopicRow meta="Trending" title="Example topic A" note="12.3K posts" />
        <TopicRow meta="Trending" title="Example topic B" note="4,567 posts" />
        <TopicRow meta="Trending" title="Example topic C" note="980 posts" />
      </div>
      <div aria-disabled="true" className={card}>
        <h2 className={cardTitle}>Who to follow</h2>
        {['Example Account', 'Sample Profile'].map((name, i) => (
          <div key={name} className="flex items-center gap-3 px-4 py-2">
            <span aria-hidden="true" className="size-10 shrink-0 rounded-full bg-line-strong" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-bold leading-5 text-fg">{name}</p>
              <p className="truncate text-[15px] leading-5 text-muted">@example_{i + 1}</p>
            </div>
            <Pill>Follow</Pill>
          </div>
        ))}
      </div>
    </>
  )
}
