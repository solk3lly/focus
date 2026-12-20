import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, Minus, Plus, RotateCcw } from 'lucide-react'
const palettes = {
  Ocean: ['#3267ee', '#20c6ef', '#3759ed'],
  Aurora: ['#7845ed', '#ed5cab', '#38bdf8'],
  Mint: ['#04866d', '#3adfa5'],
  Sunset: ['#e04867', '#ffb446', '#ed679c'],
  Midnight: ['#4130ad', '#8274ff', '#3e75de'],
}
export const defaults = {
  style: 'Flow',
  colors: palettes.Ocean,
  speed: 1,
  direction: 'normal',
  height: 8,
  radius: 99,
  segments: 20,
  amplitude: 5,
  wavelength: 32,
  reduced: false,
  percent: true,
  eta: true,
  rate: true,
  file: true,
}
const styles = ['Classic', 'Flow', 'Stripes', 'Segments', 'Wave']
export function Progress({
  prefs = {},
  value,
  paused,
  style,
  label = 'Progres membuka folder',
  sample = false,
}) {
  const p = { ...defaults, ...prefs },
    kind = style || p.style,
    c = p.colors
  const percent = Math.max(0, Math.min(100, value ?? 38))
  const stripe = kind === 'Stripes',
    wave = kind === 'Wave'
  const h = paused ? 0 : p.amplitude
  const path = 'M0 10 Q 12.5 ' + (10 - 2 * h) + ' 25 10 T 50 10 T 75 10 T 100 10'
  const image = wave
    ? 'url("data:image/svg+xml,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          p.wavelength * 2 +
          '" height="20" viewBox="0 0 100 20" preserveAspectRatio="none"><path d="' +
          path +
          '" stroke="' +
          c[0] +
          '" stroke-width="' +
          Math.max(2, p.height / 2) +
          '" fill="none"/></svg>',
      ) +
      '")'
    : undefined
  return (
    <div
      className={
        'meter ' + kind + (paused || p.reduced ? ' still' : '') + (value == null ? ' pendingMeter' : '')
      }
      role={sample ? undefined : 'progressbar'}
      aria-label={sample ? undefined : label}
      aria-valuenow={sample || value == null ? undefined : Math.floor(percent)}
      style={{
        '--tone': c[0],
        '--fill': 'linear-gradient(100deg,' + [...c, c[0]].join(',') + ')',
        '--thick': p.height + 'px',
        '--curve': p.radius + 'px',
        '--slices': p.segments,
        '--wave': image,
        '--waveSize': p.wavelength * 2 + 'px',
        '--tempo': (stripe ? 0.45 + percent / 105 : wave ? 1.6 : 3.2) / p.speed + 's',
        '--direction': p.direction,
      }}
    >
      <div style={{ width: percent + '%' }} />
    </div>
  )
}
function StyleOptions({ prefs, patch }) {
  const p = { ...defaults, ...prefs }
  const choose = (name, key, options) => (
    <label>
      {name}
      <select
        value={p[key]}
        onChange={(e) => patch({ [key]: typeof p[key] === 'number' ? +e.target.value : e.target.value })}
      >
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  )
  const range = (name, key, min, max) => (
    <label>
      {name}
      <span>
        <input
          type="range"
          min={min}
          max={max}
          value={p[key]}
          onChange={(e) => patch({ [key]: +e.target.value })}
        />
        {p[key]} px
      </span>
    </label>
  )
  const flow = p.style === 'Flow'
  return (
    <>
      <div className="livePreview">
        <div className="flexLine">
          <strong>Open Folder · Preview</strong>
          {p.percent && <b>68%</b>}
        </div>
        <Progress prefs={p} value={68} sample />
        <small>
          {[p.file && 'Inbox/Ideas.md', p.rate && '120 files/s', p.eta && '4 s left']
            .filter(Boolean)
            .join('  ·  ')}
        </small>
      </div>
      <h3>Progress style</h3>
      <div className="styleGrid">
        {styles.map((style) => (
          <button
            type="button"
            key={style}
            aria-pressed={style === p.style}
            onClick={() => patch({ style })}
          >
            <Progress prefs={{ ...p, height: 6 }} value={74} style={style} sample />
            <span>{style}</span>
          </button>
        ))}
      </div>
      <h3>Color palette</h3>
      <div className="paletteGrid">
        {Object.entries(palettes).map(([name, colors]) => (
          <button
            type="button"
            key={name}
            onClick={() => patch({ colors })}
            aria-pressed={colors.join() === p.colors.join()}
          >
            <span style={{ background: 'linear-gradient(115deg,' + colors.join(',') + ')' }}>
              {colors.join() === p.colors.join() && <Check />}
            </span>
            {name}
          </button>
        ))}
      </div>
      <div className="swatches">
        {p.colors.slice(0, flow ? 4 : 1).map((color, i) => {
          function change(value) {
            if (/^#[a-f0-9]{6}$/i.test(value))
              patch({ colors: p.colors.map((v, j) => (j === i ? value : v)) })
          }
          return (
            <div key={i}>
              <input
                type="color"
                aria-label={'Color ' + (i + 1)}
                value={color}
                onChange={(e) => change(e.target.value)}
              />
              <input
                key={color}
                type="text"
                defaultValue={color}
                aria-label={'Hex color ' + (i + 1)}
                maxLength={7}
                onBlur={(e) => {
                  change(e.target.value)
                  e.target.value = color
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.target.blur()
                }}
              />
            </div>
          )
        })}
        {flow && p.colors.length < 4 && (
          <button
            type="button"
            aria-label="Add color"
            onClick={() => patch({ colors: [...p.colors, '#ad64ff'] })}
          >
            <Plus />
          </button>
        )}
        {flow && p.colors.length > 2 && (
          <button
            type="button"
            aria-label="Remove color"
            onClick={() => patch({ colors: p.colors.slice(0, -1) })}
          >
            <Minus />
          </button>
        )}
      </div>
      <div className="controls">
        {range('Thickness', 'height', 4, 12)}
        {p.style !== 'Wave' &&
          choose('Corners', 'radius', [
            [0, 'Square'],
            [3, 'Rounded'],
            [99, 'Pill'],
          ])}
        {p.style === 'Segments' &&
          choose('Segments', 'segments', [
            [10, 10],
            [20, 20],
            [40, 40],
          ])}
        {p.style === 'Wave' && (
          <>
            {range('Amplitude', 'amplitude', 1, 8)}
            {range('Wavelength', 'wavelength', 14, 55)}
          </>
        )}
        {['Wave', 'Flow', 'Stripes'].includes(p.style) && (
          <>
            {choose('Motion', 'direction', [
              ['normal', 'Left'],
              ['reverse', 'Right'],
              ['alternate', 'Alternate'],
            ])}
            {choose(
              'Speed',
              'speed',
              [0.5, 1, 1.5, 2].map((n) => [n, n + '×']),
            )}
          </>
        )}
      </div>
      <div className="prefChecks">
        {[
          ['percent', 'Percentage'],
          ['eta', 'Time remaining'],
          ['rate', 'Files per second'],
          ['file', 'Current item'],
          ['reduced', 'Reduce motion'],
        ].map(([key, name]) => (
          <label key={key}>
            <input type="checkbox" checked={p[key]} onChange={() => patch({ [key]: !p[key] })} />
            {name}
          </label>
        ))}
      </div>
      <button type="button" className="link" onClick={() => patch(defaults)}>
        <RotateCcw />
        Reset progress style
      </button>
    </>
  )
}

function Preferences({ initial, save }) {
  const [prefs, set] = useState(initial)
  return (
    <StyleOptions
      prefs={prefs}
      patch={(delta) => {
        const next = { ...prefs, ...delta }
        set(next)
        save(next)
      }}
    />
  )
}
export function mountProgress(element, initial, save) {
  const root = createRoot(element)
  root.render(<Preferences initial={initial} save={save} />)
  return () => root.unmount()
}
