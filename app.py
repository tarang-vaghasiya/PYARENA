import json
import os
from functools import wraps
from flask import Flask, jsonify, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash

from db import get_db, init_db, slugify, utc_now
from runner import evaluate_test_cases, run_custom_python

app = Flask(__name__)
app.secret_key = os.environ.get("PYPORTAL_SECRET", "pyportal-dev-secret-key-2026")

# Initialize database on startup
init_db()


def current_user():
    uid = session.get("user_id")
    if not uid:
        return None
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, username, role, display_name FROM users WHERE id = ?",
            (uid,),
        ).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def login_required(role=None):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = current_user()
            if not user:
                if request.path.startswith("/api/"):
                    return jsonify({"error": "Authentication required"}), 401
                return redirect(url_for("login_page"))
            if role and user["role"] != role:
                if request.path.startswith("/api/"):
                    return jsonify({"error": "Forbidden for your role"}), 403
                return redirect(url_for("index"))
            return fn(*args, **kwargs)

        return wrapper

    return decorator


@app.route("/")
def index():
    user = current_user()
    if not user:
        return redirect(url_for("login_page"))
    if user["role"] == "sir":
        return redirect(url_for("sir_portal"))
    return redirect(url_for("student_portal"))


@app.route("/login", methods=["GET"])
def login_page():
    user = current_user()
    if user:
        return redirect(url_for("index"))
    return render_template("login.html")


@app.route("/api/login", methods=["POST"])
def api_login():
    data = request.get_json(silent=True) or {}
    role = (data.get("role") or "").strip().lower()
    username = (data.get("username") or "").strip()
    password = data.get("password") or ""

    if role not in ("sir", "student"):
        return jsonify({"error": "Please select a valid role (Sir or Student)."}), 400
    if not username or not password:
        return jsonify({"error": "Username and password are required."}), 400

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, username, password_hash, role, display_name FROM users WHERE username = ? AND role = ?",
            (username, role),
        ).fetchone()
        if not row or not check_password_hash(row["password_hash"], password):
            return jsonify({"error": "Invalid username or password for the selected portal."}), 401

        session["user_id"] = row["id"]
        session["role"] = row["role"]
        redirect_url = url_for("sir_portal") if row["role"] == "sir" else url_for("student_portal")
        return jsonify(
            {
                "ok": True,
                "user": {
                    "id": row["id"],
                    "username": row["username"],
                    "role": row["role"],
                    "display_name": row["display_name"],
                },
                "redirect": redirect_url,
            }
        )
    finally:
        conn.close()


@app.route("/logout", methods=["POST", "GET"])
def logout():
    session.clear()
    return redirect(url_for("login_page"))


@app.route("/student")
@login_required(role="student")
def student_portal():
    user = current_user()
    return render_template("student.html", user=user)


@app.route("/sir")
@login_required(role="sir")
def sir_portal():
    user = current_user()
    return render_template("sir.html", user=user)


# -------------------- QUESTIONS API --------------------


