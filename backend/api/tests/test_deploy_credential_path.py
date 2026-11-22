import importlib.util
import os
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[3]
SPEC = importlib.util.spec_from_file_location("credential_path", ROOT / "scripts" / "credential_path.py")
credential_path = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(credential_path)
KEY = credential_path.KEY


@pytest.fixture
def paths(tmp_path):
    repo = tmp_path / "repo"
    repo.mkdir()
    outside = tmp_path / "repo outside"
    outside.mkdir()
    target = outside / "synthetic.json"
    target.write_text("synthetic credential sentinel", encoding="utf-8")
    env_file = repo / ".env.prod.synthetic"
    env_file.write_text("# synthetic env file\n", encoding="utf-8")
    return repo, env_file, target


def test_explicit_shell_path_or_single_quoted_env_path(paths, capsys):
    repo, env_file, target = paths
    credential_path.check_credential_path(env_file, repo, {KEY: target.as_posix()})
    env_file.write_bytes(f"# synthetic env file\r\n{KEY}='{target.as_posix()}'\r\nOTHER=value\r\n".encode())
    credential_path.check_credential_path(env_file, repo, {})
    output = capsys.readouterr()
    assert not output.out and not output.err


@pytest.mark.parametrize(
    "assignment,match",
    [
        ("", "required"),
        ("{key}=", "required"),
        ("{key}=relative/file.json", "absolute host syntax"),
        ('{key}="\u0024{{OTHER}}/synthetic.json"', "literal absolute"),
        ("{key}=value\n{key}=value", "first assignment"),
        ("OTHER='line\n{key}=/literal\nmulti-line value'", "first assignment"),
        ("{key}: /literal", "literal syntax"),
    ],
)
def test_rejects_ambiguous_or_unsupported_input(paths, assignment, match):
    repo, env_file, _ = paths
    env_file.write_text(assignment.format(key=KEY), encoding="utf-8")
    with pytest.raises(ValueError, match=match):
        credential_path.check_credential_path(env_file, repo, {})


@pytest.mark.parametrize("value", ["", "different.json"])
def test_rejects_empty_or_conflicting_shell_override(paths, value):
    repo, env_file, target = paths
    env_file.write_text(f"{KEY}='{target.as_posix()}'\n", encoding="utf-8")
    with pytest.raises(ValueError, match="empty|conflict"):
        credential_path.check_credential_path(env_file, repo, {KEY: value})


def test_rejects_missing_directory_and_repository_file(paths):
    repo, env_file, target = paths
    inner_file = repo / "synthetic.json"
    inner_file.write_text("synthetic", encoding="utf-8")
    for path, message in (
        (target.parent / "missing.json", "does not resolve"),
        (target.parent, "regular file"),
        (inner_file, "inside the repository"),
    ):
        with pytest.raises(ValueError, match=message):
            credential_path.check_credential_path(env_file, repo, {KEY: path.as_posix()})


def test_rejects_outside_alias_to_repository(paths):
    repo, env_file, target = paths
    inside = repo / "synthetic.json"
    inside.write_text("synthetic", encoding="utf-8")
    alias = target.parent / "alias"
    if os.name == "nt":
        # Windows junctions work without elevation or developer mode.
        import _winapi
        _winapi.CreateJunction(str(repo), str(alias))
    else:
        alias.symlink_to(repo, target_is_directory=True)
    try:
        with pytest.raises(ValueError, match="inside the repository"):
            credential_path.check_credential_path(env_file, repo, {KEY: (alias / inside.name).as_posix()})
    finally:
        if os.name == "nt":
            alias.rmdir()
        else:
            alias.unlink()
