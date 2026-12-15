import { downloadFile, shelfQrLabel } from './shelfQr.js'

const mm = value => value * 72 / 25.4
const columns = 3
const labelsPerPage = 12

export async function downloadShelfQrPdf(codes) {
  const { PDFDocument, PageSizes, grayscale } = await import('pdf-lib')
  const pdf = await PDFDocument.create()
  pdf.setTitle('Shelf QR labels')
  let page
  for (const [index, code] of codes.entries()) {
    const slot = index % labelsPerPage
    if (slot === 0) page = pdf.addPage(PageSizes.A4)
    const x = mm(12 + (slot % columns) * 64)
    const y = page.getHeight() - mm(16 + Math.floor(slot / columns) * 66 + 61)
    page.drawRectangle({ x, y, width: mm(58), height: mm(61), borderWidth: 0.5, borderColor: grayscale(0.78) })
    const label = await pdf.embedPng(await shelfQrLabel(code))
    const width = mm(48)
    const height = width * label.height / label.width
    page.drawImage(label, { x: x + mm(5), y: y + (mm(61) - height) / 2, width, height })
  }
  const data = await pdf.save()
  const url = URL.createObjectURL(new Blob([data], { type: 'application/pdf' }))
  try {
    downloadFile(url, 'shelf-qr-a4.pdf')
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}
