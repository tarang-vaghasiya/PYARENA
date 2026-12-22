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

  const DEFAULT_FN_STARTER = "def solve(nums):\n    # Write your Python solution here\n    pass\n";
  const DEFAULT_STDIN_STARTER = "data = input().strip()\n# Print your output\n";

  const starterEditor = new PyEditor(document.getElementById("sir-starter-editor"), {
    value: DEFAULT_FN_STARTER,
  });

  const evalModeSelect = document.getElementById("q-eval-mode");
  const entryFnGroup = document.getElementById("entry-fn-group");
  const entryFnInput = document.getElementById("q-entry-fn");
  const tcHint = document.getElementById("tc-hint");
  const tcListEl = document.getElementById("tc-list");
  const pushAlert = document.getElementById("push-alert");

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function switchSirTab(tabName) {
    document.querySelectorAll("[data-sir-tab]").forEach((b) => {
      b.classList.toggle("active", b.dataset.sirTab === tabName);
    });
    document.getElementById("sir-tab-push").style.display = tabName === "push" ? "block" : "none";
    document.getElementById("sir-tab-manage").style.display = tabName === "manage" ? "block" : "none";
    document.getElementById("sir-tab-submissions").style.display = tabName === "submissions" ? "block" : "none";

    if (tabName === "manage") loadManageQuestions();
    if (tabName === "submissions") loadAllSubmissions();
  }

  document.querySelectorAll("[data-sir-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchSirTab(btn.dataset.sirTab));
  });

  function updateEvalModeUI() {
    const isFn = evalModeSelect.value === "function";
    entryFnGroup.style.display = isFn ? "block" : "none";
    tcHint.innerHTML = isFn
      ? "In Function mode, Input is Python arguments (e.g. <code>[1, 2], 3</code>) and Expected is a Python value (e.g. <code>[0, 1]</code>)."
      : "In Standard I/O mode, Input is passed to <code>stdin</code> and Expected matches printed <code>stdout</code>.";
  }

  evalModeSelect.addEventListener("change", () => {
    updateEvalModeUI();
    if (!document.getElementById("q-edit-id").value) {
      const cur = starterEditor.getValue().trim();
      if (cur === DEFAULT_FN_STARTER.trim() || cur === DEFAULT_STDIN_STARTER.trim() || !cur) {
        starterEditor.setValue(evalModeSelect.value === "function" ? DEFAULT_FN_STARTER : DEFAULT_STDIN_STARTER);
      }
    }
  });
  updateEvalModeUI();

  function addTestCaseRow(inp = "", exp = "", isSample = true) {
    const row = document.createElement("div");
    row.className = "tc-row";
    row.innerHTML = `
      <div class="grid-2">
        <div class="form-group" style="margin-bottom:8px;">
          <label class="form-label">Input</label>
          <textarea class="form-control tc-input" style="min-height:60px; font-family:var(--font-mono);" placeholder="Arguments or stdin">${escapeHtml(inp)}</textarea>
        </div>
        <div class="form-group" style="margin-bottom:8px;">
          <label class="form-label">Expected Output *</label>
          <textarea class="form-control tc-expected" style="min-height:60px; font-family:var(--font-mono);" placeholder="Expected return value or stdout">${escapeHtml(exp)}</textarea>
        </div>
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <label style="display:inline-flex; align-items:center; gap:6px; font-size:12.5px; color:var(--text-secondary); cursor:pointer;">
          <input type="checkbox" class="tc-sample" ${isSample ? "checked" : ""} />
          Sample Test Case (visible to students during Run)
        </label>
        <button type="button" class="btn btn-sm btn-danger btn-remove-tc">Remove</button>
      </div>
    `;
    row.querySelector(".btn-remove-tc").addEventListener("click", () => {
      if (tcListEl.children.length > 1) {
        row.remove();
      } else {
        showAlert("At least one test case is required.", "error");
      }
    });
    tcListEl.appendChild(row);
  }

  document.getElementById("btn-add-tc").addEventListener("click", () => addTestCaseRow("", "", false));

  function resetFormToCreate() {
    document.getElementById("q-edit-id").value = "";
    document.getElementById("form-heading").textContent = "Push New Python Question";
    document.getElementById("btn-save-question").textContent = "Push Question to Portal";
    document.getElementById("btn-cancel-edit").style.display = "none";
    document.getElementById("q-title").value = "";
    document.getElementById("q-difficulty").value = "Easy";
    document.getElementById("q-topic").value = "Python";
    evalModeSelect.value = "function";
    entryFnInput.value = "solve";
    document.getElementById("q-desc").value = "";
    document.getElementById("q-examples").value = "";
    document.getElementById("q-constraints").value = "";
    starterEditor.setValue(DEFAULT_FN_STARTER);
    updateEvalModeUI();
    tcListEl.innerHTML = "";
    addTestCaseRow("", "", true);
    addTestCaseRow("", "", false);
  }

  function showAlert(msg, type = "success") {
    pushAlert.textContent = msg;
    pushAlert.className = "alert " + (type === "error" ? "alert-error" : "alert-success");
    pushAlert.style.display = "block";
    pushAlert.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  document.getElementById("btn-cancel-edit").addEventListener("click", () => {
    pushAlert.style.display = "none";
    resetFormToCreate();
  });

  document.getElementById("question-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    pushAlert.style.display = "none";

    const editId = document.getElementById("q-edit-id").value;
    const testCases = Array.from(tcListEl.querySelectorAll(".tc-row")).map((row) => ({
      input_data: row.querySelector(".tc-input").value,
      expected_output: row.querySelector(".tc-expected").value,
      is_sample: row.querySelector(".tc-sample").checked,
    }));

    const payload = {
      title: document.getElementById("q-title").value.trim(),
      difficulty: document.getElementById("q-difficulty").value,
      topic: document.getElementById("q-topic").value.trim() || "Python",
      eval_mode: evalModeSelect.value,
      entry_function: entryFnInput.value.trim(),
      description: document.getElementById("q-desc").value.trim(),
      examples_text: document.getElementById("q-examples").value.trim(),
      constraints_text: document.getElementById("q-constraints").value.trim(),
      starter_code: starterEditor.getValue(),
      test_cases: testCases,
    };

    const saveBtn = document.getElementById("btn-save-question");
    saveBtn.disabled = true;

    try {
      const url = editId ? `/api/questions/${editId}` : "/api/questions";
      const method = editId ? "PUT" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showAlert(data.error || "Failed to save question.", "error");
      } else {
        showAlert(data.message || "Saved!", "success");
        resetFormToCreate();
        populateQuestionFilter();
      }
    } catch (err) {
      showAlert("Network error while saving question.", "error");
    } finally {
      saveBtn.disabled = false;
    }
  });

  function diffBadgeClass(diff) {
    if (diff === "Easy") return "badge-easy";
    if (diff === "Medium") return "badge-medium";
    return "badge-hard";
  }

  async function loadManageQuestions() {
    const tbody = document.getElementById("manage-questions-body");
    tbody.innerHTML = `<tr><td colspan="8" style="color:var(--text-muted);">Loading questions...</td></tr>`;
    const res = await fetch("/api/questions");
    const data = await res.json();
    const list = data.questions || [];

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="color:var(--text-muted);">No questions pushed yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = list
      .map(
        (q) => `
      <tr>
        <td>${q.id}</td>
        <td><strong>${escapeHtml(q.title)}</strong></td>
        <td><span class="badge ${diffBadgeClass(q.difficulty)}">${escapeHtml(q.difficulty)}</span></td>
        <td>${escapeHtml(q.topic)}</td>
        <td>${q.eval_mode === "function" ? `fn: ${escapeHtml(q.entry_function)}()` : "stdin"}</td>
        <td>${q.test_count}</td>
        <td>${q.accepted_submissions || 0} / ${q.total_submissions || 0}</td>
        <td style="display:flex; gap:6px;">
          <button type="button" class="btn btn-sm btn-edit-q" data-qid="${q.id}">Edit</button>
          <button type="button" class="btn btn-sm btn-danger btn-del-q" data-qid="${q.id}">Delete</button>
        </td>
      </tr>
    `
      )
      .join("");

    tbody.querySelectorAll(".btn-edit-q").forEach((btn) => {
      btn.addEventListener("click", () => startEditQuestion(Number(btn.dataset.qid)));
    });
    tbody.querySelectorAll(".btn-del-q").forEach((btn) => {
      btn.addEventListener("click", () => deleteQuestion(Number(btn.dataset.qid)));
    });
  }

  async function startEditQuestion(qid) {
    const res = await fetch(`/api/questions/${qid}`);
    const data = await res.json();
    if (!res.ok) return;
    const q = data.question;

    document.getElementById("q-edit-id").value = String(q.id);
    document.getElementById("form-heading").textContent = `Edit Question #${q.id}: ${q.title}`;
    document.getElementById("btn-save-question").textContent = "Update Question";
    document.getElementById("btn-cancel-edit").style.display = "inline-flex";

    document.getElementById("q-title").value = q.title;
    document.getElementById("q-difficulty").value = q.difficulty;
    document.getElementById("q-topic").value = q.topic;
    evalModeSelect.value = q.eval_mode;
    entryFnInput.value = q.entry_function || "";
    document.getElementById("q-desc").value = q.description;
    document.getElementById("q-examples").value = q.examples_text || "";
    document.getElementById("q-constraints").value = q.constraints_text || "";
    starterEditor.setValue(q.starter_code || "");
    updateEvalModeUI();

    tcListEl.innerHTML = "";
    (q.test_cases || []).forEach((tc) => {
      addTestCaseRow(tc.input_data, tc.expected_output, Boolean(tc.is_sample));
    });
    if (!q.test_cases || q.test_cases.length === 0) {
      addTestCaseRow("", "", true);
    }

    pushAlert.style.display = "none";
    switchSirTab("push");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteQuestion(qid) {
    if (!confirm(`Delete Question #${qid} and all its test cases and submissions?`)) return;
    const res = await fetch(`/api/questions/${qid}`, { method: "DELETE" });
    if (res.ok) {
      loadManageQuestions();
      populateQuestionFilter();
    }
  }

  async function populateQuestionFilter() {
    const select = document.getElementById("filter-sub-question");
    const curVal = select.value;
    const res = await fetch("/api/questions");
    const data = await res.json();
    const list = data.questions || [];
    select.innerHTML = `<option value="">All Questions</option>` + list.map((q) => `<option value="${q.id}">${q.id}. ${escapeHtml(q.title)}</option>`).join("");
    select.value = curVal;
  }

  async function loadAllSubmissions() {
    const tbody = document.getElementById("sir-submissions-body");
    const qid = document.getElementById("filter-sub-question").value;
    tbody.innerHTML = `<tr><td colspan="8" style="color:var(--text-muted);">Loading submissions...</td></tr>`;

    const url = qid ? `/api/submissions?question_id=${qid}` : "/api/submissions";
    const res = await fetch(url);
    const data = await res.json();
    const subs = data.submissions || [];

    if (!subs.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="color:var(--text-muted);">No student submissions yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = subs
      .map(
        (s) => `
      <tr>
        <td>${s.id}</td>
        <td><strong>${escapeHtml(s.username)}</strong></td>
        <td>${escapeHtml(s.question_title)}</td>
        <td><span class="badge ${s.status === "Accepted" ? "badge-easy" : "badge-hard"}">${escapeHtml(s.status)}</span></td>
        <td>${s.passed_count} / ${s.total_count}</td>
        <td>${s.runtime_ms} ms</td>
        <td style="font-size:12px; color:var(--text-secondary);">${escapeHtml(s.created_at)}</td>
        <td><button type="button" class="btn btn-sm btn-view-code" data-sid="${s.id}">View Code</button></td>
      </tr>
    `
      )
      .join("");

    tbody.querySelectorAll(".btn-view-code").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sub = subs.find((x) => x.id === Number(btn.dataset.sid));
        if (!sub) return;
        document.getElementById("modal-title").textContent = `${sub.username} — ${sub.question_title} (${sub.status})`;
        document.getElementById("modal-code").textContent = sub.code;
        document.getElementById("code-modal").classList.add("open");
      });
    });
  }

  document.getElementById("btn-close-modal").addEventListener("click", () => {
    document.getElementById("code-modal").classList.remove("open");
  });
  document.getElementById("code-modal").addEventListener("click", (e) => {
    if (e.target.id === "code-modal") {
      document.getElementById("code-modal").classList.remove("open");
    }
  });

  document.getElementById("btn-refresh-questions").addEventListener("click", loadManageQuestions);
  document.getElementById("btn-refresh-all-subs").addEventListener("click", loadAllSubmissions);
  document.getElementById("filter-sub-question").addEventListener("change", loadAllSubmissions);

  // Initialize
  resetFormToCreate();
  populateQuestionFilter();
})();
