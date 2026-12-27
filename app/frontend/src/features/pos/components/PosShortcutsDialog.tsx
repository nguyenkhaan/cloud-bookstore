import { Fragment } from 'react'
import { Dialog } from '@/components/common'
import { POS_SHORTCUTS } from '../hooks/pos-shortcuts'

export function PosShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Phím tắt ở quầy" size="sm" onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
        {POS_SHORTCUTS.map((shortcut) => (
          <Fragment key={shortcut.key}>
            <dt><kbd className="inline-flex min-w-9 justify-center rounded-md border border-slate-300 bg-slate-50 px-2 py-0.5 font-mono text-xs font-semibold text-slate-800">{shortcut.key}</kbd></dt>
            <dd className="text-slate-700">{shortcut.label}</dd>
          </Fragment>
        ))}
      </dl>
    </Dialog>
  )
}
