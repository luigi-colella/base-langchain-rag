import Box from '@cloudscape-design/components/box'
import Divider from '@cloudscape-design/components/divider'
import Link from '@cloudscape-design/components/link'
import type { Element, ElementContent, Root, RootContent, Text } from 'hast'
import Markdown, { type Components } from 'react-markdown'
import { highlightRuns, type Range } from './highlight.ts'

/**
 * Elements are native tags styled by Cloudscape's `TextContent` (headings, paragraphs, lists,
 * emphasis, code, and `<mark>` for the passage), or Cloudscape components where `TextContent` has
 * no style for the tag.
 */
const components: Components = {
  // TextContent styles headings down to h5: a sixth level looks like the fifth.
  h6: ({ children }) => (
    <Box variant="h5" tagOverride="h6">
      {children}
    </Box>
  ),
  blockquote: ({ children }) => (
    <Box tagOverride="blockquote" color="text-body-secondary" padding={{ left: 'l' }} margin={{ horizontal: 'n', bottom: 's' }}>
      {children}
    </Box>
  ),
  hr: () => (
    <Box margin={{ vertical: 'm' }}>
      <Divider />
    </Box>
  ),
  a: ({ href, children }) => (
    <Link href={href} external>
      {children}
    </Link>
  ),
  // An image is shown as a link to it, labelled with its alternative text: the page loads
  // nothing that the Document points to.
  img: ({ src, alt }) => (
    <Link href={String(src)} external>
      {alt === '' ? String(src) : alt}
    </Link>
  ),
}

/**
 * A link or image to a `javascript:`, `vbscript:`, `file:` or non-image `data:` URL, which
 * markdown-it (and the api's markdown-it-py) leave as text.
 */
function unsafe(url: string): boolean {
  const lower = url.trim().toLowerCase()
  return /^(vbscript|javascript|file|data):/.test(lower) && !/^data:image\/(gif|png|jpeg|webp);/.test(lower)
}

/** A text node holding `value`, at the source position of `node`. */
function textOf(node: Pick<Text, 'position'>, value: string): Text {
  return { type: 'text', value, position: node.position }
}

/**
 * The tree `react-markdown` renders, rewritten so that raw HTML is the text it is, an unsafe link
 * is the text it was written as, and the text of the passage is in `<mark>` elements.
 */
function rehypeDocument({ content, range }: { content: string; range: Range | null }) {
  const source = (node: Pick<Text, 'position'>) =>
    content.slice(Number(node.position?.start.offset), Number(node.position?.end.offset))

  function highlight(node: Text): (Text | Element)[] {
    if (node.position === undefined) {
      // The line breaks the parser adds between blocks.
      return [node]
    }
    const offset = Number(node.position.start.offset)
    return highlightRuns(node.value, source(node), offset, range).map(({ text, highlighted }) =>
      highlighted
        ? { type: 'element', tagName: 'mark', properties: {}, children: [{ type: 'text', value: text }] }
        : { type: 'text', value: text },
    )
  }

  function rewrite<T extends RootContent>(children: T[], block: boolean): (T | Text | Element)[] {
    return children.flatMap((child): (T | Text | Element)[] => {
      if (child.type === 'raw') {
        const text = highlight(textOf(child, child.value))
        // An HTML block is a paragraph of text, as markdown-it shows it with HTML off.
        return block ? [{ type: 'element', tagName: 'p', properties: {}, children: text }] : text
      }
      if (child.type === 'text') {
        return highlight(child)
      }
      // Markdown makes no comments nor doctypes: anything else is an element.
      const element = child as Element
      if (unsafe(String(element.properties.href ?? element.properties.src))) {
        return highlight(textOf(element, source(element)))
      }
      element.children = rewrite<ElementContent>(element.children, element.tagName === 'blockquote')
      return [child]
    })
  }

  return (tree: Root) => {
    tree.children = rewrite(tree.children, true)
  }
}

/**
 * A Document's text with its CommonMark formatted, and the passage in `range` highlighted: never
 * any raw HTML, nor an unsafe link.
 */
export function FormattedText({ content, range }: { content: string; range: Range | null }) {
  return (
    <Markdown components={components} rehypePlugins={[[rehypeDocument, { content, range }]]} urlTransform={(url) => url}>
      {content}
    </Markdown>
  )
}
