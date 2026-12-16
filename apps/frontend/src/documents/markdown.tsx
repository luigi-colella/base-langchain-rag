import Box from '@cloudscape-design/components/box'
import Divider from '@cloudscape-design/components/divider'
import Link from '@cloudscape-design/components/link'
import MarkdownIt from 'markdown-it'
import type { Token } from 'markdown-it'
import { Fragment, type ReactNode } from 'react'

/**
 * CommonMark, the dialect the api checks uploads with (markdown-it-py is a port of markdown-it).
 * `html: false` keeps raw HTML as the text it is, and markdown-it's link validation leaves a link
 * with a `javascript:`, `vbscript:`, `file:` or (non-image) `data:` URL as plain text.
 */
const parser = new MarkdownIt('commonmark', { html: false })

type Element = (token: Token, children: ReactNode[], key: number) => ReactNode
type Leaf = (token: Token, key: number) => ReactNode

/**
 * Elements are native tags styled by Cloudscape's `TextContent` (headings, paragraphs, lists,
 * emphasis, code), or Cloudscape components where `TextContent` has no style for the tag.
 */
const elements: Record<string, Element> = {
  paragraph_open: (token, children, key) =>
    // The paragraphs of a tight list's items are hidden: their text goes straight in the item.
    token.hidden ? <Fragment key={key}>{children}</Fragment> : <p key={key}>{children}</p>,
  heading_open: (token, children, key) => {
    switch (token.tag) {
      case 'h1':
        return <h1 key={key}>{children}</h1>
      case 'h2':
        return <h2 key={key}>{children}</h2>
      case 'h3':
        return <h3 key={key}>{children}</h3>
      case 'h4':
        return <h4 key={key}>{children}</h4>
      case 'h5':
        return <h5 key={key}>{children}</h5>
      default:
        // TextContent styles headings down to h5: a sixth level looks like the fifth.
        return (
          <Box key={key} variant="h5" tagOverride="h6">
            {children}
          </Box>
        )
    }
  },
  blockquote_open: (_token, children, key) => (
    <Box key={key} tagOverride="blockquote" color="text-body-secondary" padding={{ left: 'l' }} margin={{ horizontal: 'n', bottom: 's' }}>
      {children}
    </Box>
  ),
  bullet_list_open: (_token, children, key) => <ul key={key}>{children}</ul>,
  ordered_list_open: (token, children, key) => (
    <ol key={key} start={Number(token.attrGet('start') ?? 1)}>
      {children}
    </ol>
  ),
  list_item_open: (_token, children, key) => <li key={key}>{children}</li>,
  em_open: (_token, children, key) => <em key={key}>{children}</em>,
  strong_open: (_token, children, key) => <strong key={key}>{children}</strong>,
  link_open: (token, children, key) => (
    <Link key={key} href={String(token.attrGet('href'))} external>
      {children}
    </Link>
  ),
}

const leaves: Record<string, Leaf> = {
  inline: (token) => renderTokens(token.children ?? []),
  // A line break inside a paragraph is a space when shown, as in HTML.
  softbreak: () => '\n',
  // Cloudscape has no component for a line break: a plain <br> is an exception to the
  // Cloudscape-only rule, like <mark> in the original text.
  hardbreak: (_token, key) => <br key={key} />,
  code_inline: (token, key) => <code key={key}>{token.content}</code>,
  code_block: (token, key) => (
    <pre key={key}>
      <code>{token.content}</code>
    </pre>
  ),
  fence: (token, key) => (
    <pre key={key}>
      <code>{token.content}</code>
    </pre>
  ),
  hr: (_token, key) => (
    <Box key={key} margin={{ vertical: 'm' }}>
      <Divider />
    </Box>
  ),
  // An image is shown as a link to it, labelled with its alternative text: the page loads
  // nothing that the Document points to.
  image: (token, key) => (
    <Link key={key} href={String(token.attrGet('src'))} external>
      {token.content === '' ? String(token.attrGet('src')) : token.content}
    </Link>
  ),
}

/**
 * React elements for markdown-it tokens. An element the renderer does not know shows its
 * children, any other token its text, so nothing of the Document is ever dropped or run.
 */
export function renderTokens(tokens: Token[]): ReactNode[] {
  const nodes: ReactNode[] = []
  let next = 0
  for (const [index, token] of tokens.entries()) {
    if (index < next) {
      continue
    }
    if (token.nesting === 1) {
      let depth = 0
      const close =
        index +
        tokens.slice(index).findIndex((candidate) => {
          depth += candidate.nesting
          return depth === 0
        })
      const children = renderTokens(tokens.slice(index + 1, close))
      const element = elements[token.type]
      nodes.push(element ? element(token, children, index) : <Fragment key={index}>{children}</Fragment>)
      next = close + 1
    } else {
      const leaf = leaves[token.type]
      nodes.push(leaf ? leaf(token, index) : token.content)
    }
  }
  return nodes
}

/** A Document's text with its Markdown formatted: never any raw HTML, nor an unsafe link. */
export function renderMarkdown(content: string): ReactNode[] {
  return renderTokens(parser.parse(content, {}))
}
