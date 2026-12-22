(function () {
  // Theme initialization
  const savedTheme = localStorage.getItem("pyarena_theme") || "dark";
  document.documentElement.setAttribute("data-theme", savedTheme);
  const themeBtn = document.getElementById("btn-theme-toggle");
  function updateThemeLabel() {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    themeBtn.textContent = cur === "dark" ? "Light Theme" : "Dark Theme";
  }
  updateThemeLabel();
  themeBtn.addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "dark";
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("pyarena_theme", next);
    updateThemeLabel();
  });

  // State
  let questions = [];
  let currentQuestion = null;
  let currentSampleCases = [];
  let lastResultData = null;
  let selectedCaseIndex = 0;

  // Editor
  const editor = new PyEditor(document.getElementById("editor-mount"), {
    value: "",
    onChange: (val) => {
      if (currentQuestion) {
        localStorage.setItem(`pyarena_draft_${currentQuestion.id}`, val);
      }
    },
    onRun: () => runSampleCases(),
  });

  // Resizable Splitters
  const splitMain = document.getElementById("split-main");
  const paneLeft = document.getElementById("pane-left");
  const resizerV = document.getElementById("resizer-v");
  const paneRight = document.getElementById("pane-right");
  const paneRightTop = document.getElementById("pane-right-top");
  const resizerH = document.getElementById("resizer-h");

  resizerV.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = paneLeft.getBoundingClientRect().width;
    const totalWidth = splitMain.getBoundingClientRect().width;

    function onMove(ev) {
      const dx = ev.clientX - startX;
      const pct = Math.min(70, Math.max(25, ((startWidth + dx) / totalWidth) * 100));
      paneLeft.style.width = `${pct}%`;
    }
    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });

  resizerH.addEventListener("mousedown", (e) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = paneRightTop.getBoundingClientRect().height;
    const totalH = paneRight.getBoundingClientRect().height;

    function onMove(ev) {
      const dy = ev.clientY - startY;
      const pct = Math.min(78, Math.max(25, ((startH + dy) / totalH) * 100));
      paneRightTop.style.height = `${pct}%`;
    }
    function onUp() {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  });

  // Left tabs
  document.querySelectorAll("[data-left-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.leftTab;
      document.querySelectorAll("[data-left-tab]").forEach((b) => b.classList.toggle("active", b === btn));
      document.getElementById("left-tab-description").style.display = tab === "description" ? "block" : "none";
      document.getElementById("left-tab-submissions").style.display = tab === "submissions" ? "block" : "none";
      if (tab === "submissions" && currentQuestion) {
        loadSubmissions(currentQuestion.id);
      }
    });
  });

  // Output tabs
  function switchOutTab(tab) {
    document.querySelectorAll("[data-out-tab]").forEach((b) => b.classList.toggle("active", b.dataset.outTab === tab));
    document.getElementById("out-tab-result").style.display = tab === "result" ? "block" : "none";
    document.getElementById("out-tab-samples").style.display = tab === "samples" ? "block" : "none";
    document.getElementById("out-tab-console").style.display = tab === "console" ? "block" : "none";
  }
  document.querySelectorAll("[data-out-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchOutTab(btn.dataset.outTab));
  });

  // Drawer
  const drawerBackdrop = document.getElementById("drawer-backdrop");
  const drawerPanel = document.getElementById("drawer-panel");
  const drawerSearch = document.getElementById("drawer-search");

  function openDrawer() {
    drawerBackdrop.classList.add("open");
    drawerPanel.classList.add("open");
    renderDrawerList();
  }
  function closeDrawer() {
    drawerBackdrop.classList.remove("open");
    drawerPanel.classList.remove("open");
  }

  document.getElementById("btn-open-drawer").addEventListener("click", openDrawer);
  document.getElementById("btn-close-drawer").addEventListener("click", closeDrawer);
  drawerBackdrop.addEventListener("click", closeDrawer);
  drawerSearch.addEventListener("input", renderDrawerList);

  function diffBadgeClass(diff) {
    if (diff === "Easy") return "badge-easy";
    if (diff === "Medium") return "badge-medium";
    return "badge-hard";
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function formatInlineCode(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  function renderDrawerList() {
    const listEl = document.getElementById("drawer-list");
    const q = drawerSearch.value.trim().toLowerCase();
    const filtered = questions.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q) ||
        item.difficulty.toLowerCase().includes(q)
    );

    if (!filtered.length) {
      listEl.innerHTML = `<div style="color:var(--text-muted); padding:12px;">No matching questions found.</div>`;
      return;
    }

    listEl.innerHTML = filtered
      .map((item) => {
        const isActive = currentQuestion && currentQuestion.id === item.id;
        const statusColor =
          item.student_status === "Solved"
            ? "var(--green)"
            : item.student_status === "Attempted"
            ? "var(--amber)"
            : "var(--text-muted)";
        return `
          <button type="button" class="problem-list-item ${isActive ? "active" : ""}" data-qid="${item.id}">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:4px;">
              <strong style="font-size:13.5px;">${item.id}. ${escapeHtml(item.title)}</strong>
              <span class="badge ${diffBadgeClass(item.difficulty)}">${escapeHtml(item.difficulty)}</span>
            </div>
            <div style="display:flex; justify-content:space-between; font-size:12px; color:var(--text-secondary);">
              <span>${escapeHtml(item.topic)}</span>
              <span style="color:${statusColor}; font-weight:600;">${escapeHtml(item.student_status)}</span>
            </div>
          </button>
        `;
      })
      .join("");

    listEl.querySelectorAll(".problem-list-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const qid = Number(btn.dataset.qid);
        closeDrawer();
        selectQuestion(qid);
      });
    });
  }

  async function fetchQuestions(keepCurrentId = true) {
    const res = await fetch("/api/questions");
    const data = await res.json();
    questions = data.questions || [];
    const solvedCount = questions.filter((q) => q.student_status === "Solved").length;
    document.getElementById("progress-badge").textContent = `Solved ${solvedCount} / ${questions.length}`;

    if (!questions.length) {
      document.getElementById("prob-title").textContent = "No questions available yet";
      document.getElementById("prob-desc").textContent = "Ask Sir to push Python questions from the Sir portal.";
      return;
    }

    if (keepCurrentId && currentQuestion) {
      const updated = questions.find((q) => q.id === currentQuestion.id);
      if (updated) {
        updateStatusBadge(updated.student_status);
      }
    } else {
      const lastId = Number(localStorage.getItem("pyarena_last_qid"));
      const initial = questions.find((q) => q.id === lastId) || questions[0];
      await selectQuestion(initial.id);
    }
    renderDrawerList();
  }

  function updateStatusBadge(status) {
    const el = document.getElementById("prob-status");
    el.textContent = status || "Unsolved";
    el.className = "badge " + (status === "Solved" ? "badge-easy" : status === "Attempted" ? "badge-medium" : "badge-neutral");
  }

  async function selectQuestion(qid) {
    const res = await fetch(`/api/questions/${qid}`);
    const data = await res.json();
    if (!res.ok) return;

    const q = data.question;
    currentQuestion = q;
    currentSampleCases = q.test_cases || [];
    localStorage.setItem("pyarena_last_qid", String(q.id));

    const summary = questions.find((item) => item.id === q.id);
    updateStatusBadge(summary ? summary.student_status : "Unsolved");

    document.getElementById("prob-title").textContent = `${q.id}. ${q.title}`;
    const diffEl = document.getElementById("prob-diff");
    diffEl.textContent = q.difficulty;
    diffEl.className = `badge ${diffBadgeClass(q.difficulty)}`;
    document.getElementById("prob-topic").textContent = q.topic;
    document.getElementById("problem-mode-badge").textContent =
      q.eval_mode === "function" ? `Function: ${q.entry_function}()` : "Standard I/O";

    const fnBadge = document.getElementById("entry-fn-badge");
    if (q.eval_mode === "function" && q.entry_function) {
      fnBadge.style.display = "inline-flex";
      fnBadge.textContent = `def ${q.entry_function}(...)`;
    } else {
      fnBadge.style.display = "none";
    }

    document.getElementById("prob-desc").innerHTML = formatInlineCode(q.description);

    const exWrap = document.getElementById("prob-examples-wrap");
    if (q.examples_text && q.examples_text.trim()) {
      exWrap.style.display = "block";
      document.getElementById("prob-examples").textContent = q.examples_text;
    } else {
      exWrap.style.display = "none";
    }

    const conWrap = document.getElementById("prob-constraints-wrap");
    if (q.constraints_text && q.constraints_text.trim()) {
      conWrap.style.display = "block";
      document.getElementById("prob-constraints").textContent = q.constraints_text;
    } else {
      conWrap.style.display = "none";
    }

    // Restore saved draft or starter code
    const draft = localStorage.getItem(`pyarena_draft_${q.id}`);
    editor.setValue(draft !== null ? draft : q.starter_code);

    // Render sample cases tab
    renderSampleCasesTab();
    document.getElementById("out-tab-result").innerHTML = `
      <div style="color:var(--text-muted); font-size:13px;">
        Click <strong>Run</strong> (or <code>Ctrl+Enter</code>) to test against ${currentSampleCases.length} sample case(s), or <strong>Submit</strong> to judge all ${q.total_test_cases || currentSampleCases.length} test case(s).
      </div>
    `;
    document.getElementById("out-runtime-label").textContent = "Ready";

    // Refresh submissions tab if currently open
    if (document.getElementById("left-tab-submissions").style.display !== "none") {
      loadSubmissions(q.id);
    }
    renderDrawerList();
  }

  function renderSampleCasesTab() {
    const container = document.getElementById("sample-cases-view");
    if (!currentSampleCases.length) {
      container.innerHTML = `<div style="color:var(--text-muted);">No sample test cases configured.</div>`;
      return;
    }
    container.innerHTML = currentSampleCases
      .map(
        (tc, i) => `
      <div class="io-box">
        <div class="io-label">Sample Case ${i + 1} — Input</div>
        <pre class="io-pre">${escapeHtml(tc.input_data || "(empty)")}</pre>
        <div class="io-label" style="margin-top:8px;">Expected Output</div>
        <pre class="io-pre">${escapeHtml(tc.expected_output)}</pre>
      </div>
    `
      )
      .join("");
  }

  function renderTestResult(data, isSubmission) {
    lastResultData = data;
    selectedCaseIndex = 0;
    const container = document.getElementById("out-tab-result");
    const results = data.results || [];
    const status = data.status || "Done";
    const isOk = status === "Accepted";
    const bannerCls = isOk ? "verdict-accepted" : status === "Time Limit Exceeded" ? "verdict-warn" : "verdict-error";

    document.getElementById("out-runtime-label").textContent = `${data.runtime_ms ?? 0} ms`;

    let html = `
      <div class="verdict-banner ${bannerCls}">
        <div>
          <strong style="font-size:15px;">${escapeHtml(status)}</strong>
          <span style="margin-left:8px; font-size:12.5px; opacity:0.9;">
            ${data.passed_count} / ${data.total_count} test cases passed
            ${isSubmission ? " (Submitted)" : " (Sample Run)"}
          </span>
        </div>
        <span style="font-size:12px; font-weight:600;">${data.runtime_ms ?? 0} ms</span>
      </div>
    `;

    if (results.length > 0) {
      html += `<div class="case-pills" id="result-case-pills">`;
      results.forEach((r, idx) => {
        html += `
          <button type="button" class="case-pill ${idx === 0 ? "active" : ""}" data-idx="${idx}">
            <span class="${r.passed ? "dot-pass" : "dot-fail"}"></span>
            Case ${r.index}${r.is_sample ? "" : " (Hidden)"}
          </button>
        `;
      });
      html += `</div><div id="result-case-detail"></div>`;
    }

    container.innerHTML = html;

    function showCaseDetail(idx) {
      selectedCaseIndex = idx;
      container.querySelectorAll(".case-pill").forEach((b) => b.classList.toggle("active", Number(b.dataset.idx) === idx));
      const r = results[idx];
      const detail = document.getElementById("result-case-detail");
      if (!r) return;

      let detailHtml = `
        <div style="display:flex; gap:10px; align-items:center; margin-bottom:10px; font-size:12.5px;">
          <span class="badge ${r.passed ? "badge-easy" : "badge-hard"}">${escapeHtml(r.status)}</span>
          <span style="color:var(--text-muted);">Runtime: ${r.runtime_ms} ms</span>
        </div>
        <div class="io-box">
          <div class="io-label">Input</div>
          <pre class="io-pre">${escapeHtml(r.input || "(empty)")}</pre>
        </div>
      `;

      if (r.stdout) {
        detailHtml += `
          <div class="io-box">
            <div class="io-label">Stdout (print output)</div>
            <pre class="io-pre">${escapeHtml(r.stdout)}</pre>
          </div>
        `;
      }

      if (r.stderr) {
        detailHtml += `
          <div class="io-box" style="border-color:rgba(239,68,68,0.4);">
            <div class="io-label" style="color:var(--red);">Error / Traceback</div>
            <pre class="io-pre" style="color:var(--red);">${escapeHtml(r.stderr)}</pre>
          </div>
        `;
      } else {
        detailHtml += `
          <div class="grid-2">
            <div class="io-box">
              <div class="io-label">Your Output</div>
              <pre class="io-pre">${escapeHtml(r.actual)}</pre>
            </div>
            <div class="io-box">
              <div class="io-label">Expected Output</div>
              <pre class="io-pre">${escapeHtml(r.expected)}</pre>
            </div>
          </div>
        `;
      }
      detail.innerHTML = detailHtml;
    }

    container.querySelectorAll(".case-pill").forEach((btn) => {
      btn.addEventListener("click", () => showCaseDetail(Number(btn.dataset.idx)));
    });
    if (results.length > 0) {
      showCaseDetail(0);
    }
  }

  async function runSampleCases() {
    if (!currentQuestion) return;
    const btnRun = document.getElementById("btn-run-code");
    const btnSub = document.getElementById("btn-submit-code");
    btnRun.disabled = true;
    btnSub.disabled = true;
    btnRun.textContent = "Running...";
    switchOutTab("result");
    document.getElementById("out-tab-result").innerHTML = `<div style="color:var(--text-secondary);">Running sample test cases...</div>`;

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "samples",
          question_id: currentQuestion.id,
          code: editor.getValue(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        document.getElementById("out-tab-result").innerHTML = `<div class="alert alert-error">${escapeHtml(data.error || "Run failed")}</div>`;
      } else {
        renderTestResult(data, false);
      }
    } catch (err) {
      document.getElementById("out-tab-result").innerHTML = `<div class="alert alert-error">Network error while running code.</div>`;
    } finally {
      btnRun.disabled = false;
      btnSub.disabled = false;
      btnRun.innerHTML = "&#9654; Run";
    }
  }

  async function submitSolution() {
    if (!currentQuestion) return;
    const btnRun = document.getElementById("btn-run-code");
    const btnSub = document.getElementById("btn-submit-code");
    btnRun.disabled = true;
    btnSub.disabled = true;
    btnSub.textContent = "Judging...";
    switchOutTab("result");
    document.getElementById("out-tab-result").innerHTML = `<div style="color:var(--text-secondary);">Evaluating all test cases...</div>`;

    try {
      const res = await fetch("/api/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question_id: currentQuestion.id,
          code: editor.getValue(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        document.getElementById("out-tab-result").innerHTML = `<div class="alert alert-error">${escapeHtml(data.error || "Submit failed")}</div>`;
      } else {
        renderTestResult(data, true);
        await fetchQuestions(true);
        if (document.getElementById("left-tab-submissions").style.display !== "none") {
          loadSubmissions(currentQuestion.id);
        }
      }
    } catch (err) {
      document.getElementById("out-tab-result").innerHTML = `<div class="alert alert-error">Network error while submitting.</div>`;
    } finally {
      btnRun.disabled = false;
      btnSub.disabled = false;
      btnSub.textContent = "Submit";
    }
  }

  async function runCustomConsole() {
    const outEl = document.getElementById("custom-console-output");
    const stdinVal = document.getElementById("custom-stdin").value;
    outEl.innerHTML = `<div style="color:var(--text-secondary);">Executing script...</div>`;

    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "custom",
          code: editor.getValue(),
          custom_stdin: stdinVal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        outEl.innerHTML = `<div class="alert alert-error">${escapeHtml(data.error || "Execution error")}</div>`;
        return;
      }
      document.getElementById("out-runtime-label").textContent = `${data.runtime_ms ?? 0} ms`;
      outEl.innerHTML = `
        <div class="io-box">
          <div class="io-label">Status: ${escapeHtml(data.status)} (${data.runtime_ms} ms)</div>
          <pre class="io-pre">${escapeHtml(data.stdout || "(no stdout)")}</pre>
        </div>
        ${
          data.stderr
            ? `<div class="io-box" style="border-color:rgba(239,68,68,0.4);">
                 <div class="io-label" style="color:var(--red);">Stderr</div>
                 <pre class="io-pre" style="color:var(--red);">${escapeHtml(data.stderr)}</pre>
               </div>`
            : ""
        }
      `;
    } catch (err) {
      outEl.innerHTML = `<div class="alert alert-error">Network error.</div>`;
    }
  }

  async function loadSubmissions(qid) {
    const listEl = document.getElementById("submissions-list");
    listEl.innerHTML = `<div style="color:var(--text-muted);">Loading submissions...</div>`;
    try {
      const res = await fetch(`/api/submissions?question_id=${qid}`);
      const data = await res.json();
      const subs = data.submissions || [];
      if (!subs.length) {
        listEl.innerHTML = `<div style="color:var(--text-muted);">No submissions yet for this problem.</div>`;
        return;
      }
      listEl.innerHTML = subs
        .map(
          (s) => `
        <div class="io-box" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
          <div>
            <span class="badge ${s.status === "Accepted" ? "badge-easy" : "badge-hard"}">${escapeHtml(s.status)}</span>
            <span style="margin-left:8px; font-size:12.5px; color:var(--text-secondary);">
              ${s.passed_count}/${s.total_count} passed &bull; ${s.runtime_ms} ms
            </span>
            <div style="font-size:11.5px; color:var(--text-muted); margin-top:4px;">${escapeHtml(s.created_at)}</div>
          </div>
          <button type="button" class="btn btn-sm load-sub-btn" data-sub-id="${s.id}">Load Code</button>
        </div>
      `
        )
        .join("");

      listEl.querySelectorAll(".load-sub-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const found = subs.find((item) => item.id === Number(btn.dataset.subId));
          if (found) {
            editor.setValue(found.code);
            if (currentQuestion) {
              localStorage.setItem(`pyarena_draft_${currentQuestion.id}`, found.code);
            }
          }
        });
      });
    } catch (err) {
      listEl.innerHTML = `<div class="alert alert-error">Failed to load submissions.</div>`;
    }
  }

  // Controls
  document.getElementById("btn-run-code").addEventListener("click", runSampleCases);
  document.getElementById("btn-submit-code").addEventListener("click", submitSolution);
  document.getElementById("btn-run-custom").addEventListener("click", runCustomConsole);
  document.getElementById("btn-refresh-subs").addEventListener("click", () => {
    if (currentQuestion) loadSubmissions(currentQuestion.id);
  });

  document.getElementById("btn-reset-code").addEventListener("click", () => {
    if (!currentQuestion) return;
    localStorage.removeItem(`pyarena_draft_${currentQuestion.id}`);
    editor.setValue(currentQuestion.starter_code);
  });

  document.getElementById("btn-prev-q").addEventListener("click", () => {
    if (!questions.length || !currentQuestion) return;
    const idx = questions.findIndex((q) => q.id === currentQuestion.id);
    const prevIdx = (idx - 1 + questions.length) % questions.length;
    selectQuestion(questions[prevIdx].id);
  });

  document.getElementById("btn-next-q").addEventListener("click", () => {
    if (!questions.length || !currentQuestion) return;
    const idx = questions.findIndex((q) => q.id === currentQuestion.id);
    const nextIdx = (idx + 1) % questions.length;
    selectQuestion(questions[nextIdx].id);
  });

  // Boot
  fetchQuestions(false);
})();
