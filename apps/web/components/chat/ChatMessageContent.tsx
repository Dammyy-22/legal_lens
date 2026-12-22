import type { ReactNode } from 'react'

function renderInlineBold(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g)
  return parts.map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${index}`} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <span key={`${keyPrefix}-t-${index}`}>{part}</span>
  })
}

type Block =
  | { type: 'heading'; text: string }
  | { type: 'paragraph'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }

function parseMessageBlocks(content: string): Block[] {
  const normalized = content.replace(/\r\n/g, '\n').trim()
  if (!normalized) return []

  const blocks: Block[] = []
  const rawLines = normalized.split('\n')

  let currentParagraph: string[] = []
  let currentUl: string[] = []
  let currentOl: string[] = []

  const flushParagraph = () => {
    if (currentParagraph.length > 0) {
      blocks.push({ type: 'paragraph', lines: currentParagraph })
      currentParagraph = []
    }
  }
  const flushUl = () => {
    if (currentUl.length > 0) {
      blocks.push({ type: 'ul', items: currentUl })
      currentUl = []
    }
  }
  const flushOl = () => {
    if (currentOl.length > 0) {
      blocks.push({ type: 'ol', items: currentOl })
      currentOl = []
    }
  }
  const flushAll = () => {
    flushParagraph()
    flushUl()
    flushOl()
  }

  for (const rawLine of rawLines) {
    const line = rawLine.trim()
    if (!line) {
      flushAll()
      continue
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
    if (headingMatch) {
      flushAll()
      blocks.push({ type: 'heading', text: headingMatch[1].trim() })
      continue
    }

    const standaloneBoldMatch = line.match(/^\*\*([^*\n]+)\*\*:?$/)
    if (standaloneBoldMatch && line.length <= 120) {
      flushAll()
      blocks.push({
        type: 'heading',
        text: `${standaloneBoldMatch[1].trim()}${line.endsWith(':') ? ':' : ''}`,
      })
      continue
    }

    const ulMatch = line.match(/^[-*•]\s+(.+)$/)
    if (ulMatch) {
      flushParagraph()
      flushOl()
      currentUl.push(ulMatch[1].trim())
      continue
    }

    const olMatch = line.match(/^\d+[.)]\s+(.+)$/)
    if (olMatch) {
      flushParagraph()
      flushUl()
      currentOl.push(olMatch[1].trim())
      continue
    }

    flushUl()
    flushOl()
    currentParagraph.push(line)
  }

  flushAll()
  return blocks
}

export function ChatMessageContent({ content }: { content: string }) {
  const blocks = parseMessageBlocks(content)

  if (blocks.length === 0) {
    return null
  }

  return (
    <div className="space-y-3 text-[14.5px] leading-[1.68] text-ink">
      {blocks.map((block, blockIndex) => {
        const key = `blk-${blockIndex}`
        if (block.type === 'heading') {
          return (
            <p key={key} className="pt-1 font-semibold tracking-[-0.01em] text-ink">
              {renderInlineBold(block.text, key)}
            </p>
          )
        }
        if (block.type === 'ul') {
          return (
            <ul key={key} className="space-y-1.5 pl-1">
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-li-${itemIndex}`} className="flex items-start gap-2.5">
                  <span
                    aria-hidden="true"
                    className="mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full bg-brass"
                  />
                  <span className="min-w-0 flex-1 break-words">
                    {renderInlineBold(item, `${key}-li-${itemIndex}`)}
                  </span>
                </li>
              ))}
            </ul>
          )
        }
        if (block.type === 'ol') {
          return (
            <ol
              key={key}
              className="list-decimal space-y-1.5 pl-5 marker:font-medium marker:text-brass-600"
            >
              {block.items.map((item, itemIndex) => (
                <li key={`${key}-ol-${itemIndex}`} className="break-words pl-1">
                  {renderInlineBold(item, `${key}-ol-${itemIndex}`)}
                </li>
              ))}
            </ol>
          )
        }
        return (
          <p key={key} className="break-words leading-[1.68] text-ink">
            {block.lines.map((line, lineIndex) => (
              <span key={`${key}-ln-${lineIndex}`}>
                {lineIndex > 0 && <br />}
                {renderInlineBold(line, `${key}-ln-${lineIndex}`)}
              </span>
            ))}
          </p>
        )
      })}
    </div>
  )
}
