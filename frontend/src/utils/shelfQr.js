export async function shelfQrMatrix(code, size) {
  const { QRCodeWriter, BarcodeFormat } = await import('@zxing/library')
  return new QRCodeWriter().encode('SHELF:' + code, BarcodeFormat.QR_CODE, size, size, null)
}

export async function shelfQrLabel(code) {
  const size = 480
  const matrix = await shelfQrMatrix(code, size)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size + 64
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix.get(x, y)) ctx.fillRect(x, y, 1, 1)
    }
  }
  ctx.font = 'bold 32px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(code, size / 2, size + 21, size - 40)

  return canvas.toDataURL('image/png')
}

export function downloadFile(url, filename) {
  const link = document.createElement('a')
  link.download = filename
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
}

export async function downloadShelfQr(code) {
  const filename = 'shelf-' + code.replace(/[^\p{L}\p{N}_-]+/gu, '-') + '.png'
  downloadFile(await shelfQrLabel(code), filename)
}
