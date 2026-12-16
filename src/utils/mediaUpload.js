import imageCompression from 'browser-image-compression'
import { supabase } from '../services/supabase'

export const TEMP_STORAGE_BUCKET = 'produtos'
export const IMPORT_BACKUP_BUCKET = 'importacoes-backup'
export const TEMP_STORAGE_PREFIX = 'bento-temp'
export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024
export const MAX_POST_OPTIMIZE_IMAGE_BYTES = 12 * 1024 * 1024
export const MAX_DOCUMENT_PDF_BYTES = 15 * 1024 * 1024
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_FILE_BYTES = 50 * 1024 * 1024

const DOCUMENT_EXT_RE = /\.(pdf|xml|csv|tsv|json|ndjson|sql|txt)$/i
const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|bmp|gif)$/i

export const IMAGE_OPTIMIZATION_PROFILES = {
  produto: {
    maxWidthOrHeight: 1600,
    maxSizeMB: 0.55,
    initialQuality: 0.85,
    fileType: 'image/jpeg',
  },
  documento: {
    maxWidthOrHeight: 1800,
    maxSizeMB: 0.75,
    initialQuality: 0.86,
    fileType: 'image/jpeg',
  },
  miniatura: {
    maxWidthOrHeight: 900,
    maxSizeMB: 0.22,
    initialQuality: 0.82,
    fileType: 'image/jpeg',
  },
}

export function generateSafeId() {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID()
    }
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      const bytes = new Uint8Array(16)
      globalThis.crypto.getRandomValues(bytes)
      bytes[6] = (bytes[6] & 0x0f) | 0x40
      bytes[8] = (bytes[8] & 0x3f) | 0x80
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    }
  } catch {
    // fallback abaixo
  }
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

export async function readFileAsArrayBuffer(file) {
  if (!file) throw new Error('Arquivo inválido para leitura.')
  if (typeof file.arrayBuffer === 'function') {
    return file.arrayBuffer()
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Não foi possível ler os bytes do arquivo selecionado.'))
    reader.readAsArrayBuffer(file)
  })
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

export function sha256HexPureJs(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer)
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000)
  const bitLenLo = (bytes.length * 8) >>> 0

  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const view = new DataView(padded.buffer)
  view.setUint32(paddedLen - 8, bitLenHi, false)
  view.setUint32(paddedLen - 4, bitLenLo, false)

  let h0 = 0x6a09e667
  let h1 = 0xbb67ae85
  let h2 = 0x3c6ef372
  let h3 = 0xa54ff53a
  let h4 = 0x510e527f
  let h5 = 0x9b05688c
  let h6 = 0x1f83d9ab
  let h7 = 0x5be0cd19

  const w = new Uint32Array(64)
  const rotr = (x, n) => (x >>> n) | (x << (32 - n))

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false)
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4
    let f = h5
    let g = h6
    let h = h7

    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ ((~e) & g)
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0

      h = g
      g = f
      f = e
      e = (d + temp1) >>> 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) >>> 0
    }

    h0 = (h0 + a) >>> 0
    h1 = (h1 + b) >>> 0
    h2 = (h2 + c) >>> 0
    h3 = (h3 + d) >>> 0
    h4 = (h4 + e) >>> 0
    h5 = (h5 + f) >>> 0
    h6 = (h6 + g) >>> 0
    h7 = (h7 + h) >>> 0
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((val) => (val >>> 0).toString(16).padStart(8, '0'))
    .join('')
}

export function sanitizeFileName(name, fallbackExt = 'jpg') {
  const raw = String(name || '').trim()
  const lastDot = raw.lastIndexOf('.')
  const baseRaw = lastDot > 0 ? raw.slice(0, lastDot) : raw
  const extRaw = lastDot > 0 ? raw.slice(lastDot + 1) : fallbackExt

  const cleanBase = baseRaw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'arquivo'

  const cleanExt = extRaw
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8) || fallbackExt

  return `${cleanBase}.${cleanExt}`
}

export function getSafeExtension(file, fallback = 'jpg') {
  const mime = String(file?.type || '').toLowerCase()
  if (mime === 'application/pdf') return 'pdf'
  if (mime === 'image/jpeg') return 'jpg'
  if (mime === 'image/png') return 'png'
  if (mime === 'image/webp') return 'webp'

  const name = String(file?.name || '')
  const parts = name.split('.')
  if (parts.length > 1) {
    const ext = parts[parts.length - 1].toLowerCase().replace(/[^a-z0-9]/g, '')
    if (ext) return ext
  }
  return fallback
}

