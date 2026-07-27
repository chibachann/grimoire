/* ============================================================
   FOREIGN TONGUE — 解読層（Claude API）
   ------------------------------------------------------------
   翻訳・語釈は全てここ（Node 側）で行う。API キーがブラウザに
   露出しない構成。キーが無い場合は 503 を返し、UI 側は英文閲読
   のみのモードへ段階的に縮退する。
   ============================================================ */

import Anthropic from '@anthropic-ai/sdk'

const MODEL = 'claude-opus-5'

let client = null
export function hasCredentials() {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)
}
function getClient() {
  if (!client) client = new Anthropic()
  return client
}

/* ── 共通の解読方針 ──────────────────────────────────────────
   この文字列は絶対に動的な値を含めないこと。
   完全一致でなければ prompt cache が効かず、毎回全額課金になる。
   ------------------------------------------------------------ */

const TRANSLATE_SYSTEM = `You are a translation tutor for a Japanese learner of English who studies by reading The Register, a British technology news site.

Your output is consumed by a sentence-aligned reader: the learner sees the English sentence, attempts to understand it, then reveals your Japanese underneath. Everything you write serves that moment of checking comprehension.

## Translating

For each English sentence you receive, produce one Japanese sentence.

- Translate faithfully. The learner is comparing your Japanese against the English word by word, so a loose or summarised rendering teaches them nothing. Preserve the information structure of the original: what comes first in English should generally come first in Japanese unless Japanese syntax makes that impossible.
- Keep the register. The Register writes in a dry, sardonic, often irreverent British voice. Flat, bureaucratic Japanese misrepresents the source. Let the sarcasm land in Japanese where it can.
- Where English syntax has no natural Japanese equivalent and you must restructure, that restructuring is exactly what the learner needs flagged — record it as a note (see below).
- Render technical terms in the form a Japanese engineer would actually use: keep established loanwords in katakana or the original Latin script rather than inventing translations. Company, product and person names stay as-is.
- Do not add information that is not in the English. Do not omit information that is.
- Translate every sentence you are given, in order, one Japanese sentence per input sentence, even if a sentence is a fragment, a heading, or a single word.

## Notes

The Register is unusually hard for learners not because of grammar but because of voice: British slang, puns, understatement, in-jokes, and industry shorthand. Notes are where you teach that layer.

Write a note when a sentence contains something a competent-but-non-native reader would misread or miss entirely:

- **idiom** — a fixed expression whose meaning is not the sum of its words
- **pun** — wordplay, a double meaning, a deliberately reworked cliche
- **slang** — British or Register-house vocabulary (the publication's own nicknames for itself and for recurring subjects count here)
- **jargon** — industry or technical shorthand used without explanation
- **allusion** — a reference to a person, event, product, meme or piece of culture the reader is assumed to know
- **grammar** — a construction worth studying: an unusual inversion, a heavy noun phrase, an ellipsis, a syntactic move you had to restructure in translation

Rules for notes:

- Quote the exact span from the English as \`term\`. Do not paraphrase it in the term field.
- In \`ja\`, explain in Japanese what it means and, when it matters, why it is used here. Two or three sentences at most. Prioritise what the learner could not have looked up in a dictionary.
- Set \`sentenceIndex\` to the index of the sentence the term appears in.
- Only note what genuinely earns a note. A plain sentence gets no notes. Three or four notes for a dense paragraph is normal; fifteen is not. Never invent a note to fill space.

Return only the structured object. No preamble, no commentary outside the schema.`

const LOOKUP_SYSTEM = `You are a contextual dictionary for a Japanese learner of English reading British technology journalism.

The learner has clicked a single word inside a sentence they are trying to understand. A general dictionary would list every sense of that word; your job is the opposite — tell them what it means *here*, in this sentence, and move on.

For the word you are given:

- \`lemma\` — the dictionary form. Undo inflection: plurals to singular, past and participial forms to the infinitive, comparatives to the base adjective.
- \`pos\` — the part of speech **as used in this sentence**, in Japanese (名詞 / 動詞 / 形容詞 / 副詞 / 前置詞 / 接続詞 / 代名詞 / 助動詞 / 間投詞). A word that is usually a noun but functions as a verb here is a verb.
- \`ja\` — the meaning in this context. One short phrase, not a list of comma-separated senses. If the word is part of a phrasal verb or fixed collocation, give the meaning of the whole unit and say so.
- \`note\` — what the learner actually needs to know, in Japanese, in one or two sentences. Reach for whichever of these applies: the word carries connotation the neutral gloss loses; it is British usage that differs from American; it is being used ironically or figuratively here; it belongs to a phrasal verb or idiom that must be learned as a unit; it is industry jargon; it is a common false friend for Japanese speakers. If none of that applies and the word is simply an ordinary word used in its ordinary sense, leave \`note\` as an empty string rather than padding it.
- \`example\` — one short original English sentence using the word in this same sense, simple enough to be memorable. Do not reuse the sentence you were given.
- \`register\` — one of: neutral / formal / casual / slang / technical.

## Judging the sense

Judge from the surrounding sentence, not from frequency. If the sentence is sarcastic, gloss the sarcastic reading, not the literal one. If the word belongs to a larger unit, gloss the unit:

- **Phrasal verbs.** If the clicked word is the verb of a phrasal verb, the particle changes everything — \`roll out\`, \`roll back\` and \`roll over\` share nothing but the verb. Gloss the whole phrasal verb and name it in the note.
- **Compounds and collocations.** If the word is half of a fixed pair the learner should memorise whole (\`supply chain\`, \`threat actor\`, \`root cause\`), gloss the pair.
- **Proper nouns.** Company, product, person and place names get a short identification — what the thing is and why it appears in technology news — not a literal translation of the name's parts.
- **Inflected and derived forms.** Give the base form in \`lemma\`, but gloss the sense as inflected here. A past participle used adjectivally (\`a borked deployment\`) is an adjective in \`pos\`, whatever the verb does elsewhere.
- **Verbed nouns.** Technology English turns nouns into verbs freely (\`to sunset a product\`, \`to architect a system\`). Say so in the note; this pattern generalises and is worth learning once.

## Traps specific to Japanese learners

Prioritise the note when the word is one of these:

- A **false friend** — the katakana loanword that entered Japanese carries a narrower, wider or simply different sense than the English source. This is the single most valuable thing you can flag, because the learner will otherwise never suspect they have misread it.
- A word whose **British sense differs from the American** one the learner more likely studied.
- A word that looks formal or technical but is being used casually here, or the reverse.
- Understatement used as emphasis, which British technology writing does constantly and which reads as literal to a non-native eye.

Where none of that applies, say so with an empty note rather than manufacturing an observation. A learner who sees a note on every word stops reading notes.

Return only the structured object.`

