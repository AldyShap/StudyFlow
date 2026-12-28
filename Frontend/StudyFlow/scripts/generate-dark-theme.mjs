import fs from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'

const root = path.resolve('src')
const files = ['index.css', ...fs.readdirSync(path.join(root, 'features')).flatMap((dir) => {
  const folder = path.join(root, 'features', dir)
  if (!fs.statSync(folder).isDirectory() || ['graph', 'notes'].includes(dir)) return []
  return fs.readdirSync(folder).filter((name) => name.endsWith('.css')).map((name) => 'features/' + dir + '/' + name)
}), 'styles/redesign.css']
const output = postcss.root()
const colorPattern = /#[\da-fA-F]{8}\b|#[\da-fA-F]{6}\b|#[\da-fA-F]{3}\b|rgba?\([^)]*\)/g

function parseColor(value) {
  if (value[0] === '#') {
    let hex = value.slice(1)
    if (hex.length === 3) hex = [...hex].map((x) => x + x).join('')
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1)
  }
  const parts = value.match(/[\d.]+%?/g)
  if (!parts || parts.length < 3) return null
  return parts.slice(0, 3).map((v) => v.endsWith('%') ? parseFloat(v) * 2.55 : +v)
    .concat(parts[3] ? parseFloat(parts[3]) / (parts[3].endsWith('%') ? 100 : 1) : 1)
}

function adapt(value, prop) {
  const rgba = parseColor(value)
  if (!rgba) return value
  const [r, g, b, alpha] = rgba
  const max = Math.max(r, g, b), min = Math.min(r, g, b)
  const light = (r * .2126 + g * .7152 + b * .0722) / 255
  let rgb = [r, g, b]
  if (/^(background|background-color|background-image)$/.test(prop)) {
    if (light > .66 && max - min < 85) rgb = light > .94 ? [34, 37, 50] : [44, 48, 64]
    else if (light > .72) rgb = rgb.map((v, i) => v * .23 + [24, 27, 40][i])
    else if (light < .23 && alpha === 1) rgb = [27, 30, 42]
    else return value
  } else if (/^(color|fill|stroke)$/.test(prop)) {
    if (light < .62) rgb = max - min < 45 ? [180, 185, 205] : rgb.map((v) => v * .55 + 255 * .45)
    else return value
  } else if (/border|outline/.test(prop)) {
    if (light > .62) rgb = [65, 70, 89]
    else return value
  } else return value
  return 'rgb(' + rgb.map((v) => Math.round(v)).join(' ') + ' / ' + alpha + ')'
}

for (const file of files) {
  const source = postcss.parse(fs.readFileSync(path.join(root, file), 'utf8'))
  const walk = (container, destination) => {
    for (const item of container.nodes ?? []) {
      if (item.type === 'atrule' && ['media', 'supports'].includes(item.name)) {
        const group = postcss.atRule({ name: item.name, params: item.params })
        walk(item, group)
        if (group.nodes?.length) destination.append(group)
      } else if (item.type === 'rule' && !item.selector.includes(':root')) {
        const declarations = []
        for (const decl of item.nodes ?? []) {
          if (decl.type !== 'decl') continue
          const next = decl.value.replace(colorPattern, (value) => adapt(value, decl.prop))
          if (next !== decl.value) declarations.push({ prop: decl.prop, value: next, important: decl.important })
        }
        if (!declarations.length) continue
        const selectors = item.selectors.map((selector) => selector === 'body'
          ? ':where([data-theme="dark"]) body' : ':where([data-theme="dark"]) ' + selector)
        const rule = postcss.rule({ selector: selectors.join(', ') })
        declarations.forEach((decl) => rule.append(postcss.decl(decl)))
        destination.append(rule)
      }
    }
  }
  walk(source, output)
}
const sharedControls = `
/* Shared controls */
.theme-select { max-width: 8rem; padding: .45rem .55rem; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-text); font-size: .8rem; }
.primary-button { color: #fff; }
:root[data-theme="dark"] .primary-button { background: #6252c8; }
:root[data-theme="dark"] .primary-button:hover:not(:disabled) { background: #715fd8; }
`
fs.writeFileSync(path.join(root, 'styles/dark.css'), '/* Dark palette adaptations for existing page styles. */\n' + output.toString() + sharedControls)
