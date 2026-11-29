import type { MarkdownConfig } from '@lezer/markdown';

// frontmatter parses a leading --- block so it is not read as a rule and a setext heading
export const frontmatter: MarkdownConfig = {
  defineNodes: [{ name: 'Frontmatter', block: true }, 'FrontmatterMark'],
  parseBlock: [
    {
      name: 'Frontmatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (cx.lineStart !== 0 || line.text !== '---') return false;
        // like an unclosed code fence, an unclosed block runs to the end
        const marks = [cx.elt('FrontmatterMark', 0, 3)];
        let end = 3;
        while (cx.nextLine()) {
          end = cx.lineStart + line.text.length;
          if (line.text !== '---') continue;
          marks.push(cx.elt('FrontmatterMark', cx.lineStart, end));
          cx.nextLine();
          break;
        }
        cx.addElement(cx.elt('Frontmatter', 0, end, marks));
        return true;
      },
    },
  ],
};