export function formatFileSize(bytes) {
  const num = Number(bytes || 0)
  if (!Number.isFinite(num) || num <= 0) return '0 KB'
  if (num < 1024 * 1024) {
    return `${Math.max(1, Math.round(num / 1024))} KB`
  }
  return `${(num / (1024 * 1024)).toFixed(1)} MB`
}

async function compressImageCanvasFallback(file, preset) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Falha ao decodificar imagem no canvas.'))
      el.src = objectUrl
    })
    const maxDim = preset?.maxWidthOrHeight || 1600
    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
    const width = Math.max(1, Math.round((img.width || 1) * scale))
    const height = Math.max(1, Math.round((img.height || 1) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, width, height)
    const blob = await new Promise((resolve) => {
      canvas.toBlob((b) => resolve(b), 'image/jpeg', preset?.initialQuality || 0.85)
    })
    return blob && blob.size > 0 ? blob : null
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

export async function optimizeImageForUpload(file, { profile = 'produto' } = {}) {
  if (!file) {
    throw new Error('Nenhuma imagem selecionada.')
  }
  const lowerName = String(file.name || '').toLowerCase()
  if (DOCUMENT_EXT_RE.test(lowerName) || String(file.type || '').toLowerCase() === 'application/pdf') {
    throw new Error('Documentos (PDF, XML, CSV, JSON, SQL) não devem ser convertidos como imagem.')
  }

  const mime = String(file.type || '').toLowerCase()
  const isImageByExt = IMAGE_EXT_RE.test(lowerName)
  if (!mime.startsWith('image/') && !isImageByExt) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG, WEBP ou HEIC).')
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('A imagem excede o limite de 25 MB. Escolha uma foto menor.')
  }

  const preset = IMAGE_OPTIMIZATION_PROFILES[profile] || IMAGE_OPTIMIZATION_PROFILES.produto
  const originalSize = Number(file.size || 0)

  let optimizedBlob = file
  try {
    // useWebWorker: false evita travamentos silenciosos em Safari iOS e PWAs com Service Worker
    const compressed = await imageCompression(file, {
      maxSizeMB: preset.maxSizeMB,
      maxWidthOrHeight: preset.maxWidthOrHeight,
      initialQuality: preset.initialQuality,
      useWebWorker: false,
      preserveExif: false,
      fileType: preset.fileType,
    })

    if (compressed && compressed.size > 0) {
      const keepOriginal = file.type === 'image/jpeg'
        && file.size <= preset.maxSizeMB * 1024 * 1024
        && compressed.size > file.size
      optimizedBlob = keepOriginal ? file : compressed
    }
  } catch {
    const canvasBlob = await compressImageCanvasFallback(file, preset)
    if (canvasBlob && canvasBlob.size > 0) {
      optimizedBlob = canvasBlob
    } else if (originalSize > MAX_POST_OPTIMIZE_IMAGE_BYTES) {
      throw new Error('A foto é muito grande e este navegador não conseguiu redimensioná-la. Tire a foto em menor resolução.')
    } else {
      optimizedBlob = file
    }
  }

  const finalExt = optimizedBlob.type === 'image/png'
    ? 'png'
    : optimizedBlob.type === 'image/webp'
      ? 'webp'
      : 'jpg'
  const safeName = sanitizeFileName(file.name || 'produto.jpg', finalExt)
  const finalName = finalExt === 'jpg' && !safeName.endsWith('.jpg')
    ? `${safeName.replace(/\.[^.]+$/, '')}.jpg`
    : safeName

  const finalFile = optimizedBlob instanceof File && optimizedBlob.name === finalName
    ? optimizedBlob
    : new File([optimizedBlob], finalName, {
      type: optimizedBlob.type || 'image/jpeg',
      lastModified: Date.now(),
    })

  return {
    file: finalFile,
    originalSize,
    compressedSize: Number(finalFile.size || originalSize),
    mimeType: finalFile.type || 'image/jpeg',
    fileName: finalFile.name,
  }
}

