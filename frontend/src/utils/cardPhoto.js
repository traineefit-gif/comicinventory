export async function prepareCardPhoto(file) {
  if (file.size > 15 * 1024 * 1024) throw new Error('cam.imageSize')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const resize = (limit, quality) => {
      const scale = Math.min(1, limit / Math.max(image.width, image.height))
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL('image/jpeg', quality).split(',')[1]
    }
    const data = resize(1400, 0.8)
    if (!data || data.length > 800_000) throw new Error('cp.photoLarge')
    const thumbnail = resize(560, 0.65)
    return { data, stored: thumbnail?.length <= 120_000 ? thumbnail : null }
  } finally {
    image.close()
  }
}
