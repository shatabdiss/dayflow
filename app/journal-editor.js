import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, Link2, List, ListOrdered, Quote, Redo2, Strikethrough, Underline, Undo2 } from "lucide-react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import { safeJournalLink } from "./journal-model";

const extensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: { openOnClick: false, autolink: false, isAllowedUri: (url) => Boolean(safeJournalLink(url)) },
  }),
  TextAlign.configure({ types: ["heading", "paragraph"] }),
];

const marks = [
  ["bold", "Bold", Bold, "toggleBold"],
  ["italic", "Italic", Italic, "toggleItalic"],
  ["underline", "Underline", Underline, "toggleUnderline"],
  ["strike", "Strikethrough", Strikethrough, "toggleStrike"],
];
const blocks = [
  ["bulletList", "Bullet list", List, "toggleBulletList"],
  ["orderedList", "Numbered list", ListOrdered, "toggleOrderedList"],
  ["blockquote", "Blockquote", Quote, "toggleBlockquote"],
];
const alignments = [["left", AlignLeft], ["center", AlignCenter], ["right", AlignRight]];

function Tool({ label, active, disabled, onClick, children }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`flex min-h-9 min-w-9 items-center justify-center rounded-md px-1.5 text-sm font-semibold ${active
        ? "bg-teal-300/15 text-teal-200" : "text-slate-300 hover:bg-slate-700/70 hover:text-slate-100"}`}
    >
      {children}
    </button>
  );
}

export default function JournalEditor({ label, content, onChange, compact = false, autoFocus = false }) {
  const editor = useEditor({
    extensions,
    content,
    autofocus: autoFocus,
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: `journal-prose px-4 py-3 focus:outline-none ${compact ? "min-h-28" : "min-h-56"}`,
        role: "textbox", "aria-label": label, "aria-multiline": "true",
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getJSON()),
  });

  if (!editor) return <p role="status" className="text-sm text-slate-400">Opening editor…</p>;

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-slate-200">{label}</p>
      <div className="dashboard-field overflow-hidden rounded-xl focus-within:border-teal-500/60">
        <JournalToolbar editor={editor} label={label} />
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}

function JournalToolbar({ editor, label }) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor) return null;
      return {
        marks: Object.fromEntries([...marks, ...blocks, ["link"]].map(([name]) => [name, editor.isActive(name)])),
        headings: [1, 2, 3].map((level) => editor.isActive("heading", { level })),
        alignment: alignments.map(([textAlign]) => editor.isActive({ textAlign })),
        undo: editor.can().undo(),
        redo: editor.can().redo(),
        link: !editor.state.selection.empty || editor.isActive("link"),
      };
    },
  });

  function editLink() {
    const current = editor.getAttributes("link").href ?? "";
    const value = window.prompt("Enter an HTTPS, HTTP, or email link. Leave blank to remove the link.", current);
    if (value === null) return;
    if (!value.trim()) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    const url = safeJournalLink(value);
    if (!url) {
      window.alert("Enter a link starting with https://, http://, or mailto:.");
      return;
    }
    editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
  }

  if (!state) return null;

  return (
    <div role="group" aria-label={label + " formatting"} className="flex flex-wrap items-center gap-1 border-b border-slate-700 px-2 py-1.5">
      {marks.map(([name, title, Icon, command]) => (
        <Tool key={name} label={title} active={state.marks[name]} onClick={() => editor.chain().focus()[command]().run()}><Icon size={16} aria-hidden="true" /></Tool>
      ))}
      {[1, 2, 3].map((level, index) => (
        <Tool key={level} label={`Heading ${level}`} active={state.headings[index]} onClick={() => editor.chain().focus().toggleHeading({ level }).run()}>H{level}</Tool>
      ))}
      {blocks.map(([name, title, Icon, command]) => (
        <Tool key={name} label={title} active={state.marks[name]} onClick={() => editor.chain().focus()[command]().run()}><Icon size={16} aria-hidden="true" /></Tool>
      ))}
      {alignments.map(([name, Icon], index) => (
        <Tool key={name} label={name === "center" ? "Center text" : `Align ${name}`} active={state.alignment[index]} onClick={() => editor.chain().focus().setTextAlign(name).run()}><Icon size={16} aria-hidden="true" /></Tool>
      ))}
      <Tool label="Add or edit link" active={state.marks.link} disabled={!state.link} onClick={editLink}><Link2 size={16} aria-hidden="true" /></Tool>
      <Tool label="Undo" disabled={!state.undo} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={16} aria-hidden="true" /></Tool>
      <Tool label="Redo" disabled={!state.redo} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={16} aria-hidden="true" /></Tool>
    </div>
  );
}
