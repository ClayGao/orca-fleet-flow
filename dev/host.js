const normal = (path) => new URL(path, 'file:///').pathname.normalize('NFC').toLowerCase()

export function entryOf(manifest, opened) {
  const { panels, customEditors } = manifest.contributes
  return (opened === 'editor' ? customEditors : panels)[0].entry
}

export function surfaceOf(manifest, entry) {
  return manifest.contributes.customEditors.some((e) => normal(e.entry) === normal(entry)) ? 'editor' : 'panel'
}

export function withDocument(orca, manifest, opened) {
  if (surfaceOf(manifest, entryOf(manifest, opened)) !== 'editor') return orca
  const sent = opened === 'editor' ? Promise.resolve({ kind: 'text', text: '{}', version: 1 }) : new Promise(() => {})
  return { ...orca, document: { get: () => sent } }
}

export function scriptOf(html) {
  return /<script type="module" src="\.\/([^"]+)"><\/script>/.exec(html)[1]
}
