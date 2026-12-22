<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { t } from '@/i18n'
import Icon from '@/components/Icon.vue'
import Modal from '@/components/Modal.vue'
import { holdAwake } from '@/stores/idle.js'

// Camera barcode scanner (phones / laptops). Needs HTTPS or localhost, and the user's permission.
// Uses the browser's BarcodeDetector when it exists (Chrome, Edge, Android); otherwise loads ZXing from the local bundle.
const modes = {
  shelf: { formats: ['qr_code'], title: 'cam.shelfTitle', aim: 'cam.shelfAim' },
  book: { formats: ['ean_13'], title: 'cam.bookTitle', aim: 'cam.bookAim' },
  barcode: { formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39'], title: 'cam.title', aim: 'cam.aim' },
  photo: { formats: [], title: 'cp.cameraTitle', aim: 'cp.cameraAim' },
}
// continuous: the camera stays open and emits every new code; the parent shows the results in the default slot
const props = defineProps({ mode: { type: String, default: 'barcode' }, continuous: Boolean })
const { formats, title, aim } = modes[props.mode]
const emit = defineEmits(['detect', 'photo', 'close'])
const video = ref(null)
const statusKey = ref('cam.starting')
const failed = ref(false)
const imageInput = ref(null)
const imageBusy = ref(false)
const imageError = ref('')
const IMAGE_MAX_BYTES = 15 * 1024 * 1024
let stream = null
let timer = null
let closed = false

const fail = (key) => { statusKey.value = key; failed.value = true }
function stop() {
  closed = true
  clearTimeout(timer)
  stream?.getTracks().forEach((tr) => tr.stop())
}

function readCode(value, format) {
  const code = value?.trim()
  if (!code || !formats.includes(format)) return undefined
  if (props.mode === 'book' && !/^97[89]\d{10}$/.test(code)) return undefined
  return code
}

// In continuous mode a code still in front of the camera counts once: it counts again only after it has been out of view
// for a moment (the next copy of the same book, or the same one shown again).
const GONE_MS = 1000
let lastCode = '', lastSeen = 0
const flash = ref(false)
let flashTimer = null
function finish(code) {
  if (closed) return
  if (!props.continuous) {
    stop()
    navigator.vibrate?.(80)
    emit('detect', code)
    return
  }
  const now = Date.now()
  const again = code === lastCode && now - lastSeen < GONE_MS
  lastCode = code
  lastSeen = now
  if (again) return
  navigator.vibrate?.(80)
  flash.value = true
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => { flash.value = false }, 350)
  emit('detect', code)
}

async function nativeScanner() {
  if (!('BarcodeDetector' in window)) return null
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats?.()
    if (supported && !formats.every(format => supported.includes(format))) return null
    const scanner = new window.BarcodeDetector({ formats })
    return async image => (await scanner.detect(image))
      .map(({ rawValue, format }) => readCode(rawValue, format)).find(Boolean)
  } catch { return null }
}

async function imageDecoder() {
  const zxing = await import('@zxing/library')
  const reader = new zxing.MultiFormatReader()
  reader.setHints(new Map([
    [zxing.DecodeHintType.POSSIBLE_FORMATS, formats.map(format => zxing.BarcodeFormat[format.toUpperCase()])],
    [zxing.DecodeHintType.TRY_HARDER, true],
  ]))
  return canvas => {
    try {
      const source = new zxing.HTMLCanvasElementLuminanceSource(canvas)
      const code = reader.decode(new zxing.BinaryBitmap(new zxing.HybridBinarizer(source)))
      return readCode(code.getText(), zxing.BarcodeFormat[code.getBarcodeFormat()]?.toLowerCase())
    } catch { return undefined }
  }
}

async function attachImage(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file || imageBusy.value || closed) return
  if (props.mode === 'photo') {
    stop()
    emit('photo', file)
    return
  }
  imageError.value = ''
  if (file.size > IMAGE_MAX_BYTES) { imageError.value = 'cam.imageSize'; return }
  imageBusy.value = true
  let image
  try {
    image = await createImageBitmap(file)
    if (closed) return
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const scale = Math.min(1, 2000 / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    canvas.width = width
    canvas.height = height
    ctx.drawImage(image, 0, 0, width, height)
    const native = await nativeScanner()
    let code = await native?.(canvas).catch(() => undefined)
    if (!code && !closed) {
      const decode = await imageDecoder()
      code = decode(canvas)
      if (!code) {
        canvas.width = height
        canvas.height = width
        ctx.translate(height, 0)
        ctx.rotate(Math.PI / 2)
        ctx.drawImage(image, 0, 0, width, height)
        code = decode(canvas)
      }
    }
    if (code) finish(code)
    else imageError.value = props.mode === 'shelf' ? 'cam.imageNoQr' : 'cam.imageNoBarcode'
  } catch {
    if (!closed) imageError.value = 'cam.imageInvalid'
  } finally {
    image?.close()
    imageBusy.value = false
  }
}

