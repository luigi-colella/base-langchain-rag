import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Turns the recording of record.demo.ts into the files of the README (demo/README.md):
//   demo.mp4  1280x720 H.264, the app above an 80-pixel band that shows the captions;
//   demo.gif  the Question and its citation, for the top of the README.
// Usage: node demo/render.ts [recording folder]. Needs ffmpeg with libx264 and fontconfig;
// DEMO_FONT is a fontconfig pattern for the captions.

interface Caption {
  text: string
  start: number
  end: number
}

const folder = process.argv[2] ?? 'test-results/demo/record.demo.ts-demo'
const font = process.env['DEMO_FONT'] ?? 'sans-serif:bold'
const BAND = '0x0f141a'
/** The GIF runs from the start of the first caption to the start of the second. */
const GIF_FROM = 'Ask a question'
const GIF_TO = 'Follow-up questions'

const captions = JSON.parse(readFileSync(join(folder, 'captions.json'), 'utf8')) as Caption[]
const video = join(folder, 'video.webm')
const work = mkdtempSync(join(tmpdir(), 'demo-render-'))

function ffmpeg(...args: string[]): void {
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: 'inherit' })
}

function startOf(prefix: string): number {
  const caption = captions.find((each) => each.text.startsWith(prefix))
  if (caption === undefined) {
    throw new Error(`No caption starts with "${prefix}"`)
  }
  return caption.start
}

/** One drawtext filter per caption, each fading in and out; the texts are read from files. */
const drawCaptions = captions.map((caption, index) => {
  const file = join(work, `caption-${String(index)}.txt`)
  writeFileSync(file, caption.text)
  const { start, end } = caption
  const fade = `min(1\\,min((t-${String(start)})/0.25\\,(${String(end)}-t)/0.25))`
  return [
    `drawtext=textfile='${file}'`,
    `font='${font.replaceAll(':', '\\:')}'`,
    'fontsize=26',
    'fontcolor=white',
    'x=(w-text_w)/2',
    'y=640+(80-text_h)/2',
    `alpha='${fade}'`,
    `enable='between(t\\,${String(start)}\\,${String(end)})'`,
  ].join(':')
})

try {
  const mp4 = join(folder, 'demo.mp4')
  ffmpeg(
    '-i', video,
    '-vf', [`pad=1280:720:0:0:color=${BAND}`, ...drawCaptions].join(','),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '20', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-an', mp4,
  )

  const from = startOf(GIF_FROM)
  const to = startOf(GIF_TO)
  const palette = join(work, 'palette.png')
  const gifFilter = 'fps=10,scale=960:-1:flags=lanczos'
  const clip = ['-ss', String(from), '-t', String(to - from), '-i', mp4]
  ffmpeg(...clip, '-vf', `${gifFilter},palettegen=stats_mode=diff`, palette)
  ffmpeg(...clip, '-i', palette, '-lavfi', `${gifFilter}[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4`, join(folder, 'demo.gif'))
  console.log(`Written: ${mp4}, ${join(folder, 'demo.gif')}`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