export async function prepareDocumentForUpload(file) {
  if (!file) {
    throw new Error('Nenhum arquivo selecionado.')
  }
  const lowerName = String(file.name || '').toLowerCase()
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf')

  if (isPdf) {
    if (file.size > MAX_DOCUMENT_PDF_BYTES) {
      throw new Error(`O PDF "${file.name}" excede o limite de 15 MB.`)
    }
    return {
      file,
      isPdf: true,
      originalSize: Number(file.size || 0),
      compressedSize: Number(file.size || 0),
      mimeType: 'application/pdf',
      fileName: sanitizeFileName(file.name, 'pdf'),
    }
  }

  const isImage = String(file.type || '').startsWith('image/') || IMAGE_EXT_RE.test(lowerName)
  if (!isImage) {
    throw new Error(`O arquivo "${file.name}" não é uma imagem ou PDF compatível.`)
  }

  const optimized = await optimizeImageForUpload(file, { profile: 'documento' })
  return {
    ...optimized,
    isPdf: false,
  }
}

export async function uploadTempMediaToStorage({
  file,
  lojaId,
  userId,
  profile = 'produto',
  alreadyOptimized = false,
}) {
  if (!file || !lojaId || !userId) {
    throw new Error('Sessão ou arquivo inválido para envio ao Storage.')
  }

  const lowerName = String(file.name || '').toLowerCase()
  const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf')
  const isDoc = isPdf || DOCUMENT_EXT_RE.test(lowerName)

  let finalFile = file
  const originalSize = Number(file.size || 0)

  if (!isDoc && !alreadyOptimized) {
    const optimized = await optimizeImageForUpload(file, { profile })
    finalFile = optimized.file
  } else if (isPdf && file.size > MAX_DOCUMENT_PDF_BYTES) {
    throw new Error('O PDF selecionado excede o limite de 15 MB.')
  }

  const ext = isPdf ? 'pdf' : getSafeExtension(finalFile, 'jpg')
  const storagePath = `${TEMP_STORAGE_PREFIX}/${lojaId}/${userId}/${generateSafeId()}.${ext}`
  const contentType = finalFile.type || (isPdf ? 'application/pdf' : 'image/jpeg')

  const { error } = await supabase.storage
    .from(TEMP_STORAGE_BUCKET)
    .upload(storagePath, finalFile, {
      upsert: false,
      cacheControl: '3600',
      contentType,
    })

  if (error) {
    throw new Error(`Falha ao enviar arquivo ao Storage (${TEMP_STORAGE_BUCKET}): ${error.message}`)
  }

  const { data: pub } = supabase.storage.from(TEMP_STORAGE_BUCKET).getPublicUrl(storagePath)
  return {
    storage_bucket: TEMP_STORAGE_BUCKET,
    storage_path: storagePath,
    preview_url: pub?.publicUrl || '',
    mime_type: contentType,
    file_name: sanitizeFileName(finalFile.name, ext),
    size_bytes: Number(finalFile.size || 0),
    original_size_bytes: originalSize,
  }
}

export async function uploadTempAudioToStorage({ blob, lojaId, userId }) {
  if (!blob || !lojaId || !userId) {
    throw new Error('Áudio ou sessão inválida para envio ao Storage.')
  }
  if (Number(blob.size || 0) <= 0) {
    throw new Error('O áudio gravado está vazio. Tente falar novamente.')
  }
  if (Number(blob.size || 0) > MAX_AUDIO_BYTES) {
    throw new Error('O áudio excede o limite de 10 MB. Grave uma mensagem mais curta.')
  }

  const rawMime = String(blob.type || 'audio/webm').split(';')[0].trim().toLowerCase()
  const ext = rawMime.includes('mp4') || rawMime.includes('m4a')
    ? 'm4a'
    : rawMime.includes('ogg')
      ? 'ogg'
      : rawMime.includes('wav')
        ? 'wav'
        : rawMime.includes('mpeg') || rawMime.includes('mp3')
          ? 'mp3'
          : 'webm'
  const contentType = rawMime.startsWith('audio/') ? rawMime : 'audio/webm'
  const storagePath = `${TEMP_STORAGE_PREFIX}/${lojaId}/${userId}/audio-${generateSafeId()}.${ext}`

  const { error } = await supabase.storage
    .from(TEMP_STORAGE_BUCKET)
    .upload(storagePath, blob, {
      upsert: false,
      cacheControl: '3600',
      contentType,
    })

  if (error) {
    throw new Error(`Não foi possível enviar o áudio para o Storage: ${error.message}`)
  }

  return {
    storage_bucket: TEMP_STORAGE_BUCKET,
    storage_path: storagePath,
    mime_type: contentType,
    size_bytes: Number(blob.size || 0),
  }
}