@app.route("/api/questions", methods=["GET"])
@login_required()
def api_list_questions():
    user = current_user()
    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT q.id, q.title, q.slug, q.difficulty, q.topic, q.eval_mode,
                   q.entry_function, q.created_at, q.updated_at,
                   (SELECT COUNT(*) FROM test_cases tc WHERE tc.question_id = q.id) AS test_count
            FROM questions q
            ORDER BY q.id ASC
            """
        ).fetchall()

        questions = []
        for r in rows:
            q_dict = dict(r)
            if user["role"] == "student":
                sub_rows = conn.execute(
                    "SELECT status FROM submissions WHERE question_id = ? AND user_id = ?",
                    (r["id"], user["id"]),
                ).fetchall()
                statuses = {s["status"] for s in sub_rows}
                if "Accepted" in statuses:
                    q_dict["student_status"] = "Solved"
                elif sub_rows:
                    q_dict["student_status"] = "Attempted"
                else:
                    q_dict["student_status"] = "Unsolved"
            else:
                sub_stats = conn.execute(
                    """
                    SELECT COUNT(*) AS total_subs,
                           SUM(CASE WHEN status = 'Accepted' THEN 1 ELSE 0 END) AS accepted_subs
                    FROM submissions WHERE question_id = ?
                    """,
                    (r["id"],),
                ).fetchone()
                q_dict["total_submissions"] = sub_stats["total_subs"] or 0
                q_dict["accepted_submissions"] = sub_stats["accepted_subs"] or 0
            questions.append(q_dict)

        return jsonify({"questions": questions})
    finally:
        conn.close()


@app.route("/api/questions/<int:qid>", methods=["GET"])
@login_required()
def api_get_question(qid):
    user = current_user()
    conn = get_db()
    try:
        q_row = conn.execute("SELECT * FROM questions WHERE id = ?", (qid,)).fetchone()
        if not q_row:
            return jsonify({"error": "Question not found"}), 404

        question = dict(q_row)
        if user["role"] == "sir":
            tc_rows = conn.execute(
                "SELECT id, input_data, expected_output, is_sample, order_index FROM test_cases WHERE question_id = ? ORDER BY order_index ASC, id ASC",
                (qid,),
            ).fetchall()
        else:
            tc_rows = conn.execute(
                "SELECT id, input_data, expected_output, is_sample, order_index FROM test_cases WHERE question_id = ? AND is_sample = 1 ORDER BY order_index ASC, id ASC",
                (qid,),
            ).fetchall()
            total_tc = conn.execute(
                "SELECT COUNT(*) AS cnt FROM test_cases WHERE question_id = ?",
                (qid,),
            ).fetchone()["cnt"]
            question["total_test_cases"] = total_tc

        question["test_cases"] = [dict(t) for t in tc_rows]
        return jsonify({"question": question})
    finally:
        conn.close()


@app.route("/api/questions", methods=["POST"])
@login_required(role="sir")
def api_create_question():
    user = current_user()
    data = request.get_json(silent=True) or {}

    title = (data.get("title") or "").strip()
    difficulty = (data.get("difficulty") or "Easy").strip()
    topic = (data.get("topic") or "Python").strip() or "Python"
    description = (data.get("description") or "").strip()
    examples_text = (data.get("examples_text") or "").strip()
    constraints_text = (data.get("constraints_text") or "").strip()
    eval_mode = (data.get("eval_mode") or "function").strip()
    entry_function = (data.get("entry_function") or "").strip()
    starter_code = data.get("starter_code") or ""
    test_cases = data.get("test_cases") or []

    if not title:
        return jsonify({"error": "Question title is required."}), 400
    if difficulty not in ("Easy", "Medium", "Hard"):
        return jsonify({"error": "Difficulty must be Easy, Medium, or Hard."}), 400
    if not description:
        return jsonify({"error": "Problem statement description is required."}), 400
    if eval_mode not in ("function", "stdin"):
        return jsonify({"error": "Evaluation mode must be 'function' or 'stdin'."}), 400
    if eval_mode == "function" and not entry_function:
        return jsonify({"error": "Function name is required in Function mode."}), 400
    if not starter_code.strip():
        return jsonify({"error": "Starter code is required."}), 400
    if not isinstance(test_cases, list) or len(test_cases) == 0:
        return jsonify({"error": "Please provide at least one test case."}), 400

    cleaned_tcs = []
    for idx, tc in enumerate(test_cases):
        inp = str(tc.get("input_data", ""))
        exp = str(tc.get("expected_output", ""))
        is_sample = 1 if tc.get("is_sample", True) else 0
        if not exp.strip():
            return jsonify({"error": f"Test case #{idx + 1} is missing expected output."}), 400
        cleaned_tcs.append((inp, exp, is_sample, idx))

    now = utc_now()
    conn = get_db()
    try:
        cur = conn.execute(
            """
            INSERT INTO questions (
                title, slug, difficulty, topic, description,
                examples_text, constraints_text, eval_mode,
                entry_function, starter_code, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                title,
                slugify(title),
                difficulty,
                topic,
                description,
                examples_text,
                constraints_text,
                eval_mode,
                entry_function if eval_mode == "function" else "",
                starter_code,
                user["id"],
                now,
                now,
            ),
        )
        qid = cur.lastrowid
        for inp, exp, is_sample, idx in cleaned_tcs:
            conn.execute(
                """
                INSERT INTO test_cases (question_id, input_data, expected_output, is_sample, order_index)
                VALUES (?, ?, ?, ?, ?)
                """,
                (qid, inp, exp, is_sample, idx),
            )
        conn.commit()
        return jsonify({"ok": True, "id": qid, "message": "Question pushed successfully!"}), 201
    finally:
        conn.close()


