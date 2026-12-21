import { useState } from 'react'
import { rankQuickOpen } from './commands.mjs'
import { fileOption, Picker, Options } from './command-palette.jsx'

export function QuickOpen({ files, docs, recentPaths, openPaths, pins, onOpen, onClose }) {
  const [query, set] = useState('')
  const items = rankQuickOpen(files, docs, { query, recentPaths, openPaths, pins }).map(fileOption)
  return (
    <Picker label="Quick Open" onClose={onClose}>
      <input
        type="search"
        placeholder="Find a file by name, heading, tag or folder"
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      <Options label="Files" key={query} items={items} onSelect={(c) => onOpen(c.id)} onDismiss={onClose} />
    </Picker>
  )
}
