import { useEffect, useState } from 'react'
import { ArrowUp, ArrowDown, RotateCw, Trash2 } from 'lucide-react'

export interface PhotoPage {
  file: File
  turns: number
}

// Safari and Chromium apply the camera's EXIF orientation during image decode.
// Re-encode on white paper, stripping camera metadata before upload.
export async function paperPhoto({ file, turns }: PhotoPage) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    try {
      await image.decode()
    } catch {
      throw Error('Cannot read ' + file.name + '. Export as JPEG or PNG and try again.')
    }
    const scale = Math.min(1, 3300 / Math.max(image.naturalWidth, image.naturalHeight))
    const w = Math.round(image.naturalWidth * scale),
      h = Math.round(image.naturalHeight * scale)
    const canvas = document.createElement('canvas')
    canvas.width = turns % 2 ? h : w
    canvas.height = turns % 2 ? w : h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Cannot prepare this image. Try fewer pages.')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.translate(canvas.width / 2, canvas.height / 2)
    ctx.rotate((turns * Math.PI) / 2)
    ctx.drawImage(image, -w / 2, -h / 2, w, h)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.94)
    )
    canvas.width = canvas.height = 0
    if (!blob) throw Error('Could not prepare ' + file.name)
    return new File([blob], 'page.jpg', { type: 'image/jpeg' })
  } finally {
    URL.revokeObjectURL(url)
  }
}

function Thumbnail({ page }: { page: PhotoPage }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    const url = URL.createObjectURL(page.file)
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [page.file])
  return (
    <img
      src={src || undefined}
      alt="Page preview"
      style={{ transform: 'rotate(' + 90 * page.turns + 'deg)' }}
      className="w-16 h-16 object-contain"
    />
  )
}

export function PhotoPages({
  pages,
  change,
  disabled
}: {
  pages: PhotoPage[]
  change: (p: PhotoPage[]) => void
  disabled: boolean
}) {
  const move = (i: number, d: number) => {
    const next = pages.slice()
    next.splice(i + d, 0, ...next.splice(i, 1))
    change(next)
  }
  return (
    <fieldset disabled={disabled} className="space-y-2">
      {pages.map((page, i) => (
        <div key={i} className="flex items-center gap-1 border-b border-border py-2">
          <Thumbnail page={page} />
          <div className="min-w-0 flex-1">
            <strong className="text-sm">Page {i + 1}</strong>
            <p className="truncate text-xs text-muted">{page.file.name}</p>
          </div>
          <button
            aria-label={'Move page ' + (i + 1) + ' up'}
            className="p-3 disabled:opacity-30"
            disabled={!i}
            onClick={() => move(i, -1)}
          >
            <ArrowUp size={18} />
          </button>
          <button
            aria-label={'Move page ' + (i + 1) + ' down'}
            className="p-3 disabled:opacity-30"
            disabled={i === pages.length - 1}
            onClick={() => move(i, 1)}
          >
            <ArrowDown size={18} />
          </button>
          <button
            aria-label={'Rotate page ' + (i + 1)}
            className="p-3"
            onClick={() =>
              change(pages.map((p, n) => (n === i ? { ...p, turns: (p.turns + 1) % 4 } : p)))
            }
          >
            <RotateCw size={18} />
          </button>
          <button
            aria-label={'Remove page ' + (i + 1)}
            className="p-3"
            onClick={() => change(pages.filter((_, n) => n !== i))}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
    </fieldset>
  )
}