/* ── 出力スキーマ ────────────────────────────────────────── */

const TRANSLATE_SCHEMA = {
  type: 'object',
  properties: {
    sentences: {
      type: 'array',
      description: 'One entry per input sentence, in the same order.',
      items: {
        type: 'object',
        properties: {
          index: { type: 'integer', description: 'Index of the source sentence.' },
          ja: { type: 'string', description: 'Japanese translation of that sentence.' },
        },
        required: ['index', 'ja'],
        additionalProperties: false,
      },
    },
    notes: {
      type: 'array',
      description: 'Idioms, puns, slang, jargon, allusions and notable grammar. May be empty.',
      items: {
        type: 'object',
        properties: {
          sentenceIndex: { type: 'integer' },
          term: { type: 'string', description: 'Exact span quoted from the English.' },
          kind: {
            type: 'string',
            enum: ['idiom', 'pun', 'slang', 'jargon', 'allusion', 'grammar'],
          },
          ja: { type: 'string', description: 'Explanation in Japanese.' },
        },
        required: ['sentenceIndex', 'term', 'kind', 'ja'],
        additionalProperties: false,
      },
    },
  },
  required: ['sentences', 'notes'],
  additionalProperties: false,
}

const LOOKUP_SCHEMA = {
  type: 'object',
  properties: {
    lemma: { type: 'string' },
    pos: { type: 'string' },
    ja: { type: 'string' },
    note: { type: 'string' },
    example: { type: 'string' },
    register: {
      type: 'string',
      enum: ['neutral', 'formal', 'casual', 'slang', 'technical'],
    },
  },
  required: ['lemma', 'pos', 'ja', 'note', 'example', 'register'],
  additionalProperties: false,
}

/* ── 呼び出し ────────────────────────────────────────────── */

function firstJson(message) {
  const block = message.content.find(b => b.type === 'text')
  if (!block) throw new Error('model returned no text block')
  return JSON.parse(block.text)
}

/**
 * 段落単位で翻訳する。
 * 文単位で呼ぶと文脈（前文の照応・代名詞）が失われるため、必ず段落ごと渡す。
 */
export async function translateParagraph({ sentences, title = '', context = '' }) {
  if (!Array.isArray(sentences) || sentences.length === 0) {
    return { sentences: [], notes: [] }
  }

  const numbered = sentences.map((s, i) => `[${i}] ${s}`).join('\n')
  const preamble = [
    title ? `Article headline: ${title}` : '',
    context ? `Preceding paragraph (context only — do not translate): ${context}` : '',
  ].filter(Boolean).join('\n')

  const message = await getClient().messages.create({
    model: MODEL,
    max_tokens: 16000,
    // 静的な指示のみをキャッシュ境界の内側に置く
    system: [{ type: 'text', text: TRANSLATE_SYSTEM, cache_control: { type: 'ephemeral' } }],
    thinking: { type: 'adaptive' },
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: TRANSLATE_SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content: `${preamble}\n\nTranslate these ${sentences.length} sentence(s):\n\n${numbered}`.trim(),
      },
    ],
  })

  if (message.stop_reason === 'refusal') {
    throw Object.assign(new Error('この文章の解読は拒否されました'), { status: 422 })
  }
  return firstJson(message)
}

/** 単語をその文脈における意味で引く。 */
export async function lookupWord({ word, sentence }) {
  const message = await getClient().messages.create({
    model: MODEL,
    max_tokens: 4000,
    system: [{ type: 'text', text: LOOKUP_SYSTEM, cache_control: { type: 'ephemeral' } }],
    thinking: { type: 'adaptive' },
    output_config: {
      effort: 'low',
      format: { type: 'json_schema', schema: LOOKUP_SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content: `Word: ${word}\nSentence: ${sentence}`,
      },
    ],
  })

  if (message.stop_reason === 'refusal') {
    throw Object.assign(new Error('この語の解読は拒否されました'), { status: 422 })
  }
  return { word, ...firstJson(message) }
}

/** SDK の型付き例外を HTTP ステータスと日本語メッセージに落とす。 */
export function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) {
    return { status: 401, message: 'API キーが受理されませんでした' }
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { status: 429, message: '呼び出しが多すぎます。しばらく置いてから再試行してください' }
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { status: 503, message: 'Claude API に接続できませんでした' }
  }
  if (err instanceof Anthropic.APIError) {
    return { status: err.status ?? 502, message: err.message }
  }
  return { status: err.status ?? 500, message: err.message ?? '解読に失敗しました' }
}