function capturePhoto() {
  const frame = video.value
  if (!frame?.videoWidth || closed) return
  const canvas = document.createElement('canvas')
  canvas.width = frame.videoWidth
  canvas.height = frame.videoHeight
  canvas.getContext('2d').drawImage(frame, 0, 0)
  canvas.toBlob(blob => {
    if (!blob || closed) return
    stop()
    emit('photo', blob)
  }, 'image/jpeg', 0.9)
}

const releaseAwake = holdAwake() // scanning needs no taps, so the screen saver waits while the camera is open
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
  if (closed) return
  statusKey.value = aim
  if (props.mode === 'photo') return

  let detect = await nativeScanner()
  if (!detect) {
    try {
      const decode = await imageDecoder()
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      detect = frame => {
        const w = 640, h = Math.round((frame.videoHeight / frame.videoWidth) * w) || 480
        canvas.width = w; canvas.height = h; ctx.drawImage(frame, 0, 0, w, h)
        return decode(canvas)
      }
    } catch { stream?.getTracks().forEach(track => track.stop()); return fail('cam.libError') }
  }
  const tick = async () => {
    if (closed) return
    try {
      const code = !imageBusy.value && video.value?.readyState >= 2 ? await detect(video.value) : undefined
      if (closed) return
      if (code && !imageBusy.value) {
        finish(code)
        if (!props.continuous) return
      }
    } catch { /* try next frame */ }
    if (!closed) timer = setTimeout(tick, 200)
  }
  tick()
})
onBeforeUnmount(() => { stop(); clearTimeout(flashTimer); releaseAwake() })
</script>

<template>
  <Modal dark mobile-full width="max-w-lg" labelledby="cam-title" @close="emit('close')">
    <div class="flex shrink-0 items-center gap-3 px-5 py-4 max-sm:px-4 max-sm:pb-3 max-sm:pt-[max(0.75rem,env(safe-area-inset-top))]">
      <span class="text-primary"><Icon name="scan" :size="24" /></span>
      <h2 id="cam-title" class="flex-1 text-base font-bold">{{ t(title) }}</h2>
      <button type="button" class="btn !min-h-9 w-9 !px-0 max-sm:!min-h-11 max-sm:w-11" :aria-label="t('action.close')" data-autofocus @click="emit('close')"><Icon name="close" :size="20" /></button>
    </div>
    <div class="relative overflow-hidden bg-black max-sm:min-h-[38vh] max-sm:flex-1">
      <video ref="video" playsinline muted class="aspect-[4/3] w-full object-cover max-sm:absolute max-sm:inset-0 max-sm:aspect-auto max-sm:h-full"></video>
      <div class="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
        <div class="rounded-2xl border-2 shadow-[0_0_0_9999px_rgba(0,0,0,.45)] transition-colors duration-150"
          :class="[flash ? 'border-success bg-success/25' : 'border-primary', mode === 'photo' ? 'aspect-[5/7] h-[82%]' : mode === 'shelf' ? 'aspect-square w-[56%]' : 'h-[42%] max-h-40 w-4/5']"></div>
      </div>
    </div>
    <div class="shrink-0 space-y-2 px-5 py-4 max-sm:max-h-[52vh] max-sm:overflow-y-auto max-sm:px-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <p role="status" class="min-w-0 flex-1 text-sm" :class="failed ? 'font-medium text-danger' : 'text-ink/80'">{{ t(imageBusy ? 'cam.readingImage' : statusKey) }}</p>
        <button v-if="mode === 'photo'" type="button" class="btn btn-primary shrink-0" :disabled="statusKey !== aim" @click="capturePhoto">
          <Icon name="camera" :size="16" />{{ t('cp.capturePhoto') }}
        </button>
        <button type="button" class="btn shrink-0 gap-2" :disabled="imageBusy" @click="imageInput?.click()">
          <Icon name="upload" :size="16" />{{ t('cam.attachImage') }}
        </button>
        <input ref="imageInput" type="file" accept="image/*" class="hidden" @change="attachImage">
      </div>
      <p v-if="imageError" role="alert" class="text-sm font-medium text-danger">{{ t(imageError) }}</p>
      <slot />
    </div>
  </Modal>
</template>
