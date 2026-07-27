/* ============================================================
   保存層（localStorage）
   ------------------------------------------------------------
   記事本文と訳文はこのブラウザの外に出ない。サーバにもリポジトリ
   にも残さない。学習者個人の手控えとしてのみ存在する。
   ============================================================ */

const NS = 'ft'

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(`${NS}.${key}`)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function write(key, value) {
  try {
    localStorage.setItem(`${NS}.${key}`, JSON.stringify(value))
    return true
  } catch {
    // 容量超過時は古い訳文キャッシュを捨てて一度だけ再試行する
    pruneTranslations()
    try {
      localStorage.setItem(`${NS}.${key}`, JSON.stringify(value))
      return true
    } catch {
      return false
    }
  }
}

/** 記事 ID を localStorage キーに使える短い文字列へ畳む。 */
export function keyOf(id) {
  let h = 2166136261
  const s = String(id)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

/* ── 設定 ────────────────────────────────────────────────── */

const DEFAULTS = {
  section: 'all',
  fontScale: 1,
  revealAll: false,
  showNotes: true,
}

export function getSettings() {
  return { ...DEFAULTS, ...read('settings', {}) }
}

export function setSetting(key, value) {
  write('settings', { ...getSettings(), [key]: value })
}

/* ── 訳文キャッシュ ──────────────────────────────────────── */
/* 同じ段落を二度解読させないための手控え。記事単位でまとめる。 */

export function getTranslations(articleId) {
  return read(`trans.${keyOf(articleId)}`, {})
}

export function saveTranslation(articleId, paraIndex, payload) {
  const all = getTranslations(articleId)
  all[paraIndex] = payload
  all._touched = Date.now()
  write(`trans.${keyOf(articleId)}`, all)
}

/** 容量が尽きたとき、古い記事の訳文から順に捨てる。 */
function pruneTranslations() {
  const entries = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (!k?.startsWith(`${NS}.trans.`)) continue
    let touched = 0
    try {
      touched = JSON.parse(localStorage.getItem(k))?._touched ?? 0
    } catch { /* 壊れた項目は最古扱いで捨てる */ }
    entries.push([k, touched])
  }
  entries.sort((a, b) => a[1] - b[1])
  for (const [k] of entries.slice(0, Math.max(1, Math.ceil(entries.length / 3)))) {
    localStorage.removeItem(k)
  }
}

/* ── 語釈キャッシュ ──────────────────────────────────────── */

export function getGloss(word, sentence) {
  const cache = read('gloss', {})
  return cache[`${word.toLowerCase()}::${keyOf(sentence)}`]
}

export function saveGloss(word, sentence, payload) {
  const cache = read('gloss', {})
  const keys = Object.keys(cache)
  // 際限なく膨らませない
  if (keys.length > 400) for (const k of keys.slice(0, 120)) delete cache[k]
  cache[`${word.toLowerCase()}::${keyOf(sentence)}`] = payload
  write('gloss', cache)
}

/* ── 語彙帳 ──────────────────────────────────────────────── */

export function getVocab() {
  return read('vocab', [])
}

export function addVocab(entry) {
  const list = getVocab()
  const dup = list.findIndex(
    v => v.lemma?.toLowerCase() === entry.lemma?.toLowerCase() && v.sentence === entry.sentence
  )
  if (dup !== -1) return { added: false, list }

  list.unshift({
    ...entry,
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    addedAt: new Date().toISOString(),
    // 復習の成績。誤答は間隔を縮める
    seen: 0,
    correct: 0,
    dueAt: Date.now(),
  })
  write('vocab', list)
  return { added: true, list }
}

export function removeVocab(id) {
  const list = getVocab().filter(v => v.id !== id)
  write('vocab', list)
  return list
}

/** 復習結果を記録し、次回出題時刻を決める（素朴な間隔反復）。 */
export function gradeVocab(id, remembered) {
  const list = getVocab()
  const item = list.find(v => v.id === id)
  if (!item) return list

  item.seen += 1
  if (remembered) {
    item.correct += 1
    const streak = Math.max(0, item.correct - (item.seen - item.correct))
    const days = [0.5, 1, 3, 7, 16, 35][Math.min(streak, 5)]
    item.dueAt = Date.now() + days * 86400000
  } else {
    item.correct = Math.max(0, item.correct - 1)
    item.dueAt = Date.now() + 10 * 60000
  }
  write('vocab', list)
  return list
}

export function dueVocab() {
  const now = Date.now()
  return getVocab().filter(v => (v.dueAt ?? 0) <= now)
}

/* ── 読了記録 ────────────────────────────────────────────── */

export function getRead() {
  return read('read', {})
}

export function markRead(articleId) {
  const map = getRead()
  map[keyOf(articleId)] = Date.now()
  write('read', map)
}

export function isRead(articleId) {
  return Boolean(getRead()[keyOf(articleId)])
}
