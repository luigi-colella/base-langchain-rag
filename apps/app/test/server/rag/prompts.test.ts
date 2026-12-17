import { describe, expect, it } from 'vitest'
import {
  ANSWER_INSTRUCTIONS,
  answerPrompt,
  escapeXml,
  REWRITE_INSTRUCTIONS,
  rewritePrompt,
} from '../../../src/server/rag/prompts.js'
import { retrieved } from '../../support/rag-fakes.js'

describe('prompts', () => {
  it('asks for a standalone question, with the earlier turns and long Answers shortened', () => {
    const [system, user] = rewritePrompt('And close?', [
      { question: 'When does it open?', answer: 'At 9:00 [1].' },
      { question: 'Where?', answer: 'x'.repeat(1_200) },
    ])
    expect(system?.type).toBe('system')
    expect(system?.content).toBe(REWRITE_INSTRUCTIONS)
    expect(user?.type).toBe('human')
    expect(user?.content).toBe(
      `Conversation:\nUser: When does it open?\nAssistant: At 9:00 [1].\nUser: Where?\nAssistant: ${'x'.repeat(1_000)}\n\nLast question: And close?`,
    )
  })

  it('numbers the sources from 1, escaped, inside the user message', () => {
    const chunk = { ...retrieved('a < b & c > "d"'), title: 'Tom "the" <Guide>', heading_path: "# It's" }
    const [system, user] = answerPrompt('Why?', [chunk, retrieved('Second', 2)])
    expect(system?.content).toBe(ANSWER_INSTRUCTIONS)
    expect(ANSWER_INSTRUCTIONS).toContain('reply exactly: Not found in your documents.')
    expect(user?.content).toBe(
      '<sources>\n' +
        '<source id="1" document="Tom &quot;the&quot; &lt;Guide&gt;" section="# It&#x27;s">\na &lt; b &amp; c &gt; "d"\n</source>\n' +
        '<source id="2" document="Handbook" section="# Office">\nSecond\n</source>\n' +
        '</sources>\n\nQuestion: Why?',
    )
  })

  it('escapes quotes only for attribute values', () => {
    expect(escapeXml(`<"'&>`)).toBe('&lt;&quot;&#x27;&amp;&gt;')
    expect(escapeXml(`<"'&>`, { quote: false })).toBe(`&lt;"'&amp;&gt;`)
  })
})
