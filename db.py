import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from werkzeug.security import generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "portal.db")


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "question"


def init_db() -> None:
    conn = get_db()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL CHECK(role IN ('sir', 'student')),
                display_name TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS questions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                slug TEXT NOT NULL,
                difficulty TEXT NOT NULL CHECK(difficulty IN ('Easy', 'Medium', 'Hard')),
                topic TEXT NOT NULL DEFAULT 'Python',
                description TEXT NOT NULL,
                examples_text TEXT NOT NULL DEFAULT '',
                constraints_text TEXT NOT NULL DEFAULT '',
                eval_mode TEXT NOT NULL CHECK(eval_mode IN ('function', 'stdin')) DEFAULT 'function',
                entry_function TEXT NOT NULL DEFAULT 'solve',
                starter_code TEXT NOT NULL,
                created_by INTEGER REFERENCES users(id),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS test_cases (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
                input_data TEXT NOT NULL,
                expected_output TEXT NOT NULL,
                is_sample INTEGER NOT NULL DEFAULT 1,
                order_index INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS submissions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
                user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                code TEXT NOT NULL,
                status TEXT NOT NULL,
                passed_count INTEGER NOT NULL DEFAULT 0,
                total_count INTEGER NOT NULL DEFAULT 0,
                runtime_ms INTEGER NOT NULL DEFAULT 0,
                details_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );
            """
        )

        # Ensure required users exist with requested credentials
        now = utc_now()
        users_to_seed = [
            ("admin", "admin123", "sir", "Sir (Admin)"),
            ("abc", "abc123", "student", "Student (abc)"),
        ]
        for username, raw_password, role, display_name in users_to_seed:
            existing = conn.execute(
                "SELECT id FROM users WHERE username = ?", (username,)
            ).fetchone()
            if not existing:
                conn.execute(
                    """
                    INSERT INTO users (username, password_hash, role, display_name, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (username, generate_password_hash(raw_password), role, display_name, now),
                )

        # Seed sample Python questions if none exist
        q_count = conn.execute("SELECT COUNT(*) AS cnt FROM questions").fetchone()["cnt"]
        if q_count == 0:
            admin_row = conn.execute(
                "SELECT id FROM users WHERE username = 'admin'"
            ).fetchone()
            admin_id = admin_row["id"] if admin_row else None

            seed_questions = [
                {
                    "title": "Two Sum",
                    "difficulty": "Easy",
                    "topic": "Arrays & Hashing",
                    "description": (
                        "Given a list of integers `nums` and an integer `target`, return the "
                        "indices of the two numbers such that they add up to `target`.\n\n"
                        "You may assume that each input has exactly one solution, and you may "
                        "not use the same element twice.\n\n"
                        "Return the answer as a list `[i, j]`."
                    ),
                    "examples_text": (
                        "Example 1:\n"
                        "Input: nums = [2, 7, 11, 15], target = 9\n"
                        "Output: [0, 1]\n"
                        "Explanation: nums[0] + nums[1] == 9, so return [0, 1].\n\n"
                        "Example 2:\n"
                        "Input: nums = [3, 2, 4], target = 6\n"
                        "Output: [1, 2]"
                    ),
                    "constraints_text": (
                        "- 2 <= len(nums) <= 10^4\n"
                        "- -10^9 <= nums[i] <= 10^9\n"
                        "- Exactly one valid answer exists."
                    ),
                    "eval_mode": "function",
                    "entry_function": "two_sum",
                    "starter_code": (
                        "def two_sum(nums, target):\n"
                        "    # Write your Python solution here\n"
                        "    seen = {}\n"
                        "    for i, num in enumerate(nums):\n"
                        "        pass\n"
                    ),
                    "test_cases": [
                        ("[2, 7, 11, 15], 9", "[0, 1]", 1),
                        ("[3, 2, 4], 6", "[1, 2]", 1),
                        ("[3, 3], 6", "[0, 1]", 0),
                        ("[-1, -2, -3, -4, -5], -8", "[2, 4]", 0),
                    ],
                },
                {
                    "title": "Valid Palindrome",
                    "difficulty": "Easy",
                    "topic": "Strings",
                    "description": (
                        "A phrase is a palindrome if, after converting all uppercase letters "
                        "into lowercase letters and removing all non-alphanumeric characters, "
                        "it reads the same forward and backward.\n\n"
                        "Given a string `s`, return `True` if it is a palindrome, or `False` otherwise."
                    ),
                    "examples_text": (
                        "Example 1:\n"
                        'Input: s = "A man, a plan, a canal: Panama"\n'
                        "Output: True\n\n"
                        "Example 2:\n"
                        'Input: s = "race a car"\n'
                        "Output: False"
                    ),
                    "constraints_text": (
                        "- 1 <= len(s) <= 2 * 10^5\n"
                        "- s consists only of printable ASCII characters."
                    ),
                    "eval_mode": "function",
                    "entry_function": "is_palindrome",
                    "starter_code": (
                        "def is_palindrome(s):\n"
                        "    # Return True or False\n"
                        "    pass\n"
                    ),
                    "test_cases": [
                        ('"A man, a plan, a canal: Panama"', "True", 1),
                        ('"race a car"', "False", 1),
                        ('" "', "True", 0),
                        ('"0P"', "False", 0),
                    ],
                },
                {
                    "title": "Valid Parentheses",
                    "difficulty": "Medium",
                    "topic": "Stack",
                    "description": (
                        "Given a string `s` containing just the characters `'('`, `')'`, `'{'`, `'}'`, "
                        "`'['` and `']'`, determine if the input string is valid.\n\n"
                        "An input string is valid if:\n"
                        "1. Open brackets must be closed by the same type of brackets.\n"
                        "2. Open brackets must be closed in the correct order.\n"
                        "3. Every close bracket has a corresponding open bracket of the same type."
                    ),
                    "examples_text": (
                        "Example 1:\n"
                        'Input: s = "()[]{}"\n'
                        "Output: True\n\n"
                        "Example 2:\n"
                        'Input: s = "(]"\n'
                        "Output: False"
                    ),
                    "constraints_text": (
                        "- 1 <= len(s) <= 10^4\n"
                        "- s consists of parentheses only '()[]{}'."
                    ),
                    "eval_mode": "function",
                    "entry_function": "is_valid",
                    "starter_code": (
                        "def is_valid(s):\n"
                        "    # Use a stack to validate brackets\n"
                        "    pass\n"
                    ),
                    "test_cases": [
                        ('"()[]{}"', "True", 1),
                        ('"(]"', "False", 1),
                        ('"{[()]}"', "True", 0),
                        ('"((("', "False", 0),
                    ],
                },
                {
                    "title": "Sum of Even Numbers (Stdio)",
                    "difficulty": "Easy",
                    "topic": "Standard I/O",
                    "description": (
                        "Read an integer `n` from standard input, followed by `n` space-separated "
                        "integers on the next line.\n\n"
                        "Print the sum of all even integers among those `n` numbers."
                    ),
                    "examples_text": (
                        "Example 1:\n"
                        "Input:\n"
                        "5\n"
                        "1 2 3 4 5\n"
                        "Output:\n"
                        "6\n\n"
                        "Example 2:\n"
                        "Input:\n"
                        "4\n"
                        "7 9 11 13\n"
                        "Output:\n"
                        "0"
                    ),
                    "constraints_text": (
                        "- 1 <= n <= 10^4\n"
                        "- Read from standard input using input() and print the result."
                    ),
                    "eval_mode": "stdin",
                    "entry_function": "",
                    "starter_code": (
                        "n = int(input().strip())\n"
                        "nums = list(map(int, input().split()))\n"
                        "# Print the sum of even numbers\n"
                    ),
                    "test_cases": [
                        ("5\n1 2 3 4 5", "6", 1),
                        ("4\n7 9 11 13", "0", 1),
                        ("6\n-2 4 5 8 -3 0", "10", 0),
                    ],
                },
            ]

            for q in seed_questions:
                cur = conn.execute(
                    """
                    INSERT INTO questions (
                        title, slug, difficulty, topic, description,
                        examples_text, constraints_text, eval_mode,
                        entry_function, starter_code, created_by, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        q["title"],
                        slugify(q["title"]),
                        q["difficulty"],
                        q["topic"],
                        q["description"],
                        q["examples_text"],
                        q["constraints_text"],
                        q["eval_mode"],
                        q["entry_function"],
                        q["starter_code"],
                        admin_id,
                        now,
                        now,
                    ),
                )
                qid = cur.lastrowid
                for idx, (inp, exp, is_sample) in enumerate(q["test_cases"]):
                    conn.execute(
                        """
                        INSERT INTO test_cases (question_id, input_data, expected_output, is_sample, order_index)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (qid, inp, exp, is_sample, idx),
                    )

        conn.commit()
    finally:
        conn.close()
