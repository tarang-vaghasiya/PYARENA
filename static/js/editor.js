(function (global) {
  const PY_KEYWORDS = new Set([
    "False", "None", "True", "and", "as", "assert", "async", "await",
    "break", "class", "continue", "def", "del", "elif", "else", "except",
    "finally", "for", "from", "global", "if", "import", "in", "is",
    "lambda", "nonlocal", "not", "or", "pass", "raise", "return", "try",
    "while", "with", "yield"
  ]);

  const PY_BUILTINS = new Set([
    "abs", "all", "any", "bin", "bool", "chr", "dict", "divmod", "enumerate",
    "filter", "float", "format", "frozenset", "hex", "input", "int",
    "isinstance", "len", "list", "map", "max", "min", "next", "oct",
    "ord", "pow", "print", "range", "repr", "reversed", "round", "set",
    "slice", "sorted", "str", "sum", "tuple", "type", "zip"
  ]);

  const TOKEN_REGEX =
    /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[^\n]*|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function highlightPython(code) {
    let out = "";
    let lastIndex = 0;
    TOKEN_REGEX.lastIndex = 0;

    let match;
    while ((match = TOKEN_REGEX.exec(code)) !== null) {
      if (match.index > lastIndex) {
        out += escapeHtml(code.slice(lastIndex, match.index));
      }
      const token = match[0];
      const escaped = escapeHtml(token);
      if (token.startsWith("#")) {
        out += `<span class="tok-com">${escaped}</span>`;
      } else if (token.startsWith('"') || token.startsWith("'")) {
        out += `<span class="tok-str">${escaped}</span>`;
      } else if (/^\d/.test(token)) {
        out += `<span class="tok-num">${escaped}</span>`;
      } else if (PY_KEYWORDS.has(token)) {
        out += `<span class="tok-kw">${escaped}</span>`;
      } else if (PY_BUILTINS.has(token)) {
        out += `<span class="tok-bi">${escaped}</span>`;
      } else {
        out += escaped;
      }
      lastIndex = TOKEN_REGEX.lastIndex;
    }
    if (lastIndex < code.length) {
      out += escapeHtml(code.slice(lastIndex));
    }
    if (code.endsWith("\n")) {
      out += " ";
    }
    return out;
  }

  class PyEditor {
    constructor(container, options = {}) {
      this.container = container;
      this.onChange = options.onChange || null;
      this.onRun = options.onRun || null;

      container.innerHTML = `
        <div class="py-editor-wrap">
          <div class="py-gutter" aria-hidden="true">1</div>
          <div class="py-editor-stage">
            <pre class="py-highlight" aria-hidden="true"></pre>
            <textarea class="py-textarea" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>
          </div>
        </div>
      `;

      this.gutter = container.querySelector(".py-gutter");
      this.highlightEl = container.querySelector(".py-highlight");
      this.textarea = container.querySelector(".py-textarea");

      this._bindEvents();
      this.setValue(options.value || "");
    }

    getValue() {
      return this.textarea.value;
    }

    setValue(code) {
      this.textarea.value = code || "";
      this._render();
    }

    _render() {
      const code = this.textarea.value;
      const lines = code.split("\n").length;
      let gutterHtml = "";
      for (let i = 1; i <= lines; i++) {
        gutterHtml += i + (i < lines ? "\n" : "");
      }
      this.gutter.textContent = gutterHtml;
      this.highlightEl.innerHTML = highlightPython(code);
    }

    _syncScroll() {
      this.highlightEl.scrollTop = this.textarea.scrollTop;
      this.highlightEl.scrollLeft = this.textarea.scrollLeft;
      this.gutter.scrollTop = this.textarea.scrollTop;
    }

    _bindEvents() {
      this.textarea.addEventListener("input", () => {
        this._render();
        if (this.onChange) this.onChange(this.textarea.value);
      });

      this.textarea.addEventListener("scroll", () => this._syncScroll());

      this.textarea.addEventListener("keydown", (e) => {
        const ta = this.textarea;

        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          if (this.onRun) this.onRun();
          return;
        }

        if (e.key === "Tab") {
          e.preventDefault();
          const start = ta.selectionStart;
          const end = ta.selectionEnd;
          const val = ta.value;

          if (start === end && !e.shiftKey) {
            ta.value = val.slice(0, start) + "    " + val.slice(end);
            ta.selectionStart = ta.selectionEnd = start + 4;
          } else {
            const lineStart = val.lastIndexOf("\n", start - 1) + 1;
            const lineEndIdx = val.indexOf("\n", end);
            const blockEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
            const block = val.slice(lineStart, blockEnd);
            const lines = block.split("\n");

            let newLines;
            let deltaStart = 0;
            let deltaEnd = 0;

            if (e.shiftKey) {
              newLines = lines.map((line, i) => {
                const match = line.match(/^ {1,4}/);
                const removed = match ? match[0].length : 0;
                if (i === 0) deltaStart -= removed;
                deltaEnd -= removed;
                return line.slice(removed);
              });
            } else {
              newLines = lines.map((line, i) => {
                if (i === 0) deltaStart += 4;
                deltaEnd += 4;
                return "    " + line;
              });
            }

            const replaced = newLines.join("\n");
            ta.value = val.slice(0, lineStart) + replaced + val.slice(blockEnd);
            ta.selectionStart = Math.max(lineStart, start + deltaStart);
            ta.selectionEnd = Math.max(ta.selectionStart, end + deltaEnd);
          }

          this._render();
          if (this.onChange) this.onChange(ta.value);
          return;
        }

        if (e.key === "Enter") {
          e.preventDefault();
          const start = ta.selectionStart;
          const end = ta.selectionEnd;
          const val = ta.value;
          const lineStart = val.lastIndexOf("\n", start - 1) + 1;
          const currentLineBeforeCursor = val.slice(lineStart, start);
          const indentMatch = currentLineBeforeCursor.match(/^\s*/);
          let indent = indentMatch ? indentMatch[0] : "";
          if (currentLineBeforeCursor.trimEnd().endsWith(":")) {
            indent += "    ";
          }
          const insert = "\n" + indent;
          ta.value = val.slice(0, start) + insert + val.slice(end);
          ta.selectionStart = ta.selectionEnd = start + insert.length;
          this._render();
          this._syncScroll();
          if (this.onChange) this.onChange(ta.value);
        }
      });
    }
  }

  global.PyEditor = PyEditor;
})(window);
