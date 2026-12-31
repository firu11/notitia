<script setup lang="ts">
import { autocompletion } from '@codemirror/autocomplete';
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownKeymap, markdownLanguage } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import { Decoration, EditorView, MatchDecorator, ViewPlugin, drawSelection, keymap, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { Compartment, EditorState } from '@codemirror/state';
import { tags } from '@lezer/highlight';
import { formattingKeymap } from '../editor/formatting';
import { frontmatter } from '../editor/frontmatter';
import { livePreview } from '../editor/livePreview';
import { completePages, pageLinks, wikiLinks } from '../editor/wikiLinks';
import { settings } from '../lib/settings';

const props = defineProps<{ content: string; readonly?: boolean; highlight?: string; pages?: string[] }>();
const emit = defineEmits<{ change: [content: string]; open: [path: string] }>();
const host = useTemplateRef('host');
let view: EditorView | undefined;
let applyingProps = false;
const spellcheck = new Compartment();
const matches = new Compartment();
const links = new Compartment();
const pages = () => pageLinks.of({ paths: new Set(props.pages), open: (path) => emit('open', path) });
const attributes = () => EditorView.contentAttributes.of({ 'aria-label': 'Markdown editor', spellcheck: String(settings.spellcheck) });

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: 'var(--keyword)' },
  { tag: tags.string, color: 'var(--string)' },
  { tag: [tags.number, tags.bool], color: 'var(--number)' },
  { tag: tags.comment, color: 'var(--muted)' },
  { tag: [tags.function(tags.variableName), tags.typeName], color: 'var(--function)' },
]);

// pattern matches the sidebar search: literal and case-insensitive
const pattern = (query: string) => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');

function highlighter(query = '') {
  if (!query) return [];
  const decorator = new MatchDecorator({ regexp: pattern(query), decoration: Decoration.mark({ class: 'md-match' }) });
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorator.createDeco(view);
      }
      update(update: ViewUpdate) {
        this.decorations = decorator.updateDeco(update, this.decorations);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}

onMounted(() => {
  view = new EditorView({
    parent: host.value!,
    doc: props.content,
    extensions: [
      history(),
      drawSelection(),
      EditorView.lineWrapping,
      EditorView.darkTheme.of(true),
      markdown({ base: markdownLanguage, codeLanguages: languages, extensions: [frontmatter, wikiLinks] }),
      autocompletion({ override: [completePages], icons: false }),
      syntaxHighlighting(highlight),
      keymap.of([...formattingKeymap, ...markdownKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
      livePreview,
      spellcheck.of(attributes()),
      matches.of(highlighter(props.highlight)),
      links.of(pages()),
      EditorState.readOnly.of(props.readonly),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !applyingProps) emit('change', update.state.doc.toString());
      }),
    ],
  });
  // opening a page from a search jumps to its first match
  const first = props.highlight && pattern(props.highlight).exec(props.content);
  if (first) view.dispatch({ effects: EditorView.scrollIntoView(first.index, { y: 'center' }) });
});

watch(
  () => props.content,
  (content) => {
    if (!view || view.state.doc.toString() === content) return;
    applyingProps = true;
    // replace only the changed middle so a remote edit does not jump the cursor
    view.dispatch({ changes: editSpan(view.state.doc.toString(), content) });
    applyingProps = false;
  },
);

watch(
  () => settings.spellcheck,
  () => view?.dispatch({ effects: spellcheck.reconfigure(attributes()) }),
);

watch(
  () => props.highlight,
  (query) => view?.dispatch({ effects: matches.reconfigure(highlighter(query)) }),
);

// pages change on every save, so compare names
watch(
  () => props.pages?.join('\n'),
  () => view?.dispatch({ effects: links.reconfigure(pages()) }),
);

onBeforeUnmount(() => view?.destroy());

const low = (text: string, i: number) => {
  const code = text.charCodeAt(i);
  return code >= 0xdc00 && code <= 0xdfff;
};

// editSpan is the smallest replacement of before with after, on UTF-16 boundaries
function editSpan(before: string, after: string) {
  let from = 0;
  const max = Math.min(before.length, after.length);
  while (from < max && before.charCodeAt(from) === after.charCodeAt(from)) from++;
  let to = before.length;
  let end = after.length;
  while (to > from && end > from && before.charCodeAt(to - 1) === after.charCodeAt(end - 1)) {
    to--;
    end--;
  }
  if (from > 0 && (low(before, from) || low(after, from))) from--;
  if (low(before, to) || low(after, end)) {
    to++;
    end++;
  }
  return { from, to, insert: after.slice(from, end) };
}

defineExpose({ focus: () => view?.focus() });
</script>

<template>
  <div ref="host" class="markdown-editor" />
</template>

<style scoped>
.markdown-editor {
  max-width: var(--editor-width);
  margin: 0.75rem auto 5rem;
  padding: 0 1.75rem 0 5.5rem;
}

