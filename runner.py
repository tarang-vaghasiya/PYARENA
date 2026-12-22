import ast
import json
import os
import subprocess
import sys
import tempfile
import time
from typing import Any, Dict, List

EXEC_TIMEOUT_SECONDS = 3.0
MAX_OUTPUT_CHARS = 32768

FUNCTION_HARNESS = r'''
import ast
import contextlib
import io
import json
import sys
import traceback

MARKER = "__PYPORTAL_RESULT__:"

def main():
    solution_path = sys.argv[1]
    fn_name = sys.argv[2]
    args_path = sys.argv[3]

    with open(solution_path, "r", encoding="utf-8") as f:
        code = f.read()
    with open(args_path, "r", encoding="utf-8") as f:
        raw_args = f.read().strip()

    stdout_buf = io.StringIO()
    namespace = {"__name__": "__solution__"}
    payload = {"ok": False, "result_repr": "", "stdout": "", "error": ""}

    try:
        with contextlib.redirect_stdout(stdout_buf):
            compiled = compile(code, "solution.py", "exec")
            exec(compiled, namespace)
            if fn_name not in namespace or not callable(namespace[fn_name]):
                raise NameError(f"Function '{fn_name}' is not defined in your code.")
            call_expr = f"__target_fn__({raw_args})" if raw_args else "__target_fn__()"
            namespace["__target_fn__"] = namespace[fn_name]
            result = eval(call_expr, namespace)
        payload["ok"] = True
        payload["result_repr"] = repr(result)
    except Exception:
        payload["error"] = traceback.format_exc()

    payload["stdout"] = stdout_buf.getvalue()
    print(MARKER + json.dumps(payload), flush=True)

if __name__ == "__main__":
    main()
'''


def _truncate(text: str, limit: int = MAX_OUTPUT_CHARS) -> str:
    if len(text) <= limit:
        return text
    return text[:limit] + "\n... [output truncated]"


def _normalize_text(text: str) -> str:
    return text.replace("\r\n", "\n").strip()


def _compare_python_values(actual_repr: str, expected_raw: str) -> bool:
    try:
        actual_val = ast.literal_eval(actual_repr)
    except Exception:
        return _normalize_text(actual_repr) == _normalize_text(expected_raw)

    try:
        expected_val = ast.literal_eval(expected_raw.strip())
    except Exception:
        return _normalize_text(repr(actual_val)) == _normalize_text(expected_raw)

    return actual_val == expected_val


def run_custom_python(code: str, stdin_data: str = "") -> Dict[str, Any]:
    """Run arbitrary Python code with optional stdin in an isolated temp directory."""
    with tempfile.TemporaryDirectory() as tmpdir:
        script_path = os.path.join(tmpdir, "main.py")
        with open(script_path, "w", encoding="utf-8") as f:
            f.write(code)

        start = time.perf_counter()
        try:
            proc = subprocess.run(
                [sys.executable, "-I", script_path],
                input=stdin_data,
                capture_output=True,
                text=True,
                cwd=tmpdir,
                timeout=EXEC_TIMEOUT_SECONDS,
            )
            elapsed_ms = int((time.perf_counter() - start) * 1000)
            stdout = _truncate(proc.stdout or "")
            stderr = _truncate(proc.stderr or "")
            status = "Executed" if proc.returncode == 0 else "Runtime Error"
            return {
                "status": status,
                "stdout": stdout,
                "stderr": stderr,
                "runtime_ms": elapsed_ms,
                "returncode": proc.returncode,
            }
        except subprocess.TimeoutExpired as exc:
            elapsed_ms = int((time.perf_counter() - start) * 1000)
            return {
                "status": "Time Limit Exceeded",
                "stdout": _truncate(exc.stdout or "") if isinstance(exc.stdout, str) else "",
                "stderr": f"Execution exceeded the {EXEC_TIMEOUT_SECONDS:.1f}s time limit.",
                "runtime_ms": elapsed_ms,
                "returncode": -1,
            }


