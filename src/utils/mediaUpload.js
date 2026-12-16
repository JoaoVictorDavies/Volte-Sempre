import imageCompression from 'browser-image-compression'
import { supabase } from '../services/supabase'

export const TEMP_STORAGE_BUCKET = 'produtos'
export const IMPORT_BACKUP_BUCKET = 'importacoes-backup'
export const TEMP_STORAGE_PREFIX = 'bento-temp'
export const MAX_RAW_IMAGE_BYTES = 25 * 1024 * 1024
export const MAX_DOCUMENT_PDF_BYTES = 15 * 1024 * 1024
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024
export const MAX_IMPORT_FILE_BYTES = 50 * 1024 * 1024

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
  if (file?.type === 'application/pdf') return 'pdf'
  if (file?.type === 'image/jpeg') return 'jpg'
  if (file?.type === 'image/png') return 'png'
  if (file?.type === 'image/webp') return 'webp'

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

export async function optimizeImageForUpload(file, { profile = 'produto' } = {}) {
  if (!file) {
    throw new Error('Nenhuma imagem selecionada.')
  }
  const mime = String(file.type || '').toLowerCase()
  const isImageByExt = /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(String(file.name || ''))
  if (!mime.startsWith('image/') && !isImageByExt) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WEBP).')
  }
  if (file.size > MAX_RAW_IMAGE_BYTES) {
    throw new Error('A imagem excede o limite de 25 MB. Escolha uma foto menor.')
  }

  const preset = IMAGE_OPTIMIZATION_PROFILES[profile] || IMAGE_OPTIMIZATION_PROFILES.produto
  const originalSize = Number(file.size || 0)

  let optimizedBlob = file
  try {
    const compressed = await imageCompression(file, {
      maxSizeMB: preset.maxSizeMB,
      maxWidthOrHeight: preset.maxWidthOrHeight,
      initialQuality: preset.initialQuality,
      useWebWorker: true,
      preserveExif: false,
      fileType: preset.fileType,
    })

    if (compressed && compressed.size > 0) {
      // Se já estava leve em JPEG e a recompressão aumentou sem necessidade, mantém original
      const keepOriginal = file.type === 'image/jpeg'
        && file.size <= preset.maxSizeMB * 1024 * 1024
        && compressed.size > file.size
      optimizedBlob = keepOriginal ? file : compressed
    }
  } catch (err) {
    if (originalSize > 4 * 1024 * 1024) {
      throw new Error(`Não foi possível otimizar a imagem: ${err?.message || 'formato não suportado.'}`, { cause: err })
    }
    optimizedBlob = file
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

  const isImage = String(file.type || '').startsWith('image/')
    || /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(lowerName)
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

  let finalFile = file
  let originalSize = Number(file.size || 0)

  if (!isPdf && !alreadyOptimized) {
    const optimized = await optimizeImageForUpload(file, { profile })
    finalFile = optimized.file
    originalSize = optimized.originalSize
  } else if (isPdf && file.size > MAX_DOCUMENT_PDF_BYTES) {
    throw new Error('O PDF selecionado excede o limite de 15 MB.')
  }

  const ext = isPdf ? 'pdf' : getSafeExtension(finalFile, 'jpg')
  const storagePath = `${TEMP_STORAGE_PREFIX}/${lojaId}/${userId}/${crypto.randomUUID()}.${ext}`
  const contentType = finalFile.type || (isPdf ? 'application/pdf' : 'image/jpeg')

  const { error } = await supabase.storage
    .from(TEMP_STORAGE_BUCKET)
    .upload(storagePath, finalFile, {
      upsert: false,
      cacheControl: '3600',
      contentType,
    })

  if (error) {
    throw new Error(`Não foi possível enviar o arquivo para o Storage: ${error.message}`)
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
  const storagePath = `${TEMP_STORAGE_PREFIX}/${lojaId}/${userId}/audio-${crypto.randomUUID()}.${ext}`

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
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new Error('Arquivo inválido para cálculo de assinatura SHA-256.')
  }
  const buffer = await file.arrayBuffer()
  const digest = await window.crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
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
    throw new Error(`O arquivo "${file.name}" está vazio.`)
  }
  if (Number(file.size || 0) > MAX_IMPORT_FILE_BYTES) {
    throw new Error(`O arquivo "${file.name}" excede o limite de 50 MB.`)
  }

  const sha256Hash = await computeFileSha256(file)
  const lowerName = String(file.name || '').toLowerCase()
  const isImage = (String(file.type || '').startsWith('image/')
    || /\.(jpe?g|png|webp|heic|heif|bmp)$/i.test(lowerName))

  let uploadFile = file
  if (isImage && optimizeIfImage) {
    const opt = await optimizeImageForUpload(file, { profile: 'documento' })
    uploadFile = opt.file
  }

  const fallbackExt = lowerName.includes('.') ? lowerName.split('.').pop() : 'dat'
  const safeName = sanitizeFileName(file.name, fallbackExt)
  const contentType = uploadFile.type
    || (lowerName.endsWith('.xml') ? 'application/xml'
      : lowerName.endsWith('.pdf') ? 'application/pdf'
        : lowerName.endsWith('.json') || lowerName.endsWith('.ndjson') ? 'application/json'
          : lowerName.endsWith('.csv') ? 'text/csv'
            : lowerName.endsWith('.sql') ? 'application/sql'
              : 'text/plain')

  const backupPath = `${lojaId}/${sha256Hash.slice(0, 16)}_${crypto.randomUUID().slice(0, 8)}_${safeName}`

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

  // Fallback seguro caso o bucket privado ainda não tenha sido criado no Supabase
  const fallbackPath = `import-backups/${lojaId}/${userId}/${sha256Hash.slice(0, 16)}_${crypto.randomUUID().slice(0, 8)}_${safeName}`
  const { error: errFallback } = await supabase.storage
    .from(TEMP_STORAGE_BUCKET)
    .upload(fallbackPath, uploadFile, {
      upsert: false,
      cacheControl: '3600',
      contentType,
    })

  if (errFallback) {
    throw new Error(`Não foi possível enviar "${file.name}" ao Storage: ${errFallback.message || errBackup.message}`)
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
