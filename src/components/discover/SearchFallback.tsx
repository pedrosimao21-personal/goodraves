'use client'

import SearchForm from './SearchForm'
import { StartPrompt } from './SearchStates'

const ignore = () => undefined

/**
 * The search as it stands in the page's HTML until SearchSection takes over in the browser (it needs
 * the address's ?q=). Inert, so nothing typed into it gets lost in the swap.
 */
export default function SearchFallback() {
  return (
    <div inert>
      <SearchForm value="" onChange={ignore} onSubmit={ignore} isLoading={false} />
      <StartPrompt />
    </div>
  )
}