def evaluate_test_cases(
    code: str,
    eval_mode: str,
    entry_function: str,
    test_cases: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Evaluate student code against a list of test cases."""
    results: List[Dict[str, Any]] = []
    total_runtime = 0
    passed_count = 0
    overall_status = "Accepted"

    with tempfile.TemporaryDirectory() as tmpdir:
        solution_path = os.path.join(tmpdir, "solution.py")
        with open(solution_path, "w", encoding="utf-8") as f:
            f.write(code)

        harness_path = os.path.join(tmpdir, "harness.py")
        if eval_mode == "function":
            with open(harness_path, "w", encoding="utf-8") as f:
                f.write(FUNCTION_HARNESS)

        for idx, tc in enumerate(test_cases):
            tc_input = tc.get("input_data", "")
            expected = tc.get("expected_output", "")
            is_sample = bool(tc.get("is_sample", 1))
            start = time.perf_counter()

            if eval_mode == "stdin":
                try:
                    proc = subprocess.run(
                        [sys.executable, "-I", solution_path],
                        input=tc_input,
                        capture_output=True,
                        text=True,
                        cwd=tmpdir,
                        timeout=EXEC_TIMEOUT_SECONDS,
                    )
                    elapsed_ms = int((time.perf_counter() - start) * 1000)
                    total_runtime += elapsed_ms
                    stdout = _truncate(proc.stdout or "")
                    stderr = _truncate(proc.stderr or "")

                    if proc.returncode != 0:
                        tc_status = "Runtime Error"
                        passed = False
                        actual_display = ""
                    else:
                        actual_norm = _normalize_text(stdout)
                        expected_norm = _normalize_text(expected)
                        passed = actual_norm == expected_norm
                        tc_status = "Accepted" if passed else "Wrong Answer"
                        actual_display = actual_norm
                except subprocess.TimeoutExpired:
                    elapsed_ms = int((time.perf_counter() - start) * 1000)
                    total_runtime += elapsed_ms
                    tc_status = "Time Limit Exceeded"
                    passed = False
                    stdout = ""
                    stderr = f"Execution exceeded {EXEC_TIMEOUT_SECONDS:.1f}s time limit."
                    actual_display = ""
            else:
                args_path = os.path.join(tmpdir, f"args_{idx}.txt")
                with open(args_path, "w", encoding="utf-8") as f:
                    f.write(tc_input)

                try:
                    proc = subprocess.run(
                        [sys.executable, "-I", harness_path, solution_path, entry_function, args_path],
                        capture_output=True,
                        text=True,
                        cwd=tmpdir,
                        timeout=EXEC_TIMEOUT_SECONDS,
                    )
                    elapsed_ms = int((time.perf_counter() - start) * 1000)
                    total_runtime += elapsed_ms

                    raw_out = proc.stdout or ""
                    marker = "__PYPORTAL_RESULT__:"
                    payload = None
                    if marker in raw_out:
                        json_part = raw_out.split(marker, 1)[1].strip().splitlines()[0]
                        try:
                            payload = json.loads(json_part)
                        except json.JSONDecodeError:
                            payload = None

                    if payload is None:
                        tc_status = "Runtime Error"
                        passed = False
                        stdout = _truncate(raw_out)
                        stderr = _truncate(proc.stderr or "Execution failed.")
                        actual_display = ""
                    elif not payload.get("ok"):
                        tc_status = "Runtime Error"
                        passed = False
                        stdout = _truncate(payload.get("stdout", ""))
                        stderr = _truncate(payload.get("error", "Runtime Error"))
                        actual_display = ""
                    else:
                        stdout = _truncate(payload.get("stdout", ""))
                        stderr = ""
                        actual_repr = payload.get("result_repr", "")
                        passed = _compare_python_values(actual_repr, expected)
                        tc_status = "Accepted" if passed else "Wrong Answer"
                        actual_display = actual_repr
                except subprocess.TimeoutExpired:
                    elapsed_ms = int((time.perf_counter() - start) * 1000)
                    total_runtime += elapsed_ms
                    tc_status = "Time Limit Exceeded"
                    passed = False
                    stdout = ""
                    stderr = f"Execution exceeded {EXEC_TIMEOUT_SECONDS:.1f}s time limit."
                    actual_display = ""

            if passed:
                passed_count += 1
            elif overall_status == "Accepted":
                overall_status = tc_status

            results.append(
                {
                    "index": idx + 1,
                    "is_sample": is_sample,
                    "passed": passed,
                    "status": tc_status,
                    "input": tc_input if is_sample else "[Hidden Test Case]",
                    "expected": expected if is_sample else "[Hidden]",
                    "actual": actual_display if is_sample else ("[Hidden]" if passed else actual_display),
                    "stdout": stdout if is_sample else "",
                    "stderr": stderr,
                    "runtime_ms": elapsed_ms,
                }
            )

    if not test_cases:
        overall_status = "No Test Cases"

    return {
        "status": overall_status,
        "passed_count": passed_count,
        "total_count": len(test_cases),
        "runtime_ms": total_runtime,
        "results": results,
    }