@app.route("/api/questions/<int:qid>", methods=["PUT"])
@login_required(role="sir")
def api_update_question(qid):
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    difficulty = (data.get("difficulty") or "Easy").strip()
    topic = (data.get("topic") or "Python").strip() or "Python"
    description = (data.get("description") or "").strip()
    examples_text = (data.get("examples_text") or "").strip()
    constraints_text = (data.get("constraints_text") or "").strip()
    eval_mode = (data.get("eval_mode") or "function").strip()
    entry_function = (data.get("entry_function") or "").strip()
    starter_code = data.get("starter_code") or ""
    test_cases = data.get("test_cases") or []

    if not title or not description or not starter_code.strip():
        return jsonify({"error": "Title, description, and starter code are required."}), 400
    if difficulty not in ("Easy", "Medium", "Hard"):
        return jsonify({"error": "Invalid difficulty."}), 400
    if eval_mode not in ("function", "stdin"):
        return jsonify({"error": "Invalid evaluation mode."}), 400
    if eval_mode == "function" and not entry_function:
        return jsonify({"error": "Function name is required in Function mode."}), 400
    if not isinstance(test_cases, list) or len(test_cases) == 0:
        return jsonify({"error": "At least one test case is required."}), 400

    cleaned_tcs = []
    for idx, tc in enumerate(test_cases):
        inp = str(tc.get("input_data", ""))
        exp = str(tc.get("expected_output", ""))
        is_sample = 1 if tc.get("is_sample", True) else 0
        if not exp.strip():
            return jsonify({"error": f"Test case #{idx + 1} is missing expected output."}), 400
        cleaned_tcs.append((inp, exp, is_sample, idx))

    conn = get_db()
    try:
        exists = conn.execute("SELECT id FROM questions WHERE id = ?", (qid,)).fetchone()
        if not exists:
            return jsonify({"error": "Question not found"}), 404

        conn.execute(
            """
            UPDATE questions
            SET title = ?, slug = ?, difficulty = ?, topic = ?, description = ?,
                examples_text = ?, constraints_text = ?, eval_mode = ?,
                entry_function = ?, starter_code = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                title,
                slugify(title),
                difficulty,
                topic,
                description,
                examples_text,
                constraints_text,
                eval_mode,
                entry_function if eval_mode == "function" else "",
                starter_code,
                utc_now(),
                qid,
            ),
        )
        conn.execute("DELETE FROM test_cases WHERE question_id = ?", (qid,))
        for inp, exp, is_sample, idx in cleaned_tcs:
            conn.execute(
                """
                INSERT INTO test_cases (question_id, input_data, expected_output, is_sample, order_index)
                VALUES (?, ?, ?, ?, ?)
                """,
                (qid, inp, exp, is_sample, idx),
            )
        conn.commit()
        return jsonify({"ok": True, "message": "Question updated successfully!"})
    finally:
        conn.close()


@app.route("/api/questions/<int:qid>", methods=["DELETE"])
@login_required(role="sir")
def api_delete_question(qid):
    conn = get_db()
    try:
        cur = conn.execute("DELETE FROM questions WHERE id = ?", (qid,))
        conn.commit()
        if cur.rowcount == 0:
            return jsonify({"error": "Question not found"}), 404
        return jsonify({"ok": True})
    finally:
        conn.close()


# -------------------- RUN & SUBMIT API --------------------


@app.route("/api/run", methods=["POST"])
@login_required()
def api_run_code():
    data = request.get_json(silent=True) or {}
    code = data.get("code") or ""
    mode = data.get("mode") or "samples"  # 'samples' or 'custom'
    question_id = data.get("question_id")
    custom_stdin = data.get("custom_stdin") or ""

    if not code.strip():
        return jsonify({"error": "Please write some Python code before running."}), 400

    if mode == "custom":
        res = run_custom_python(code, custom_stdin)
        return jsonify({"mode": "custom", **res})

    if not question_id:
        return jsonify({"error": "question_id is required to run sample test cases."}), 400

    conn = get_db()
    try:
        q = conn.execute("SELECT * FROM questions WHERE id = ?", (question_id,)).fetchone()
        if not q:
            return jsonify({"error": "Question not found"}), 404

        tc_rows = conn.execute(
            """
            SELECT id, input_data, expected_output, is_sample
            FROM test_cases
            WHERE question_id = ? AND is_sample = 1
            ORDER BY order_index ASC, id ASC
            """,
            (question_id,),
        ).fetchall()

        if not tc_rows:
            tc_rows = conn.execute(
                """
                SELECT id, input_data, expected_output, is_sample
                FROM test_cases
                WHERE question_id = ?
                ORDER BY order_index ASC, id ASC
                LIMIT 2
                """,
                (question_id,),
            ).fetchall()

        test_cases = [dict(t) for t in tc_rows]
    finally:
        conn.close()

    eval_result = evaluate_test_cases(
        code=code,
        eval_mode=q["eval_mode"],
        entry_function=q["entry_function"],
        test_cases=test_cases,
    )
    return jsonify({"mode": "samples", **eval_result})


@app.route("/api/submit", methods=["POST"])
@login_required(role="student")
def api_submit_code():
    user = current_user()
    data = request.get_json(silent=True) or {}
    question_id = data.get("question_id")
    code = data.get("code") or ""

    if not question_id:
        return jsonify({"error": "question_id is required."}), 400
    if not code.strip():
        return jsonify({"error": "Cannot submit empty code."}), 400

    conn = get_db()
    try:
        q = conn.execute("SELECT * FROM questions WHERE id = ?", (question_id,)).fetchone()
        if not q:
            return jsonify({"error": "Question not found"}), 404

        tc_rows = conn.execute(
            """
            SELECT id, input_data, expected_output, is_sample
            FROM test_cases
            WHERE question_id = ?
            ORDER BY order_index ASC, id ASC
            """,
            (question_id,),
        ).fetchall()
        test_cases = [dict(t) for t in tc_rows]
    finally:
        conn.close()

    eval_result = evaluate_test_cases(
        code=code,
        eval_mode=q["eval_mode"],
        entry_function=q["entry_function"],
        test_cases=test_cases,
    )

    now = utc_now()
    conn = get_db()
    try:
        cur = conn.execute(
            """
            INSERT INTO submissions (
                question_id, user_id, code, status, passed_count,
                total_count, runtime_ms, details_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                question_id,
                user["id"],
                code,
                eval_result["status"],
                eval_result["passed_count"],
                eval_result["total_count"],
                eval_result["runtime_ms"],
                json.dumps(eval_result["results"]),
                now,
            ),
        )
        conn.commit()
        submission_id = cur.lastrowid
    finally:
        conn.close()

    return jsonify(
        {
            "ok": True,
            "submission_id": submission_id,
            "created_at": now,
            **eval_result,
        }
    )


# -------------------- SUBMISSIONS API --------------------


@app.route("/api/submissions", methods=["GET"])
@login_required()
def api_list_submissions():
    user = current_user()
    question_id = request.args.get("question_id", type=int)

    conn = get_db()
    try:
        query = """
            SELECT s.id, s.question_id, q.title AS question_title, q.difficulty,
                   s.user_id, u.username, u.display_name,
                   s.code, s.status, s.passed_count, s.total_count,
                   s.runtime_ms, s.created_at
            FROM submissions s
            JOIN questions q ON q.id = s.question_id
            JOIN users u ON u.id = s.user_id
        """
        clauses = []
        params = []

        if user["role"] == "student":
            clauses.append("s.user_id = ?")
            params.append(user["id"])

        if question_id:
            clauses.append("s.question_id = ?")
            params.append(question_id)

        if clauses:
            query += " WHERE " + " AND ".join(clauses)

        query += " ORDER BY s.id DESC LIMIT 200"
        rows = conn.execute(query, params).fetchall()
        return jsonify({"submissions": [dict(r) for r in rows]})
    finally:
        conn.close()


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