export async function computeFileSha256(file) {
  if (!file) {
    throw new Error('Arquivo inválido para cálculo de assinatura SHA-256.')
  }
  const buffer = await readFileAsArrayBuffer(file)
  try {
    if (globalThis.crypto?.subtle?.digest) {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    }
  } catch {
    // Fallback automático para WebViews sem WebCrypto subtle
  }
  return sha256HexPureJs(buffer)
}

function inferDocumentContentType(file, lowerName) {
  const rawType = String(file?.type || '').trim()
  if (rawType) return rawType
  if (lowerName.endsWith('.xml')) return 'application/xml'
  if (lowerName.endsWith('.pdf')) return 'application/pdf'
  if (lowerName.endsWith('.json') || lowerName.endsWith('.ndjson')) return 'application/json'
  if (lowerName.endsWith('.csv') || lowerName.endsWith('.tsv')) return 'text/csv'
  if (lowerName.endsWith('.sql')) return 'application/sql'
  if (lowerName.endsWith('.txt')) return 'text/plain'
  if (IMAGE_EXT_RE.test(lowerName)) return 'image/jpeg'
  return 'application/octet-stream'
}

export async function uploadImportFileToBackupStorage({
  file,
  lojaId,
  userId,
  optimizeIfImage = true,
}) {
  if (!file || !lojaId || !userId) {
    throw new Error('Sessão ou arquivo inválido para importação.')
  }
  if (Number(file.size || 0) <= 0) {
    throw new Error(`O arquivo "${file.name}" está vazio (0 bytes).`)
  }
  if (Number(file.size || 0) > MAX_IMPORT_FILE_BYTES) {
    throw new Error(`O arquivo "${file.name}" excede o limite de 50 MB.`)
  }

  const sha256Hash = await computeFileSha256(file)
  const lowerName = String(file.name || '').toLowerCase()
  const isDocument = DOCUMENT_EXT_RE.test(lowerName)
    || String(file.type || '').toLowerCase() === 'application/pdf'
    || String(file.type || '').toLowerCase().includes('xml')
  const isImage = !isDocument && (
    String(file.type || '').startsWith('image/')
    || IMAGE_EXT_RE.test(lowerName)
  )

  let uploadFile = file
  if (isImage && optimizeIfImage) {
    const opt = await optimizeImageForUpload(file, { profile: 'documento' })
    uploadFile = opt.file
  }

  const fallbackExt = lowerName.includes('.') ? lowerName.split('.').pop() : 'dat'
  const safeName = sanitizeFileName(file.name, fallbackExt)
  const contentType = inferDocumentContentType(uploadFile, lowerName)
  const uniquePrefix = `${sha256Hash.slice(0, 16)}_${generateSafeId().slice(0, 8)}`
  const backupPath = `${lojaId}/${uniquePrefix}_${safeName}`

  const { error: errBackup } = await supabase.storage
    .from(IMPORT_BACKUP_BUCKET)
    .upload(backupPath, uploadFile, {
      upsert: false,
      cacheControl: '3600',
      contentType,
    })

  if (!errBackup) {
    return {
      storage_bucket: IMPORT_BACKUP_BUCKET,
      storage_path: backupPath,
      file_name: file.name || safeName,
      mime_type: contentType,
      size_bytes: Number(uploadFile.size || 0),
      sha256_hash: sha256Hash,
    }
  }

  // Fallback para o bucket público 'produtos' caso importacoes-backup falhe por política ou bucket ausente
  const fallbackPath = `import-backups/${lojaId}/${userId}/${uniquePrefix}_${safeName}`
  const { error: errFallback } = await supabase.storage
    .from(TEMP_STORAGE_BUCKET)
    .upload(fallbackPath, uploadFile, {
      upsert: false,
      cacheControl: '3600',
      contentType,
    })

  if (errFallback) {
    const reason = errFallback.message || errBackup.message || 'Erro de permissão ou rede'
    throw new Error(
      `Falha ao enviar "${file.name}" (${contentType}) para o Storage: ${reason}.`,
    )
  }

  return {
    storage_bucket: TEMP_STORAGE_BUCKET,
    storage_path: fallbackPath,
    file_name: file.name || safeName,
    mime_type: contentType,
    size_bytes: Number(uploadFile.size || 0),
    sha256_hash: sha256Hash,
  }
}
