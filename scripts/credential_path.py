"""Validate the single credential input used by production-style Compose."""
import os
import re
import sys
from pathlib import Path

KEY = "FIREBASE_CREDENTIALS_HOST_PATH"
DECLARATION = re.compile(rf"^\s*(?:export\s+)?{KEY}(?=[\s=:#]|$)")
UNSUPPORTED = re.compile(r"""[$#'"\\\x00-\x1f\x7f]""")


def _file_value(env_file):
    first = None
    assignment = None
    try:
        with env_file.open(encoding="utf-8-sig") as values:
            for line in values:
                if not line.strip() or line.lstrip().startswith("#"):
                    continue
                if first is None:
                    first = bool(DECLARATION.match(line))
                    if first:
                        assignment = line.rstrip("\n")
                    continue
                if DECLARATION.match(line):
                    raise ValueError("credential assignment must appear once as the first assignment")
    except (OSError, UnicodeError):
        raise ValueError("env file is unreadable") from None
    if assignment is None:
        return None
    prefix = f"{KEY}="
    if not assignment.startswith(prefix):
        raise ValueError("credential assignment must use the documented literal syntax")
    literal = assignment[len(prefix):]
    if literal.startswith("'") and literal.endswith("'"):
        return literal[1:-1]
    if any(character.isspace() for character in literal):
        raise ValueError("credential paths containing spaces must use single quotes in the env file")
    return literal


def check_credential_path(env_file, repo_root, environ):
    file_value = _file_value(env_file)
    shell_value = environ.get(KEY)
    if shell_value == "":
        raise ValueError("shell credential path is explicitly empty")
    if shell_value is not None and file_value is not None and shell_value != file_value:
        raise ValueError("shell and env file credential paths conflict")
    value = shell_value if shell_value is not None else file_value
    if not value:
        raise ValueError("credential path is required")
    if value != value.strip() or UNSUPPORTED.search(value):
        raise ValueError("credential path must be a literal absolute host path")

    if os.name == "nt":
        absolute = re.match(r"^[A-Za-z]:/(?!/)", value) and ":" not in value[2:]
    else:
        absolute = value.startswith("/") and not value.startswith("//")
    if not absolute:
        raise ValueError("credential path must use the documented absolute host syntax")

    try:
        target = Path(value).resolve(strict=True)
        root = repo_root.resolve(strict=True)
    except (OSError, RuntimeError, ValueError):
        raise ValueError("credential path does not resolve to a readable file") from None
    if target == root or root in target.parents:
        raise ValueError("credential target is inside the repository")
    try:
        if not target.is_file():
            raise ValueError("credential target must be a regular file")
        with target.open("rb"):
            pass
    except OSError:
        raise ValueError("credential target is unreadable") from None


def main(argv):
    if len(argv) != 2:
        print("FAIL: supply the Compose env file path", file=sys.stderr)
        return 2
    try:
        check_credential_path(Path(argv[1]), Path(__file__).resolve().parents[1], os.environ)
    except ValueError as error:
        print(f"FAIL: {error}", file=sys.stderr)
        return 1
    print("PASS: credential target is a readable regular file outside the repository")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
