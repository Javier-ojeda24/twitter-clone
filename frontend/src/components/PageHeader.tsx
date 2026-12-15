import { useLocation, useNavigate } from 'react-router'
import { Icon } from './Icon'

/** Sticky translucent title bar of the centre column. `heading` renders the title as the page's <h1>. */
export function PageHeader({ title, heading = false, back = false }: { title: string; heading?: boolean; back?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const Title = heading ? 'h1' : 'p'
  return (
    <div className="sticky top-0 z-10 flex h-14 items-center gap-6 border-b border-line bg-bg/80 px-4 backdrop-blur">
      {back && (
        <button
          type="button"
          aria-label="Back"
          onClick={() => (location.key !== 'default' ? navigate(-1) : navigate('/'))}
          className="-ml-2 inline-flex size-11 items-center justify-center rounded-full text-fg hover:bg-sunken"
        >
          <Icon name="arrowLeft" />
        </button>
      )}
      <Title className="min-w-0 truncate text-xl font-bold tracking-tight">{title}</Title>
    </div>
  )
}