.markdown-editor :deep(.cm-editor) {
  font-size: var(--editor-size);

  &.cm-focused {
    outline: none;
  }

  .cm-scroller {
    font-family: var(--editor-font);
    line-height: 1.7;
    overflow: visible;
  }

  .cm-content {
    padding: 0 0 30vh;
    caret-color: var(--ink);
  }

  /* wrapped list lines hang under the text; the first line stays put */
  .cm-line {
    position: relative;
    padding: 0;
    text-indent: var(--list-indent, 0px) hanging;
  }

  .cm-selectionBackground {
    background: var(--selection) !important;
  }

  .cm-cursor {
    border-left-color: var(--accent);
    /* CodeMirror sets the height inline; scale around the center */
    transform: scaleY(1.3);
  }

  .md-heading {
    padding-block: 0.65em 0.35em;
    font-weight: 650;
    line-height: 1.4;
  }

  /* a leading heading sits right under the page header */
  .md-heading:first-child {
    padding-top: 0;

    .md-heading-marker {
      top: 0;
    }
  }

  .md-h1 {
    font-size: 1.8em;
  }
  .md-h2 {
    font-size: 1.5em;
  }
  .md-h3 {
    font-size: 1.25em;
  }
  .md-h4 {
    font-size: 1.1em;
  }

  /* sits in the left gutter so heading text never shifts */
  .md-heading-marker {
    position: absolute;
    right: 100%;
    top: 0.65em;
    color: var(--syntax);
    white-space: pre;
  }

  .md-marker-hidden {
    visibility: hidden;
  }
  /* Menlo has no weight above bold, so a stroke thickens it without changing the glyph width */
  .md-strong {
    color: var(--strong);
    font-weight: 700;
    -webkit-text-stroke: 0.025em;
  }
  .md-em {
    font-style: italic;
  }
  .md-strike {
    text-decoration: line-through;
  }
  .md-underline {
    text-decoration: underline;
    text-underline-offset: 0.1875rem;
  }

  .md-inline-code {
    border-radius: 0.125rem;
    background: var(--code);
  }

  .md-code-line {
    padding-inline: 0.75rem;
    background: var(--code);
  }
  .md-code-first {
    padding-top: 0.1rem;
    border-top-left-radius: 0.25rem;
    border-top-right-radius: 0.25rem;
  }
  .md-code-last {
    padding-bottom: 0.1rem;
    border-bottom-left-radius: 0.25rem;
    border-bottom-right-radius: 0.25rem;
  }

  .md-link {
    color: var(--accent);
    text-decoration: underline;
    text-underline-offset: 0.1875rem;
  }

  .md-link-missing {
    color: var(--muted);
    text-decoration-style: dotted;
  }

  &.md-open-links .md-link:not(.md-link-missing) {
    cursor: pointer;
  }

  .cm-tooltip {
    border: 1px solid var(--line);
    border-radius: 0.25rem;
    background: var(--control);
  }

  .cm-tooltip-autocomplete > ul {
    font-family: var(--mono);

    > li {
      padding: 0.125rem 0.5rem;
    }

    > li[aria-selected] {
      background: var(--selection);
      color: var(--ink);
    }
  }

  .md-quote {
    color: var(--muted);
    font-style: italic;
  }

  .md-bullet,
  .md-list-marker {
    display: inline-block;
    min-width: 1ch;
    color: var(--syntax);
    text-align: center;
  }

  .md-bullet {
    transform: scale(0.65);
  }

  .md-syntax,
  .md-syntax span {
    color: var(--syntax);
    font-weight: 400;
    -webkit-text-stroke: 0;
    font-style: normal;
    text-decoration: none;
  }

  .md-task-check {
    color: var(--accent);
  }

  /* same width as the "[ ]" it replaces */
  .md-checkbox {
    margin-inline: calc((3ch - 0.875rem) / 2);
  }

  .md-image {
    max-width: 100%;
    max-height: 31.25rem;
    object-fit: contain;
    vertical-align: middle;
  }

  /* scrolls sideways on narrow screens instead of squeezing columns */
  .md-table {
    overflow-x: auto;
    padding-block: 0.25rem;

    table {
      border-collapse: collapse;
      line-height: 1.5;
    }

    th,
    td {
      padding: 0.25rem 0.75rem;
      border: 1px solid var(--line);
      text-align: left;
    }

    th {
      font-weight: 650;
    }

    :is(th, td):focus {
      outline: none;
      background: var(--hover);
      caret-color: var(--accent);
    }
  }

  .md-match {
    border-radius: 0.125rem;
    background: color-mix(in oklch, var(--pending) 35%, transparent);
  }

  /* a hairline through the middle of the line, where the hidden --- sits */
  .md-rule-line {
    background: linear-gradient(var(--line), var(--line)) center / 100% 1px no-repeat;
  }
}

@media (max-width: 47.5rem) {
  .markdown-editor {
    margin-top: 0.75rem;
    padding: 0 1rem 0 2.5rem;
  }

  .markdown-editor :deep(.cm-editor) {
    font-size: calc(var(--editor-size) - 0.0625rem);
  }
}
</style>
