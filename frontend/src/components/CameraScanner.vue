<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'

// Camera barcode scanner (phones / laptops). Needs HTTPS or localhost, and the user's permission.
// Uses the browser's BarcodeDetector when it exists (Chrome, Edge, Android); otherwise loads ZXing from a CDN.
// Only book barcodes (EAN-13 starting with 978 / 979) are accepted; other codes keep scanning.
const ZXING = 'https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/+esm'
const isBookCode = (s) => /^97[89]\d{10}$/.test(s)

const emit = defineEmits(['detect', 'close'])
const video = ref(null)
const statusKey = ref('cam.starting')
const failed = ref(false)
let stream = null
let timer = null
let closed = false

const fail = (key) => { statusKey.value = key; failed.value = true }
function stop() {
  closed = true
  clearTimeout(timer)
  stream?.getTracks().forEach((tr) => tr.stop())
}

onMounted(async () => {
  if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) return fail('cam.insecure')
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
  } catch (e) {
    return fail(e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'cam.noCamera' : 'cam.denied')
  }
  if (closed) return stream.getTracks().forEach((tr) => tr.stop())
  video.value.srcObject = stream
  await video.value.play().catch(() => {})
  statusKey.value = 'cam.aim'

  let detect
  if ('BarcodeDetector' in window) {
    const detector = new BarcodeDetector({ formats: ['ean_13'] })
    detect = async () => (await detector.detect(video.value)).map((c) => c.rawValue).find(isBookCode)
  } else {
    try {
      const Z = await import(/* @vite-ignore */ ZXING)
      const reader = new Z.MultiFormatReader()
      reader.setHints(new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13]], [Z.DecodeHintType.TRY_HARDER, true]]))
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      detect = () => {
        const v = video.value
        const w = 640, h = Math.round((v.videoHeight / v.videoWidth) * w) || 480
        canvas.width = w; canvas.height = h; ctx.drawImage(v, 0, 0, w, h)
        try {
          const text = reader.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)))).getText()
          return isBookCode(text) ? text : undefined
        } catch { return undefined } // nothing readable in this frame
      }
    } catch { return fail('cam.libError') }
  }
  const tick = async () => {
    if (closed) return
    try {
      const code = video.value?.readyState >= 2 ? await detect() : undefined
      if (code) { navigator.vibrate?.(80); stop(); emit('detect', code); return }
    } catch { /* try next frame */ }
    timer = setTimeout(tick, 200)
  }
  tick()
})
onBeforeUnmount(stop)
</script>

<template>
  <Modal dark width="max-w-lg" labelledby="cam-title" @close="emit('close')">
    <div class="flex items-center gap-3 px-5 py-4">
      <span class="text-primary"><Icon name="scan" :size="24" /></span>
      <h2 id="cam-title" class="flex-1 text-base font-bold">{{ t('cam.title') }}</h2>
      <button type="button" class="btn !min-h-9 w-9 !px-0" :aria-label="t('action.close')" data-autofocus @click="emit('close')"><Icon name="close" :size="18" /></button>
    </div>
    <div class="relative bg-black">
      <video ref="video" playsinline muted class="aspect-[4/3] w-full object-cover"></video>
      <div class="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <div class="h-1/2 w-4/5 rounded-2xl border-2 border-primary shadow-[0_0_0_9999px_rgba(0,0,0,.45)]"></div>
      </div>
    </div>
    <p role="status" aria-live="polite" class="px-5 py-4 text-sm" :class="failed ? 'font-medium text-danger' : 'text-ink/80'">{{ t(statusKey) }}</p>
  </Modal>
</template>
