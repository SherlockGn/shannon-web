
const SIZE = 32

const MOST = 9

export function badgeIcon(count: number): string | null {
    if (count <= 0) return null

    const canvas = document.createElement('canvas')
    canvas.width = SIZE
    canvas.height = SIZE
    const context = canvas.getContext('2d')
    if (!context) return null

    const middle = SIZE / 2
    const radius = middle - 1

    context.beginPath()
    context.arc(middle, middle, radius, 0, Math.PI * 2)
    context.fillStyle = '#141414'
    context.fill()

    const label = count > MOST ? `${MOST}+` : String(count)

    context.fillStyle = '#ffffff'
    context.font = `700 ${label.length > 1 ? 18 : 23}px "Segoe UI", system-ui, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(label, middle, middle + 1)

    return canvas.toDataURL('image/png')
}
