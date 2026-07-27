/* ============================================================
   文分割と読解ブロック
   ------------------------------------------------------------
   The Register の配信本文には段落マークアップも改行も無く、
   記事全体が一続きの平文で届く（50篇中50篇で確認済み）。
   したがって読解単位はこちら側で作り出す必要がある。

   学習用途では文の切れ目が英文と訳文のアライメント単位その
   ものになるため、"Inc." "U.S." "v1.2" のような略記で誤って
   割ると教材として破綻する。正規表現ではなく Intl.Segmenter
   を第一候補に置くのはそのため。
   ============================================================ */

let segmenter = null
try {
  segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
} catch {
  segmenter = null
}

// Segmenter が使えない環境向けの退避実装。よくある略語だけは守る。
const ABBREV = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Inc|Ltd|Corp|Co|vs|etc|approx|est|Dept|Gen|Sen|Rep|Gov|Univ|No|Fig|Vol|Ed|al|eg|ie|cf)\.|\b[A-Z]\.|\b(?:e\.g|i\.e|a\.m|p\.m|U\.S|U\.K|Ph\.D)\.)$/

function fallbackSplit(text) {
  const out = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (!'.!?'.includes(text[i])) continue

    // 閉じ引用符・括弧は文末側に含める
    let end = i + 1
    while (end < text.length && '"\'”’)]'.includes(text[end])) end++

    const next = text[end]
    if (next !== undefined && next !== ' ' && next !== '\n') continue
    if (ABBREV.test(text.slice(start, i + 1).trimEnd())) continue
    // 小数点 (3.5) は文末ではない
    if (text[i] === '.' && /\d/.test(text[i - 1] ?? '') && /\d/.test(text[end + 1] ?? '')) continue

    out.push(text.slice(start, end).trim())
    start = end
  }
  const tail = text.slice(start).trim()
  if (tail) out.push(tail)
  return out
}

export function toSentences(text) {
  const s = String(text ?? '').trim()
  if (!s) return []

  const parts = segmenter
    ? [...segmenter.segment(s)].map(x => x.segment.trim())
    : fallbackSplit(s)

  return parts.filter(Boolean)
}

export function countWords(text) {
  return (String(text).match(/[A-Za-z][A-Za-z'’-]*/g) ?? []).length
}

/**
 * 文を読解ブロックにまとめる。
 * ブロックは「一度に解読を依頼する単位」であり「一息に読む単位」でもある。
 * 短すぎると照応（代名詞・指示語）の手掛かりが失われ、長すぎると
 * 訳が出るまでの待ち時間が学習のリズムを壊す。
 */
export function toBlocks(sentences, { maxSentences = 4, maxWords = 110 } = {}) {
  const blocks = []
  let current = []
  let words = 0

  for (const sentence of sentences) {
    const w = countWords(sentence)
    const full = current.length >= maxSentences || (current.length > 0 && words + w > maxWords)
    if (full) {
      blocks.push(current)
      current = []
      words = 0
    }
    current.push(sentence)
    words += w
  }
  if (current.length) blocks.push(current)

  return blocks.map((sentences, index) => ({ index, sentences }))
}
